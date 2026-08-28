/**
 * The config layer: PENDING_APPROVAL is never treated as a value, blanks are
 * reported so a manager knows what's outstanding, and derived views refuse to
 * surface anything unapproved.
 */

import { describe, expect, it } from 'vitest';

import {
  activeSeasonal,
  approvedPackages,
  cateringMenuItems,
  hasApprovedPricing,
  perPersonRange,
  resolveConfig,
} from '../shared/config-resolve';
import { formatStartupReport } from '../server/lib/configLoader';
import { approvedConfig, pendingConfig } from './helpers';

describe('PENDING_APPROVAL handling', () => {
  it('normalises the sentinel to null and reports it as pending', () => {
    const { config, report } = resolveConfig({
      approval: { status: 'pending', reviewed_by: null, reviewed_on: null, notes: null },
      restaurant: {
        name: 'X',
        phone: '555',
        email: 'PENDING_APPROVAL',
        website: null,
        address: { line1: null, line2: null, city: null, state: null, postal_code: null },
        hours: [],
      },
      catering: { minimums: { minimum_order_value: 'PENDING_APPROVAL', minimum_headcount: 12 } },
      packages: [],
      menu_items: [],
      seasonal: [],
      faq_extras: [],
      escalation: { response_time: null, phone_hours_note: null, allergy_message: null },
    });

    expect(config.restaurant.email).toBeNull();
    expect(config.catering.minimums.minimum_order_value).toBeNull();
    expect(config.catering.minimums.minimum_headcount).toBe(12);

    expect(report.pending).toContain('restaurant.email');
    expect(report.pending).toContain('catering.minimums.minimum_order_value');
    expect(report.blank).toContain('restaurant.website');
    expect(report.filled).toContain('catering.minimums.minimum_headcount');
  });

  it('treats an empty string as blank, but keeps 0 and false as real values', () => {
    const { config, report } = resolveConfig({
      approval: { status: 'approved' },
      restaurant: { name: '', phone: '555', address: {}, hours: [] },
      catering: { serviceware: { included: false, fee: 0 } },
      packages: [],
      menu_items: [],
      seasonal: [],
      faq_extras: [],
      escalation: {},
    });

    expect(config.restaurant.name).toBeNull();
    expect(report.blank).toContain('restaurant.name');
    expect(config.catering.serviceware.included).toBe(false);
    expect(config.catering.serviceware.fee).toBe(0);
    expect(report.filled).toContain('catering.serviceware.fee');
  });

  it('errors when there is no phone number to escalate to', () => {
    const { report } = resolveConfig({
      approval: { status: 'approved' },
      restaurant: { name: 'X', phone: 'PENDING_APPROVAL', address: {}, hours: [] },
      catering: {},
      packages: [],
      menu_items: [],
      seasonal: [],
      faq_extras: [],
      escalation: {},
    });
    expect(report.errors.join(' ')).toMatch(/restaurant\.phone is required/);
  });

  it('flags a missing top-level section rather than crashing', () => {
    const { report } = resolveConfig({ approval: { status: 'pending' } });
    expect(report.errors.join(' ')).toMatch(/missing top-level section "restaurant"/);
  });
});

describe('shipped configs', () => {
  it('the real config starts unapproved with everything pending', () => {
    const { report } = pendingConfig();
    expect(report.approved).toBe(false);
    expect(report.pending.length).toBeGreaterThan(20);
  });

  it('the real config exposes no business facts at all', () => {
    const { config } = pendingConfig();
    expect(hasApprovedPricing(config)).toBe(false);
    expect(approvedPackages(config)).toHaveLength(0);
    expect(cateringMenuItems(config)).toHaveLength(0);
    expect(config.catering.delivery.radius_miles).toBeNull();
    expect(config.catering.lead_time.minimum_notice).toBeNull();
  });

  it('dish dietary flags start blank even though names are filled in', () => {
    const { config } = pendingConfig();
    const idli = config.menu_items.find((m) => m.id === 'idli');
    expect(idli?.name).toBe('Idli');
    expect(idli?.vegan).toBeNull();
    expect(idli?.contains_nuts).toBeNull();
    expect(idli?.available_for_catering).toBeNull();
  });

  it('the example config is approved and complete enough to answer with', () => {
    const { config, report } = approvedConfig();
    expect(report.approved).toBe(true);
    expect(report.errors).toEqual([]);
    expect(hasApprovedPricing(config)).toBe(true);
    expect(approvedPackages(config)).toHaveLength(3);
  });
});

describe('derived views', () => {
  const { config } = approvedConfig();

  it('hides dishes not marked available for catering', () => {
    const names = cateringMenuItems(config).map((m) => m.name);
    expect(names).toContain('Idli');
    expect(names).not.toContain('Paneer Tikka'); // available_for_catering: false
  });

  it('narrows the price range to packages the headcount qualifies for', () => {
    // 15 guests: only the Tiffin Spread (min 15) applies.
    expect(perPersonRange(config, 15)).toEqual({ low: 16, high: 16 });
    // 40 guests: all three tiers apply.
    expect(perPersonRange(config, 40)).toEqual({ low: 16, high: 36 });
  });

  it('falls back to the full range rather than inventing one for a tiny party', () => {
    expect(perPersonRange(config, 2)).toEqual({ low: 16, high: 36 });
  });

  it('shows a seasonal item only inside its window', () => {
    const inWindow = activeSeasonal(config, new Date('2026-08-20T00:00:00Z'));
    expect(inWindow.map((s) => s.id)).toEqual(['onam-sadhya']);

    const outOfWindow = activeSeasonal(config, new Date('2026-10-01T00:00:00Z'));
    expect(outOfWindow).toHaveLength(0);
  });

  it('ignores a seasonal item with no end date', () => {
    const { config: c } = resolveConfig({
      approval: { status: 'approved' },
      restaurant: { name: 'X', phone: '555', address: {}, hours: [] },
      catering: {},
      packages: [],
      menu_items: [],
      seasonal: [{ id: 's', title: 'Forever', details: null, starts_on: '2020-01-01', ends_on: null }],
      faq_extras: [],
      escalation: {},
    });
    expect(activeSeasonal(c, new Date('2026-01-01T00:00:00Z'))).toHaveLength(0);
  });
});

describe('startup report', () => {
  it('lists what is still pending so the manager can see it on boot', () => {
    const loaded = pendingConfig();
    const text = formatStartupReport(loaded);
    expect(text).toContain('PENDING — not reviewed by a manager');
    expect(text).toContain('STILL MARKED PENDING_APPROVAL');
    expect(text).toContain('catering.delivery.radius_miles');
  });

  it('reports a clean bill for the approved config', () => {
    const text = formatStartupReport(approvedConfig());
    expect(text).toContain('APPROVED');
    expect(text).not.toContain('ERRORS (');
  });
});
