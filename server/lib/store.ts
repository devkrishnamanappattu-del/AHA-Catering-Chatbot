/**
 * Lead storage behind an interface, so the JSON file can be swapped for a real
 * CRM later without touching the routes. Implement `LeadStore` against
 * HubSpot/Salesforce/whatever and change one line in server/app.ts.
 */

import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';

import type { LeadInput, StoredLead } from '../../shared/types';

export interface LeadStore {
  /**
   * Upserts on `conversationId`. This is what makes partial-lead recovery work:
   * the abandonment timer writes a partial row, and if the customer later
   * finishes the form the same row is completed instead of duplicated.
   */
  upsertByConversation(input: LeadInput): Promise<StoredLead>;
  get(id: string): Promise<StoredLead | null>;
  getByConversation(conversationId: string): Promise<StoredLead | null>;
  list(): Promise<StoredLead[]>;
}

/** New non-null values win; existing values survive a null. Never un-fills a field. */
function merge(existing: StoredLead, input: LeadInput): StoredLead {
  const pick = <K extends keyof LeadInput>(key: K): StoredLead[K] => {
    const next = input[key];
    return (next === null || next === undefined ? existing[key] : next) as StoredLead[K];
  };

  return {
    ...existing,
    name: pick('name'),
    email: pick('email'),
    phone: pick('phone'),
    eventDate: pick('eventDate'),
    headcount: pick('headcount'),
    eventType: pick('eventType'),
    fulfillment: pick('fulfillment'),
    zip: pick('zip'),
    notes: pick('notes'),
    source: input.source ?? existing.source,
    // Once a lead has been submitted for real it never reverts to partial.
    partial: existing.partial === false ? false : input.partial !== false,
    updatedAt: new Date().toISOString(),
  };
}

function toStored(input: LeadInput): StoredLead {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    conversationId: input.conversationId,
    name: input.name ?? null,
    email: input.email ?? null,
    phone: input.phone ?? null,
    eventDate: input.eventDate ?? null,
    headcount: input.headcount ?? null,
    eventType: input.eventType ?? null,
    fulfillment: input.fulfillment ?? null,
    zip: input.zip ?? null,
    notes: input.notes ?? null,
    source: input.source ?? null,
    partial: input.partial === true,
    createdAt: now,
    updatedAt: now,
  };
}

// ---------------------------------------------------------------------------

export class MemoryLeadStore implements LeadStore {
  private rows: StoredLead[] = [];

  async upsertByConversation(input: LeadInput): Promise<StoredLead> {
    const idx = this.rows.findIndex((r) => r.conversationId === input.conversationId);
    if (idx >= 0) {
      const existing = this.rows[idx]!;
      const updated = merge(existing, input);
      this.rows[idx] = updated;
      return updated;
    }
    const created = toStored(input);
    this.rows.push(created);
    return created;
  }

  async get(id: string): Promise<StoredLead | null> {
    return this.rows.find((r) => r.id === id) ?? null;
  }

  async getByConversation(conversationId: string): Promise<StoredLead | null> {
    return this.rows.find((r) => r.conversationId === conversationId) ?? null;
  }

  async list(): Promise<StoredLead[]> {
    return [...this.rows];
  }
}

// ---------------------------------------------------------------------------

export class JsonFileLeadStore implements LeadStore {
  private readonly file: string;
  /** Serialises writes so two concurrent submits can't clobber each other. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(dataDir: string, cwd = process.cwd()) {
    this.file = resolvePath(cwd, dataDir, 'leads.json');
    mkdirSync(dirname(this.file), { recursive: true });
  }

  private read(): StoredLead[] {
    try {
      const text = readFileSync(this.file, 'utf8');
      const parsed = JSON.parse(text);
      return Array.isArray(parsed) ? (parsed as StoredLead[]) : [];
    } catch {
      return [];
    }
  }

  private write(rows: StoredLead[]): void {
    writeFileSync(this.file, JSON.stringify(rows, null, 2), 'utf8');
  }

  private enqueue<T>(fn: () => T): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async upsertByConversation(input: LeadInput): Promise<StoredLead> {
    return this.enqueue(() => {
      const rows = this.read();
      const idx = rows.findIndex((r) => r.conversationId === input.conversationId);
      if (idx >= 0) {
        const updated = merge(rows[idx]!, input);
        rows[idx] = updated;
        this.write(rows);
        return updated;
      }
      const created = toStored(input);
      rows.push(created);
      this.write(rows);
      return created;
    });
  }

  async get(id: string): Promise<StoredLead | null> {
    return this.read().find((r) => r.id === id) ?? null;
  }

  async getByConversation(conversationId: string): Promise<StoredLead | null> {
    return this.read().find((r) => r.conversationId === conversationId) ?? null;
  }

  async list(): Promise<StoredLead[]> {
    return this.read();
  }
}
