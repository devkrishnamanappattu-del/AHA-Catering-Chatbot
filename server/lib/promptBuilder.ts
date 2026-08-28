/**
 * Assembles the system prompt at runtime from catering.config.json.
 *
 * The template (config/system-prompt.md) holds the persona and the rules.
 * Everything factual is generated here from the config, so a manager reviewing
 * the JSON is reviewing everything the bot is able to say.
 *
 * Two generated blocks do the work:
 *   APPROVED FACTS   — every non-null config value, rendered as flat statements.
 *   NOT APPROVED     — an explicit list of topics with no value, so the model is
 *                      told what it doesn't know rather than left to discover it.
 */

import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';

import {
  activeSeasonal,
  approvedPackages,
  cateringMenuItems,
  hasApprovedPricing,
  perPersonRange,
  toIsoDate,
} from '../../shared/config-resolve';
import type { CateringConfig, ConfigReport, MenuItem } from '../../shared/config-types';

let templateCache: { path: string; text: string } | null = null;

export function loadPromptTemplate(path = 'config/system-prompt.md', cwd = process.cwd()): string {
  const abs = resolvePath(cwd, path);
  if (templateCache && templateCache.path === abs) return templateCache.text;
  const text = readFileSync(abs, 'utf8');
  templateCache = { path: abs, text };
  return text;
}

export function setPromptTemplateForTesting(text: string): void {
  templateCache = { path: '<test>', text };
}

// ---------------------------------------------------------------------------
// Human labels for config paths that have no approved value
// ---------------------------------------------------------------------------

const FIELD_LABELS: Record<string, string> = {
  'restaurant.email': 'Email address',
  'restaurant.website': 'Website address',
  'restaurant.hours': 'Opening hours',
  'restaurant.address.line1': 'Street address',
  'restaurant.address.city': 'City',
  'restaurant.address.state': 'State',
  'restaurant.address.postal_code': 'Postal code',

  'catering.lead_time.minimum_notice': 'Minimum notice / lead time for a catering order',
  'catering.lead_time.rush_orders': 'Whether rush or short-notice orders are possible',

  'catering.minimums.minimum_order_value': 'Minimum order value in dollars',
  'catering.minimums.minimum_headcount': 'Minimum headcount',
  'catering.minimums.notes': 'What the minimum is calculated on',

  'catering.delivery.offered': 'Whether delivery is offered at all',
  'catering.delivery.radius_miles': 'Delivery radius in miles',
  'catering.delivery.radius_notes': 'Where the delivery radius is measured from',
  'catering.delivery.fee_structure': 'Delivery fees',
  'catering.delivery.base_fee': 'Base delivery fee',
  'catering.delivery.free_delivery_over': 'Order value that qualifies for free delivery',

  'catering.pickup.offered': 'Whether pickup is offered',
  'catering.pickup.location': 'Pickup location',

  'catering.setup.offered': 'Whether on-site setup is offered',
  'catering.setup.description': 'What the setup service actually includes',
  'catering.setup.fee': 'Setup fee',
  'catering.setup.chafing_dishes': 'Chafing dishes',
  'catering.setup.serving_utensils': 'Serving utensils',
  'catering.setup.staffing': 'On-site staff / servers',

  'catering.serviceware.included': 'Whether plates, cutlery and napkins are included',
  'catering.serviceware.description': 'What serviceware is provided',
  'catering.serviceware.fee': 'Serviceware fee',

  'catering.large_orders.max_headcount': 'Maximum headcount the kitchen can take',
  'catering.large_orders.notes': 'How very large orders are handled',

  'catering.deposit.required': 'Whether a deposit is required',
  'catering.deposit.amount': 'Deposit amount',

  'catering.cancellation.policy': 'Cancellation policy',

  'catering.payment.methods': 'Accepted payment methods',

  'escalation.response_time': 'How quickly the team responds to an enquiry',
  'escalation.phone_hours_note': 'When the catering phone line is answered',
};

// ---------------------------------------------------------------------------
// APPROVED FACTS
// ---------------------------------------------------------------------------

function line(label: string, value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  return `- ${label}: ${String(value)}`;
}

function money(n: number | null): string | null {
  return n === null ? null : `$${n}`;
}

function triText(v: boolean | null, yes: string, no: string): string | null {
  if (v === true) return yes;
  if (v === false) return no;
  return null;
}

