# AHA South Indian Cuisine — catering assistant

An embeddable chat widget for the catering landing page. It answers the four or
five logistics questions that stand between "I'm interested" and "I filled out
the form", then captures the enquiry.

**Success is a submitted enquiry, not a long conversation.** Every design
decision here is in service of shortening that path.

```
<script src="https://your-host/embed/aha-catering.js"
        data-api-base="https://your-host" defer></script>
```

---

## The five constraints

These are business-critical and are enforced in code, not just in the prompt. If
you change one thing in this repo, don't change these.

| # | Constraint | Where it's enforced |
| --- | --- | --- |
| 1 | Only facts from the approved config | [`config/catering.config.json`](config/catering.config.json) is the only source. The prompt is generated from it ([`promptBuilder.ts`](server/lib/promptBuilder.ts)), and [`guards.ts`](server/lib/guards.ts) blocks any figure that isn't in it. |
| 2 | Never confirm date availability | The date step is a plain input, not a lookup. The guard blocks affirmative availability claims in any phrasing. |
| 3 | Allergy questions go to a human | [`shared/escalation.ts`](shared/escalation.ts) keyword check runs on the client *and* the server, before the model. Plus an explicit prompt rule. |
| 4 | The API key never reaches the client | Only [`server/lib/anthropic.ts`](server/lib/anthropic.ts) touches it. A test asserts nothing under `src/` or `shared/` can reach it. |
| 5 | No payment information | Card-shaped input is detected and redacted before it's sent or stored; the guard blocks the bot from asking. |

Every one of these has a test in [`tests/`](tests/). They are the tests to run
before any deploy.

### On constraint 1

The bot cannot estimate, interpolate, round, or reason its way to a fact. If a
delivery radius isn't in the config, it doesn't have one — not "typically about
15 miles", not a guess from a related field.

**"I don't have that, let me connect you" is a successful outcome.** It's logged,
surfaced on the dashboard, and turns into the list of config fields to fill in
next. A hallucinated radius or price is a real financial and reputational problem
for the restaurant; a routed question is a lead.

---

## Getting it running

Requires Node 20.11+.

```bash
npm install
cp .env.example .env          # then put a real ANTHROPIC_API_KEY in it
```

For local development, point at the sample config so there's something to
answer with:

```bash
# in .env
CATERING_CONFIG_PATH=config/catering.config.example.json
ALLOW_UNAPPROVED_CONFIG=true
```

Two terminals:

```bash
npm run dev:server
```

```bash
npm run dev:web
```

Then open <http://localhost:5173>. The Vite dev server proxies `/api` and
`/admin` to the server on 8787.

| Command | What it does |
| --- | --- |
| `npm run dev:server` | API server on :8787, restarts on change |
| `npm run dev:web` | Demo page + widget on :5173 |
| `npm test` | The full suite, including all five constraint boundaries |
| `npm run typecheck` | Both tsconfigs |
| `npm run validate:config` | Field-by-field config report; exits non-zero on errors |
| `npm run build` | Demo page + the embeddable bundle |
| `npm start` | Production server |

---

## Layout

```
config/
  catering.config.json          the ONLY source of business facts
  catering.config.example.json  fictional sample data, for dev and tests
  system-prompt.md              persona + rules; facts are injected at runtime
  README.md                     written for the restaurant manager

shared/     used by BOTH client and server — no server-only imports allowed here
  config-types.ts    the config schema
  config-resolve.ts  PENDING_APPROVAL -> null, plus the validation report
  escalation.ts      allergy detection and the escalation wording
  payment.ts         card detection and redaction
  quote.ts           the guided flow's steps and ordering
  validation.ts      lead validation
  types.ts           wire types

src/
  widget/   launcher, panel, message list, composer, quick replies
  flows/    the guided quote flow and the lead form
  lib/      API client, session storage, ?src= attribution, embed options
  mount.tsx shadow-DOM mount
  main.tsx  the single-script-tag entry

server/
  routes/   /api/chat  /api/lead  /api/config  /api/analytics  /admin/stats
  lib/      config loader, prompt builder, output guards, stores, email, auth
```

---

## How a message is handled

```
user types
  │
  ├─ card-shaped?  ── yes ─▶ refuse, redact, never send            (constraint 5)
  ├─ allergy words? ── yes ─▶ escalate to phone, never send        (constraint 3)
  │
  ▼
POST /api/chat  ──▶  system prompt built from config  ──▶  claude-sonnet-4-6
  │
  ▼
output guards
  ├─ money/distance not in config? ─▶ replace + log unanswered     (constraint 1)
  ├─ claims a date is available?   ─▶ replace with the deferral    (constraint 2)
  └─ asks for card details?        ─▶ replace                      (constraint 5)
  │
  ▼
reply
```

The allergy and payment checks run client-side too, so those two never cost a
round trip. The server repeats them because a client-side check isn't a control.

### Why not streaming

A guard can only inspect a complete message. Replies are two or three sentences
by design, so buffering costs little — and an airtight price/date check is worth
more here than tokens appearing a second sooner. A typing indicator covers the
wait.

### The `[[NO_ANSWER]]` marker

When the model has no approved answer it prefixes its reply with `[[NO_ANSWER]]`.
The server strips the marker, logs the customer's question verbatim, and returns
the reply. That log is what populates the dashboard's most useful section.

