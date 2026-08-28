/**
 * Lead capture, and specifically partial-lead recovery: a half-finished lead is
 * worth far more than an abandoned form, so it must persist, must not require a
 * name, and must be completed rather than duplicated if the customer comes back.
 */

import { describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../server/app';
import { MemoryLeadStore } from '../server/lib/store';
import { isWorthSavingPartial, validateLead, headcountBand } from '../shared/validation';
import { approvedConfig, eventsNamed, makeContext } from './helpers';

describe('validation rules', () => {
  it('requires a name plus one contact method', () => {
    expect(validateLead({ conversationId: 'c', name: 'Asha' }).valid).toBe(false);
    expect(validateLead({ conversationId: 'c', email: 'a@b.test' }).valid).toBe(false);
    expect(validateLead({ conversationId: 'c', name: 'Asha', email: 'a@b.test' }).valid).toBe(true);
    expect(validateLead({ conversationId: 'c', name: 'Asha', phone: '555-010-4477' }).valid).toBe(
      true,
    );
  });

  it('keeps everything else optional', () => {
    const { valid, cleaned } = validateLead({
      conversationId: 'c',
      name: 'Asha',
      phone: '5550104477',
    });
    expect(valid).toBe(true);
    expect(cleaned.eventDate).toBeNull();
    expect(cleaned.headcount).toBeNull();
    expect(cleaned.eventType).toBeNull();
  });

  it('drops a bad optional value instead of rejecting the lead', () => {
    const { valid, cleaned } = validateLead({
      conversationId: 'c',
      name: 'Asha',
      email: 'a@b.test',
      eventDate: 'next Tuesday',
      zip: '',
      // @ts-expect-error intentionally malformed input to test runtime validation
headcount: 'lots',
    });
    expect(valid).toBe(true);
    expect(cleaned.eventDate).toBeNull();
    expect(cleaned.headcount).toBeNull();
  });

  it('rejects an impossible date but accepts a real one', () => {
    expect(validateLead({ conversationId: 'c', name: 'A', email: 'a@b.test', eventDate: '2026-02-30' }).cleaned.eventDate).toBeNull();
    expect(validateLead({ conversationId: 'c', name: 'A', email: 'a@b.test', eventDate: '2026-06-14' }).cleaned.eventDate).toBe('2026-06-14');
  });

  it('bands headcounts for reporting', () => {
    expect(headcountBand(10)).toBe('1-24');
    expect(headcountBand(40)).toBe('25-49');
    expect(headcountBand(75)).toBe('50-99');
    expect(headcountBand(150)).toBe('100-199');
    expect(headcountBand(400)).toBe('200+');
    expect(headcountBand(null)).toBe('unknown');
  });

  it('accepts a partial with only a contact method', () => {
    expect(isWorthSavingPartial({ conversationId: 'c', email: 'a@b.test' })).toBe(true);
    expect(isWorthSavingPartial({ conversationId: 'c', phone: '5550104477' })).toBe(true);
    expect(isWorthSavingPartial({ conversationId: 'c', name: 'Asha' })).toBe(false);
    expect(isWorthSavingPartial({ email: 'a@b.test' })).toBe(false);
  });
});

describe('store', () => {
  it('upserts on conversation id and never un-fills a field', async () => {
    const store = new MemoryLeadStore();

    const partial = await store.upsertByConversation({
      conversationId: 'k1',
      email: 'asha@example.test',
      headcount: 60,
      partial: true,
    });
    expect(partial.partial).toBe(true);

    const complete = await store.upsertByConversation({
      conversationId: 'k1',
      name: 'Asha',
      email: 'asha@example.test',
      headcount: null, // absent this time — must not wipe the earlier value
      partial: false,
    });

    expect(await store.list()).toHaveLength(1);
    expect(complete.id).toBe(partial.id);
    expect(complete.name).toBe('Asha');
    expect(complete.headcount).toBe(60);
    expect(complete.partial).toBe(false);
  });

  it('does not revert a completed lead to partial', async () => {
    const store = new MemoryLeadStore();
    await store.upsertByConversation({ conversationId: 'k2', name: 'A', email: 'a@b.test', partial: false });
    const after = await store.upsertByConversation({ conversationId: 'k2', email: 'a@b.test', partial: true });
    expect(after.partial).toBe(false);
  });
});

describe('route', () => {
  it('persists a partial lead without a name', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/lead')
      .send({
        conversationId: 'r1',
        email: 'abandoner@example.test',
        headcount: 80,
        eventType: 'corporate',
        partial: true,
      })
      .expect(202);

    const stored = await ctx.leads.getByConversation('r1');
    expect(stored).not.toBeNull();
    expect(stored?.partial).toBe(true);
    expect(stored?.email).toBe('abandoner@example.test');
    expect(stored?.headcount).toBe(80);

    expect(await eventsNamed(ctx, 'lead_partial_saved')).toHaveLength(1);
  });

  it('completes the same row when the customer comes back', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/lead')
      .send({ conversationId: 'r2', phone: '555-010-4477', partial: true })
      .expect(202);

    await request(app)
      .post('/api/lead')
      .send({
        conversationId: 'r2',
        name: 'Ravi',
        phone: '555-010-4477',
        eventDate: '2026-07-04',
        partial: false,
      })
      .expect(201);

    const all = await ctx.leads.list();
    expect(all).toHaveLength(1);
    expect(all[0]?.name).toBe('Ravi');
    expect(all[0]?.partial).toBe(false);
    expect(all[0]?.eventDate).toBe('2026-07-04');
  });

  it('does not save a partial with nothing to contact', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/lead')
      .send({ conversationId: 'r3', headcount: 40, partial: true })
      .expect(200);

    expect(await ctx.leads.list()).toHaveLength(0);
  });

  it('rejects an incomplete non-partial submit with field errors', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/lead')
      .send({ conversationId: 'r4', name: 'Nobody' })
      .expect(400);

    expect(res.body.ok).toBe(false);
    expect(res.body.errors.contact).toBeTruthy();
    expect(await ctx.leads.list()).toHaveLength(0);
  });

  it('notifies and returns confirmation copy with the response time', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    const res = await request(app)
      .post('/api/lead')
      .send({ conversationId: 'r5', name: 'Asha', email: 'asha@example.test' })
      .expect(201);

    expect(res.body.confirmation).toContain('within 1 business day');
    // Constraint #2 restated at the point of submission.
    expect(res.body.confirmation).toMatch(/confirm your date/i);
    expect(ctx.notifier.sent).toHaveLength(1);
  });

  it('carries ?src= through to the lead', async () => {
    const ctx = makeContext(approvedConfig());
    const app = createApp(ctx);

    await request(app)
      .post('/api/lead?src=instagram')
      .send({ conversationId: 'r6', name: 'Asha', email: 'asha@example.test' })
      .expect(201);

    expect((await ctx.leads.getByConversation('r6'))?.source).toBe('instagram');
  });
});