function menuItemLine(item: MenuItem): string {
  const attrs: string[] = [];
  if (item.vegan === true) attrs.push('listed vegan');
  else if (item.vegan === false && item.vegetarian === true) attrs.push('listed vegetarian, not vegan');
  else if (item.vegetarian === true) attrs.push('listed vegetarian');
  else if (item.vegetarian === false) attrs.push('listed non-vegetarian');

  if (item.contains_dairy === true) attrs.push('listed as containing dairy');
  else if (item.contains_dairy === false) attrs.push('listed as no dairy');

  if (item.contains_nuts === true) attrs.push('listed as containing nuts');
  else if (item.contains_nuts === false) attrs.push('listed as no nuts');

  if (item.spice_level) attrs.push(`spice level ${item.spice_level}`);

  const desc = item.description ? ` — ${item.description}` : '';
  const category = item.category ? ` [${item.category}]` : '';
  const attrText = attrs.length > 0 ? ` (${attrs.join('; ')})` : ' (no dietary attributes confirmed)';
  return `- ${item.name}${category}${desc}${attrText}`;
}

export function buildApprovedFacts(config: CateringConfig, now = new Date()): string {
  const c = config.catering;
  const sections: string[] = [];

  // -- Restaurant --------------------------------------------------------
  const restaurant = [
    line('Name', config.restaurant.name),
    line('Phone', config.restaurant.phone),
    line('Email', config.restaurant.email),
    line('Website', config.restaurant.website),
    line(
      'Address',
      [
        config.restaurant.address.line1,
        config.restaurant.address.line2,
        config.restaurant.address.city,
        config.restaurant.address.state,
        config.restaurant.address.postal_code,
      ]
        .filter(Boolean)
        .join(', ') || null,
    ),
    ...config.restaurant.hours
      .filter((h) => h.days && h.hours)
      .map((h) => `- Hours, ${h.days}: ${h.hours}`),
  ].filter(Boolean) as string[];
  if (restaurant.length > 0) sections.push(`RESTAURANT\n${restaurant.join('\n')}`);

  // -- Lead time ---------------------------------------------------------
  const leadTime = [
    line('Minimum notice required', c.lead_time.minimum_notice),
    line('Rush / short-notice orders', c.lead_time.rush_orders),
    line('Note', c.lead_time.notes),
  ].filter(Boolean) as string[];
  if (leadTime.length > 0) sections.push(`LEAD TIME\n${leadTime.join('\n')}`);

  // -- Minimums ----------------------------------------------------------
  const minimums = [
    line('Minimum order value', money(c.minimums.minimum_order_value)),
    line('Minimum headcount', c.minimums.minimum_headcount),
    line('Note', c.minimums.notes),
  ].filter(Boolean) as string[];
  if (minimums.length > 0) sections.push(`MINIMUM ORDER\n${minimums.join('\n')}`);

  // -- Delivery ----------------------------------------------------------
  const delivery = [
    line('Delivery offered', triText(c.delivery.offered, 'yes', 'no')),
    line('Delivery radius', c.delivery.radius_miles === null ? null : `${c.delivery.radius_miles} miles`),
    line('Radius measured from', c.delivery.radius_notes),
    line('Delivery fees', c.delivery.fee_structure),
    line('Base delivery fee', money(c.delivery.base_fee)),
    line('Free delivery on orders over', money(c.delivery.free_delivery_over)),
    line('Note', c.delivery.notes),
  ].filter(Boolean) as string[];
  if (delivery.length > 0) sections.push(`DELIVERY\n${delivery.join('\n')}`);

  // -- Pickup ------------------------------------------------------------
  const pickup = [
    line('Pickup offered', triText(c.pickup.offered, 'yes', 'no')),
    line('Pickup location', c.pickup.location),
    line('Note', c.pickup.notes),
  ].filter(Boolean) as string[];
  if (pickup.length > 0) sections.push(`PICKUP\n${pickup.join('\n')}`);

  // -- Setup & equipment -------------------------------------------------
  const setup = [
    line('Setup service offered', triText(c.setup.offered, 'yes', 'no')),
    line('What setup includes', c.setup.description),
    line('Setup fee', money(c.setup.fee)),
    line('Chafing dishes', c.setup.chafing_dishes),
    line('Serving utensils', c.setup.serving_utensils),
    line('On-site staffing', c.setup.staffing),
    line('Note', c.setup.notes),
  ].filter(Boolean) as string[];
  if (setup.length > 0) sections.push(`SETUP AND SERVING EQUIPMENT\n${setup.join('\n')}`);

  // -- Serviceware -------------------------------------------------------
  const serviceware = [
    line(
      'Plates, cutlery, napkins included',
      triText(c.serviceware.included, 'yes', 'no'),
    ),
    line('What is provided', c.serviceware.description),
    line('Serviceware fee', c.serviceware.fee === null ? null : c.serviceware.fee === 0 ? 'no extra charge' : `$${c.serviceware.fee}`),
    line('Note', c.serviceware.notes),
  ].filter(Boolean) as string[];
  if (serviceware.length > 0) sections.push(`SERVICE WARE AND UTENSILS\n${serviceware.join('\n')}`);

  // -- Large orders ------------------------------------------------------
  const large = [
    line('Maximum headcount', c.large_orders.max_headcount),
    line('Note', c.large_orders.notes),
  ].filter(Boolean) as string[];
  if (large.length > 0) sections.push(`LARGE ORDER CAPACITY\n${large.join('\n')}`);

  // -- Deposit / cancellation / payment ----------------------------------
  const policy = [
    line('Deposit required', triText(c.deposit.required, 'yes', 'no')),
    line('Deposit amount', c.deposit.amount),
    line('Deposit note', c.deposit.notes),
    line('Cancellation policy', c.cancellation.policy),
    line('Cancellation note', c.cancellation.notes),
    line('Payment methods', c.payment.methods),
    line('Payment note', c.payment.notes),
  ].filter(Boolean) as string[];
  if (policy.length > 0) sections.push(`DEPOSIT, CANCELLATION AND PAYMENT\n${policy.join('\n')}`);

  // -- Packages ----------------------------------------------------------
  const packages = approvedPackages(config);
  if (packages.length > 0) {
    const rendered = packages.map((p) => {
      const bits: string[] = [`- ${p.name}`];
      if (p.description) bits.push(`  ${p.description}`);
      if (typeof p.price_per_person === 'number') {
        bits.push(`  Price: $${p.price_per_person} per person`);
      } else {
        bits.push('  Price: not approved — do not quote a price for this package');
      }
      if (typeof p.minimum_headcount === 'number') {
        bits.push(`  Minimum: ${p.minimum_headcount} guests`);
      }
      if (p.includes.length > 0) bits.push(`  Includes: ${p.includes.join('; ')}`);
      if (p.notes) bits.push(`  Note: ${p.notes}`);
      return bits.join('\n');
    });
    sections.push(`PACKAGE TIERS\n${rendered.join('\n')}`);
  }

  // -- Menu --------------------------------------------------------------
  const menu = cateringMenuItems(config);
  if (menu.length > 0) {
    sections.push(
      'MENU ITEMS AVAILABLE FOR CATERING\n' +
        '(Dietary attributes below are the ONLY dietary facts you have. Never infer\n' +
        'an attribute from a dish name or description, and never present any of this\n' +
        'as allergy safety information.)\n' +
        menu.map(menuItemLine).join('\n'),
    );
  }

  // -- Seasonal ----------------------------------------------------------
  const seasonal = activeSeasonal(config, now);
  if (seasonal.length > 0) {
    sections.push(
      'SEASONAL — CURRENTLY RUNNING\n' +
        seasonal
          .map((s) => `- ${s.title}${s.details ? `: ${s.details}` : ''} (available until ${s.ends_on})`)
          .join('\n'),
    );
  }

  // -- Extra FAQ ---------------------------------------------------------
  const faqs = config.faq_extras.filter((f) => f.question && f.answer);
  if (faqs.length > 0) {
    sections.push(
      'OTHER APPROVED ANSWERS\n' + faqs.map((f) => `- Q: ${f.question}\n  A: ${f.answer}`).join('\n'),
    );
  }

  if (sections.length === 0) {
    return (
      'NOTHING HAS BEEN APPROVED YET.\n' +
      'You have no facts at all. Answer every factual question by saying you will get\n' +
      'them a direct answer, and route to the phone number or the enquiry form.'
    );
  }

  return sections.join('\n\n');
}