---

## The config

[`config/README.md`](config/README.md) is written for a non-technical manager and
is the document to hand over. The short version:

- Every field can be `"PENDING_APPROVAL"`, `null`, or a real value. The first two
  behave identically to the customer — the bot escalates.
- `approval.status` must be `"approved"` before the server will start in
  production. `ALLOW_UNAPPROVED_CONFIG=true` overrides this for local work.
- On boot the server prints every field grouped into filled / pending / blank.
- Seasonal items need an `ends_on` and expire on their own.
- Dish names ship pre-filled; **every dietary flag ships blank on purpose.**

Two configs are in the repo. `catering.config.json` is the real one and starts
entirely unapproved. `catering.config.example.json` is fictional sample data used
by the tests and the local demo — never point production at it.

---

## Analytics

`/admin/stats` (HTTP basic auth via `ADMIN_USER` / `ADMIN_PASSWORD`), with the
same data at `/admin/stats.json`.

- Conversations started, and how many reached the quote flow
- Completed vs. abandoned flows, **and the step abandonment happened on**
- Enquiries captured, split by event type, headcount band and `?src=`
- Escalations to phone, by reason
- Guard trips, by type
- **Unanswered questions, verbatim**

That last section is the point. It tells the manager exactly which config fields
to fill in next, ordered by what customers actually keep asking. Check it weekly
for the first month.

`?src=` is read from the page URL, kept in `sessionStorage` for the tab, and
lands on the lead's hidden `source` field — so leads can be attributed to
Instagram, Google, the menu PDF, or print.

---

## Leads

Fields: name, email, phone, event date, headcount, event type, delivery/pickup,
ZIP, notes, and a hidden `source`.

**Only name plus one contact method is required.** Everything else is optional,
and a malformed optional value is dropped rather than blocking the submit.

**Partial-lead recovery.** Once a customer has given an email or phone, an
inactivity timer (90s) and a `pagehide` beacon save whatever exists so far. Both
upsert on `conversationId`, so a partial that later completes is filled in rather
than duplicated, and a completed lead never reverts to partial. Partial leads are
emailed with a `[PARTIAL]` subject prefix — they're worth a call.

Storage sits behind the `LeadStore` interface
([`server/lib/store.ts`](server/lib/store.ts)). The JSON file implementation is
the default; implement the same interface against a CRM and change one line in
`server/index.ts`. `Notifier` works the same way for email.

---

## The widget

Mobile-first, since that's where the traffic is. Fills most of the viewport on
mobile, sits as a card on desktop. 16px minimum body text, 44px minimum tap
targets, warm spice palette rather than SaaS blue.

Opens with a greeting and quick-reply chips — mobile users tap far more than they
type. After any answer it offers **one** next step, never a stack of CTAs.

The guided flow renders as a dock above the composer rather than inline in the
transcript. That's what makes "break out and come back" work: a freeform question
mid-flow doesn't displace the step, and the current step is recomputed from the
answers rather than tracked separately.

Accessibility: `aria-expanded`/`aria-controls` on the launcher, `role="dialog"` on
the panel, `role="log"` with `aria-live="polite"` on the transcript, labelled
composer, visible focus rings, Escape closes and returns focus to the launcher.
The panel is deliberately not modal — the page behind stays usable — so focus is
managed rather than trapped.

Conversation state lives in `sessionStorage` so a refresh doesn't wipe the flow.
**Never `localStorage`** — that blob holds contact details once the customer
reaches the contact step, and it must not outlive the tab.

### Embedding

One tag. React and the CSS are bundled into the single file; the CSS is injected
into a shadow root so the host page's styles can't reach in and the widget's
reset can't leak out.

```html
<script src="https://your-host/embed/aha-catering.js"
        data-api-base="https://your-host"
        data-launcher-label="Catering help"
        defer></script>
```

`npm run build:widget` writes `dist/widget/aha-catering.js`, which the server
serves from `/embed/`. The filename is deliberately unhashed — the tag on the
restaurant's page is written once and must keep working across deploys.

---

## Notes on choices

**Tailwind v3, not v4.** The widget renders in a shadow root. v3's utilities are
self-contained; v4 emits its theme tokens on a top-level selector that a shadow
root doesn't inherit from the same way. v3 is the lower-risk choice here.

**`claude-sonnet-4-6`** with thinking disabled and `effort: "low"`. Sonnet 4.6
defaults to `effort: "high"`, which is latency this use case doesn't need — the
answers are short and literal. The model is configurable via `ANTHROPIC_MODEL`.

**The prompt is assembled, not written.** `config/system-prompt.md` holds the
persona and the rules; the facts are generated from the config at startup. That
way a manager reviewing the JSON is reviewing everything the bot can say — no
fact can sneak in via the prompt file.

---

## Before deploying

- [ ] `npm test` passes
- [ ] `npm run validate:config` is clean
- [ ] `approval.status` is `"approved"` and `ALLOW_UNAPPROVED_CONFIG` is unset
- [ ] `ANTHROPIC_API_KEY` is set server-side only
- [ ] `ADMIN_PASSWORD` is set to something real
- [ ] `ALLOWED_ORIGINS` lists the catering page's origin, not `*`
- [ ] `LEAD_NOTIFY_TO` and SMTP are configured, or you're happy with console logs
- [ ] Someone answers the phone number in the config
