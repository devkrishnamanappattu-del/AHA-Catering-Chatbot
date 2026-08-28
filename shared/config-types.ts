/**
 * Types for catering.config.json — the ONLY source of business facts.
 *
 * Two representations:
 *
 *   RawCateringConfig      what is literally on disk. Every leaf may additionally
 *                          be the string "PENDING_APPROVAL".
 *   CateringConfig         what the rest of the app sees. "PENDING_APPROVAL" has
 *                          been normalised to null.
 *
 * The rule the whole app is built around: **null means unknown, and unknown means
 * the bot must not answer — it escalates.** There is no default, no fallback value
 * and no interpolation anywhere in this codebase.
 */

/** Unknown / not yet supplied. Never guess a value for one of these. */
export type Unknown = null;

/** A yes/no fact. `null` = not approved yet, which is NOT the same as `false`. */
export type Tri = boolean | Unknown;

export type SpiceLevel = 'mild' | 'medium' | 'hot';

export const PENDING = 'PENDING_APPROVAL' as const;
export type PendingMarker = typeof PENDING;

/** Recursively allows the PENDING_APPROVAL sentinel at every leaf. */
export type Pendable<T> = T extends readonly (infer U)[]
  ? Pendable<U>[]
  : T extends object
    ? { [K in keyof T]: Pendable<T[K]> }
    : T | PendingMarker;

export interface Approval {
  /** Only "approved" lets the bot run in production. */
  status: 'pending' | 'approved';
  reviewed_by: string | Unknown;
  /** ISO date, e.g. "2026-03-14". */
  reviewed_on: string | Unknown;
  notes: string | Unknown;
}

export interface Address {
  line1: string | Unknown;
  line2: string | Unknown;
  city: string | Unknown;
  state: string | Unknown;
  postal_code: string | Unknown;
}

export interface HoursRow {
  days: string | Unknown;
  hours: string | Unknown;
}

export interface Restaurant {
  name: string | Unknown;
  phone: string | Unknown;
  email: string | Unknown;
  website: string | Unknown;
  address: Address;
  hours: HoursRow[];
}

export interface LeadTime {
  /** Human-readable minimum notice, e.g. "72 hours". */
  minimum_notice: string | Unknown;
  /** Same thing as a number, used only for arithmetic-free display checks. */
  minimum_notice_hours: number | Unknown;
  rush_orders: string | Unknown;
  notes: string | Unknown;
}

export interface Minimums {
  minimum_order_value: number | Unknown;
  minimum_headcount: number | Unknown;
  notes: string | Unknown;
}

export interface Delivery {
  offered: Tri;
  radius_miles: number | Unknown;
  radius_notes: string | Unknown;
  fee_structure: string | Unknown;
  base_fee: number | Unknown;
  free_delivery_over: number | Unknown;
  notes: string | Unknown;
}

export interface Pickup {
  offered: Tri;
  location: string | Unknown;
  notes: string | Unknown;
}

export interface Setup {
  offered: Tri;
  description: string | Unknown;
  fee: number | Unknown;
  chafing_dishes: string | Unknown;
  serving_utensils: string | Unknown;
  staffing: string | Unknown;
  notes: string | Unknown;
}

export interface Serviceware {
  included: Tri;
  description: string | Unknown;
  fee: number | Unknown;
  notes: string | Unknown;
}

export interface LargeOrders {
  max_headcount: number | Unknown;
  notes: string | Unknown;
}

export interface Deposit {
  required: Tri;
  amount: string | Unknown;
  notes: string | Unknown;
}

export interface Cancellation {
  policy: string | Unknown;
  notes: string | Unknown;
}

export interface Payment {
  methods: string | Unknown;
  notes: string | Unknown;
}

export interface CateringTerms {
  lead_time: LeadTime;
  minimums: Minimums;
  delivery: Delivery;
  pickup: Pickup;
  setup: Setup;
  serviceware: Serviceware;
  large_orders: LargeOrders;
  deposit: Deposit;
  cancellation: Cancellation;
  payment: Payment;
}

export interface Package {
  id: string;
  name: string | Unknown;
  description: string | Unknown;
  price_per_person: number | Unknown;
  minimum_headcount: number | Unknown;
  includes: string[];
  available: Tri;
  notes: string | Unknown;
}

export interface MenuItem {
  id: string;
  name: string | Unknown;
  description: string | Unknown;
  category: string | Unknown;
  vegan: Tri;
  vegetarian: Tri;
  contains_dairy: Tri;
  contains_nuts: Tri;
  spice_level: SpiceLevel | Unknown;
  available_for_catering: Tri;
  notes: string | Unknown;
}

export interface SeasonalItem {
  id: string;
  title: string | Unknown;
  details: string | Unknown;
  /** ISO dates. Outside this window the item is invisible to the bot. */
  starts_on: string | Unknown;
  ends_on: string | Unknown;
}

export interface FaqExtra {
  question: string | Unknown;
  answer: string | Unknown;
}

export interface EscalationSettings {
  /** e.g. "within 1 business day" — used in the confirmation message. */
  response_time: string | Unknown;
  phone_hours_note: string | Unknown;
  /** Shown verbatim whenever an allergy/dietary-safety question is detected. */
  allergy_message: string | Unknown;
}

export interface CateringConfig {
  approval: Approval;
  restaurant: Restaurant;
  catering: CateringTerms;
  packages: Package[];
  menu_items: MenuItem[];
  seasonal: SeasonalItem[];
  faq_extras: FaqExtra[];
  escalation: EscalationSettings;
}

export type RawCateringConfig = Pendable<CateringConfig> & {
  _instructions?: string;
};

// ---------------------------------------------------------------------------
// Validation report
// ---------------------------------------------------------------------------

export type FieldState = 'filled' | 'blank' | 'pending';

export interface FieldReport {
  /** Dotted path, e.g. "catering.delivery.radius_miles". */
  path: string;
  state: FieldState;
}

export interface ConfigReport {
  approved: boolean;
  fields: FieldReport[];
  filled: string[];
  blank: string[];
  pending: string[];
  /** Structural problems that make the file unusable (wrong types, bad JSON). */
  errors: string[];
  /** Non-fatal issues worth a manager's attention. */
  warnings: string[];
}