// ---------------------------------------------------------------------------
// NOT APPROVED
// ---------------------------------------------------------------------------

export function buildUnknownTopics(config: CateringConfig, report: ConfigReport): string {
  const unknownPaths = new Set([...report.pending, ...report.blank]);
  const lines: string[] = [];

  for (const [path, label] of Object.entries(FIELD_LABELS)) {
    if (unknownPaths.has(path)) lines.push(`- ${label}`);
  }

  if (!hasApprovedPricing(config)) {
    lines.push(
      '- Per-person pricing and package prices. You have NO approved price of any kind. ' +
        'Do not give a number, a range, a "starting from", or a comparison.',
    );
  }

  if (approvedPackages(config).length === 0) {
    lines.push('- What the package tiers are and what they include');
  }

  const catering = cateringMenuItems(config);
  if (catering.length === 0) {
    lines.push('- Which dishes are available for catering — no dish has been confirmed');
  } else {
    const noAttrs = catering.filter(
      (m) =>
        m.vegan === null &&
        m.vegetarian === null &&
        m.contains_dairy === null &&
        m.contains_nuts === null,
    );
    if (noAttrs.length > 0) {
      lines.push(
        `- Dietary attributes for: ${noAttrs.map((m) => m.name).join(', ')}. ` +
          'These have no confirmed attributes at all.',
      );
    }
  }

  // Always true, config or not.
  lines.push('- Whether any specific date is available. You have no calendar access, ever.');
  lines.push(
    '- Anything allergy-related: allergen safety, cross-contamination, whether a dish is ' +
      'safe for a person or condition, halal, kosher, Jain. These go to the phone.',
  );

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Pricing rule
// ---------------------------------------------------------------------------

export function buildPricingRule(config: CateringConfig): string {
  if (!hasApprovedPricing(config)) {
    return [
      '## Pricing',
      '',
      'No price has been approved. You do not have one. Do not give a figure, a range,',
      'a "starting from", a per-head estimate, or a comparison to anything else — and do',
      'not hedge your way to a number either. Say pricing depends on the menu and',
      'headcount, and that the team will put a quote together. Then move to the form.',
    ].join('\n');
  }

  const range = perPersonRange(config, null);
  const rangeText = range
    ? range.low === range.high
      ? `$${range.low} per person`
      : `$${range.low}—$${range.high} per person`
    : '';

  return [
    '## Pricing',
    '',
    `Approved per-person pricing exists (${rangeText} across the tiers below). You may`,
    'quote those figures and a range built from them, and nothing else.',
    '',
    'Every time you give a figure, say in the same breath that the final quote is',
    'confirmed by the team. Never present an estimate as a firm price, and never total',
    'up a whole event cost as though it were a quote.',
    '',
    'If someone asks about a cost you have no approved figure for — a specific dish,',
    'a surcharge, staffing, anything — you do not have it. Do not derive it from the',
    'per-person prices.',
  ].join('\n');
}

// ---------------------------------------------------------------------------

export interface BuildPromptOptions {
  now?: Date;
  templatePath?: string;
  cwd?: string;
}

export function buildSystemPrompt(
  config: CateringConfig,
  report: ConfigReport,
  opts: BuildPromptOptions = {},
): string {
  const now = opts.now ?? new Date();
  const template = loadPromptTemplate(opts.templatePath, opts.cwd);

  const replacements: Record<string, string> = {
    TODAY: toIsoDate(now),
    RESTAURANT_NAME: config.restaurant.name ?? 'this restaurant',
    PHONE: config.restaurant.phone ?? '(not configured — do not invent one)',
    RESPONSE_TIME: config.escalation.response_time ?? 'as soon as they can',
    PRICING_RULE: buildPricingRule(config),
    APPROVED_FACTS: buildApprovedFacts(config, now),
    UNKNOWN_TOPICS: buildUnknownTopics(config, report),
  };

  // Strip the HTML comment block used to document the template for editors.
  let out = template.replace(/<!--[\s\S]*?-->\s*/g, '');

  for (const [key, value] of Object.entries(replacements)) {
    out = out.split(`{{${key}}}`).join(value);
  }

  const leftover = out.match(/\{\{[A-Z_]+\}\}/g);
  if (leftover) {
    throw new Error(
      `system-prompt.md contains unknown placeholders: ${[...new Set(leftover)].join(', ')}`,
    );
  }

  return out.trim();
}
