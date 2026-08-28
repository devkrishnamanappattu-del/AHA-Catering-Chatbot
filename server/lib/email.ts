/**
 * Lead notification, behind an interface like the store is. Swap in whatever
 * the restaurant actually uses (SendGrid, Postmark, an SMS gateway) without
 * touching the route.
 *
 * With no SMTP host configured this logs instead of sending, so local
 * development and tests never try to deliver mail.
 */

import { env } from '../env';
import { headcountBand } from '../../shared/validation';
import type { StoredLead } from '../../shared/types';

export interface Notifier {
  notifyNewLead(lead: StoredLead): Promise<void>;
}

export function renderLeadEmail(lead: StoredLead): { subject: string; text: string } {
  const who = lead.name ?? 'Someone';
  const when = lead.eventDate ?? 'no date given';
  const heads = lead.headcount === null ? 'headcount not given' : `${lead.headcount} guests`;
  const status = lead.partial ? '[PARTIAL] ' : '';

  const subject = `${status}Catering enquiry — ${who}, ${when}, ${heads}`;

  const lines = [
    lead.partial
      ? 'This enquiry was auto-saved after the customer went quiet mid-form. It may be incomplete, but the contact details are real — worth a call.'
      : 'New catering enquiry from the website chat.',
    '',
    `Name:        ${lead.name ?? '—'}`,
    `Email:       ${lead.email ?? '—'}`,
    `Phone:       ${lead.phone ?? '—'}`,
    '',
    `Event date:  ${lead.eventDate ?? '—'}  (NOT confirmed — availability still needs checking)`,
    `Headcount:   ${lead.headcount ?? '—'} (${headcountBand(lead.headcount)})`,
    `Event type:  ${lead.eventType ?? '—'}`,
    `Delivery:    ${lead.fulfillment ?? '—'}`,
    `ZIP:         ${lead.zip ?? '—'}`,
    '',
    `Notes:       ${lead.notes ?? '—'}`,
    '',
    `Source:      ${lead.source ?? 'direct'}`,
    `Received:    ${lead.createdAt}`,
    `Lead ID:     ${lead.id}`,
  ];

  return { subject, text: lines.join('\n') };
}

export class ConsoleNotifier implements Notifier {
  async notifyNewLead(lead: StoredLead): Promise<void> {
    const { subject, text } = renderLeadEmail(lead);
    console.log(`\n[lead] ${subject}\n${text}\n`);
  }
}

export class SmtpNotifier implements Notifier {
  async notifyNewLead(lead: StoredLead): Promise<void> {
    const { subject, text } = renderLeadEmail(lead);

    // Imported lazily so nodemailer is never loaded in tests or in
    // console-only deployments.
    const { createTransport } = await import('nodemailer');
    const transport = createTransport({
      host: env.smtpHost,
      port: env.smtpPort,
      secure: env.smtpSecure,
      auth: env.smtpUser ? { user: env.smtpUser, pass: env.smtpPassword } : undefined,
    });

    await transport.sendMail({
      to: env.leadNotifyTo,
      from: env.leadNotifyFrom || env.smtpUser,
      subject,
      text,
    });
  }
}

/**
 * Never let a notification failure lose a lead: the lead is already persisted
 * by the time this runs, so a send error is logged and swallowed.
 */
export class SafeNotifier implements Notifier {
  constructor(private inner: Notifier) {}

  async notifyNewLead(lead: StoredLead): Promise<void> {
    try {
      await this.inner.notifyNewLead(lead);
    } catch (err) {
      console.error(
        `[lead] notification failed for ${lead.id} — the lead IS saved. ${(err as Error).message}`,
      );
    }
  }
}

export function createNotifier(): Notifier {
  const usable = env.smtpHost && env.leadNotifyTo;
  if (!usable) {
    if (env.isProduction) {
      console.warn(
        '[lead] SMTP_HOST / LEAD_NOTIFY_TO are not set — lead notifications will only be logged.',
      );
    }
    return new SafeNotifier(new ConsoleNotifier());
  }
  return new SafeNotifier(new SmtpNotifier());
}
