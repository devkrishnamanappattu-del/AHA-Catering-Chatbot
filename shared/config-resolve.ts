/**
 * Turns the raw on-disk config into the shape the app uses, and produces the
 * startup report that tells the manager which fields are still unfilled.
 *
 * Pure functions only — no fs, no env. Safe to import from tests and from the
 * browser bundle (though the browser only ever receives the public subset).
 */

import {
  PENDING,
  type CateringConfig,
  type ConfigReport,
  type FieldReport,
  type FieldState,
  type MenuItem,
  type Package,
  type RawCateringConfig,
  type SeasonalItem,
} from './config-types';

const TOP_LEVEL_KEYS = [
  'approval',
  'restaurant',
  'catering',
  'packages',
  'menu_items',
  'seasonal',
  'faq_extras',
  'escalation',
] as const;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function classify(value: unknown): FieldState {
  if (value === PENDING) return 'pending';
  if (value === null || value === undefined) return 'blank';
  if (typeof value === 'string' && value.trim() === '') return 'blank';
  if (Array.isArray(value) && value.length === 0) return 'blank';
  return 'filled';
}

/**
 * Recursively replaces the PENDING_APPROVAL sentinel with null and records the
 * state of every leaf. Empty strings are also normalised to null so that
 * `""` and `null` mean the same thing to the rest of the app: unknown.
 */
function walk(value: unknown, path: string, fields: FieldReport[]): unknown {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      fields.push({ path, state: 'blank' });
      return [];
    }
    return value.map((item, i) => walk(item, `${path}[${i}]`, fields));
  }

  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      if (key.startsWith('_')) continue; // `_instructions` and friends are comments
      const childPath = path ? `${path}.${key}` : key;
      out[key] = walk(child, childPath, fields);
    }
    return out;
  }

  const state = classify(value);
  fields.push({ path, state });
  return state === 'filled' ? value : null;
}

export interface ResolveResult {
  config: CateringConfig;
  report: ConfigReport;
}

export function resolveConfig(raw: RawCateringConfig | unknown): ResolveResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isPlainObject(raw)) {
    throw new Error('catering config must be a JSON object at the top level');
  }

  for (const key of TOP_LEVEL_KEYS) {
    if (!(key in raw)) {
      errors.push(`missing top-level section "${key}"`);
    }
  }

  const fields: FieldReport[] = [];
  const resolved = walk(raw, '', fields) as CateringConfig;

  // Backfill anything the file omitted, one level deep, so downstream code can
  // read straight through the object. A manager who deletes a whole block gets
  // a bot that escalates on that topic — not a server that won't start.
  //
  // Every backfilled value is null, which means "unknown", which means escalate.
  const terms = emptyTerms();
  const resolvedTerms = (resolved.catering ?? {}) as Partial<
    CateringConfig['catering']
  >;

  const config: CateringConfig = {
    approval: {
      status: resolved.approval?.status ?? 'pending',
      reviewed_by: resolved.approval?.reviewed_by ?? null,
      reviewed_on: resolved.approval?.reviewed_on ?? null,
      notes: resolved.approval?.notes ?? null,
    },

    restaurant: {
      name: resolved.restaurant?.name ?? null,
      phone: resolved.restaurant?.phone ?? null,
      email: resolved.restaurant?.email ?? null,
      website: resolved.restaurant?.website ?? null,
      address: {
        line1: resolved.restaurant?.address?.line1 ?? null,
        line2: resolved.restaurant?.address?.line2 ?? null,
        city: resolved.restaurant?.address?.city ?? null,
        state: resolved.restaurant?.address?.state ?? null,
        postal_code: resolved.restaurant?.address?.postal_code ?? null,
      },
      hours: Array.isArray(resolved.restaurant?.hours)
        ? resolved.restaurant.hours
        : [],
    },

    catering: {
      lead_time: {
        ...terms.lead_time,
        ...(resolvedTerms.lead_time ?? {}),
      },
      minimums: {
        ...terms.minimums,
        ...(resolvedTerms.minimums ?? {}),
      },
      delivery: {
        ...terms.delivery,
        ...(resolvedTerms.delivery ?? {}),
      },
      pickup: {
        ...terms.pickup,
        ...(resolvedTerms.pickup ?? {}),
      },
      setup: {
        ...terms.setup,
        ...(resolvedTerms.setup ?? {}),
      },
      serviceware: {
        ...terms.serviceware,
        ...(resolvedTerms.serviceware ?? {}),
      },
      large_orders: {
        ...terms.large_orders,
        ...(resolvedTerms.large_orders ?? {}),
      },
      deposit: {
        ...terms.deposit,
        ...(resolvedTerms.deposit ?? {}),
      },
      cancellation: {
        ...terms.cancellation,
        ...(resolvedTerms.cancellation ?? {}),
      },
      payment: {
        ...terms.payment,
        ...(resolvedTerms.payment ?? {}),
      },
    },

    packages: Array.isArray(resolved.packages)
      ? resolved.packages
      : [],

    menu_items: Array.isArray(resolved.menu_items)
      ? resolved.menu_items
      : [],

    seasonal: Array.isArray(resolved.seasonal)
      ? resolved.seasonal
      : [],

    faq_extras: Array.isArray(resolved.faq_extras)
      ? resolved.faq_extras
      : [],

    escalation: {
      response_time: resolved.escalation?.response_time ?? null,
      phone_hours_note: resolved.escalation?.phone_hours_note ?? null,
      allergy_message: resolved.escalation?.allergy_message ?? null,
    },
 };

  const approvalStatus = (raw as RawCateringConfig).approval?.status;
  const approved = config.approval.status === 'approved';

  if (approvalStatus !== 'approved' && approvalStatus !== 'pending') {
    warnings.push(
      `approval.status is "${String(approvalStatus)}" — expected "approved" or "pending". Treating as pending.`,
    );
  }

  // The one fact the bot cannot function without: somewhere to send people.
  if (!config.restaurant.phone) {
    errors.push(
      'restaurant.phone is required — every escalation path (allergies, unknown facts) needs a phone number to hand the customer to.',
    );
  }

  // Cross-field sanity checks. These are warnings, not errors: a manager may
  // legitimately be mid-edit, and the bot degrades safely either way.
  for (const [i, pkg] of config.packages.entries()) {
    if (pkg.available === true && pkg.price_per_person === null) {
      warnings.push(
        `packages[${i}] (${pkg.id ?? 'no id'}) is marked available but has no price_per_person — the bot will describe it but give no estimate.`,
      );
    }
    if (pkg.name === null && pkg.available === true) {
      warnings.push(`packages[${i}] is marked available but has no name — the bot will skip it.`);
    }
  }

  for (const [i, item] of config.menu_items.entries()) {
    if (item.vegan === true && item.vegetarian === false) {
      warnings.push(`menu_items[${i}] (${item.id ?? 'no id'}) is vegan:true but vegetarian:false.`);
    }
    if (item.vegan === true && (item.contains_dairy === true)) {
      warnings.push(
        `menu_items[${i}] (${item.id ?? 'no id'}) is vegan:true but contains_dairy:true.`,
      );
    }
  }

  for (const [i, s] of config.seasonal.entries()) {
    if (s.starts_on && s.ends_on && s.starts_on > s.ends_on) {
      warnings.push(`seasonal[${i}] (${s.id ?? 'no id'}) ends before it starts — it will never show.`);
    }
    if (!s.ends_on) {
      warnings.push(
        `seasonal[${i}] (${s.id ?? 'no id'}) has no ends_on — seasonal items must self-expire, so this one will be ignored.`,
      );
    }
  }

  const report: ConfigReport = {
    approved,
    fields,
    filled: fields.filter((f) => f.state === 'filled').map((f) => f.path),
    blank: fields.filter((f) => f.state === 'blank').map((f) => f.path),
    pending: fields.filter((f) => f.state === 'pending').map((f) => f.path),
    errors,
    warnings,
  };

  return { config, report };
}

function emptyTerms(): CateringConfig['catering'] {
  return {
    lead_time: {
      minimum_notice: null,
      minimum_notice_hours: null,
      rush_orders: null,
      notes: null,
    },
    minimums: { minimum_order_value: null, minimum_headcount: null, notes: null },
    delivery: {
      offered: null,
      radius_miles: null,
      radius_notes: null,
      fee_structure: null,
      base_fee: null,
      free_delivery_over: null,
      notes: null,
    },
    pickup: { offered: null, location: null, notes: null },
    setup: {
      offered: null,
      description: null,
      fee: null,
      chafing_dishes: null,
      serving_utensils: null,
      staffing: null,
      notes: null,
    },
    serviceware: { included: null, description: null, fee: null, notes: null },
    large_orders: { max_headcount: null, notes: null },
    deposit: { required: null, amount: null, notes: null },
    cancellation: { policy: null, notes: null },
    payment: { methods: null, notes: null },
  };
}

// ---------------------------------------------------------------------------
// Derived views — the only sanctioned way to read the config
// ---------------------------------------------------------------------------

/** Packages that are approved, named, and safe to mention. */
export function approvedPackages(config: CateringConfig): Package[] {
  return config.packages.filter((p) => p.available === true && !!p.name);
}

/** Packages with an approved per-person price — the basis for any estimate. */
export function pricedPackages(config: CateringConfig): Package[] {
  return approvedPackages(config).filter(
    (p) => typeof p.price_per_person === 'number' && Number.isFinite(p.price_per_person),
  );
}

/**
 * True only when at least one package carries a manager-approved price.
 * When this is false the bot must not produce an estimate at all — not a range,
 * not a "typically around", nothing.
 */
export function hasApprovedPricing(config: CateringConfig): boolean {
  return pricedPackages(config).length > 0;
}

/** Menu items explicitly marked available for catering. `null` is not a yes. */
export function cateringMenuItems(config: CateringConfig): MenuItem[] {
  return config.menu_items.filter((m) => m.available_for_catering === true && !!m.name);
}

/** Seasonal items inside their approved window. Items without an end date never show. */
export function activeSeasonal(config: CateringConfig, now: Date = new Date()): SeasonalItem[] {
  const today = toIsoDate(now);
  return config.seasonal.filter((s) => {
    if (!s.ends_on) return false;
    if (s.starts_on && today < s.starts_on) return false;
    if (today > s.ends_on) return false;
    return !!s.title;
  });
}

export function toIsoDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Estimated per-person range across priced packages, or null when no price is
 * approved. Callers must always render the "final quote confirmed by our team"
 * caveat alongside this.
 */
export function perPersonRange(
  config: CateringConfig,
  headcount: number | null,
): { low: number; high: number } | null {
  let candidates = pricedPackages(config);
  if (candidates.length === 0) return null;

  if (typeof headcount === 'number' && Number.isFinite(headcount)) {
    const fits = candidates.filter(
      (p) => typeof p.minimum_headcount !== 'number' || headcount >= p.minimum_headcount,
    );
    // If the party is smaller than every package minimum, don't silently widen
    // the range — fall back to the full set and let the team sort it out.
    if (fits.length > 0) candidates = fits;
  }

  const prices = candidates.map((p) => p.price_per_person as number);
  return { low: Math.min(...prices), high: Math.max(...prices) };
}
