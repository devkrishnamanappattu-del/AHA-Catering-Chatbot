# How to fill in `catering.config.json`

**Read this once before you edit anything. It takes about five minutes.**

This file is the chatbot's entire memory. If a fact is in here, the bot will say it.
If a fact is *not* in here, the bot will say it doesn't have that answer and hand the
customer to the form or the phone.

There is no third option. The bot cannot look anything up, cannot estimate, cannot
work something out from a similar field, and cannot "use its judgement". That's
deliberate — a made-up delivery radius or a made-up price is a real problem for the
restaurant, so the bot is built to say "let me get you a direct answer" instead.

**Saying "I don't have that, let me connect you" is a success, not a failure.**
Don't feel pressure to fill in a field you're not sure about. Leaving it blank is
always the safe choice.

---

## The three states a field can be in

Every single field can be in one of three states:

| What you write | What it means | What the bot does |
| --- | --- | --- |
| `"PENDING_APPROVAL"` | Nobody has reviewed this yet | Refuses the topic, offers the form or phone |
| `null` (no quotes) | This genuinely doesn't apply to us | Refuses the topic, offers the form or phone |
| A real value | A manager approved this | Says it, word for word |

`PENDING_APPROVAL` and `null` behave identically to the customer. The difference is
for you: `PENDING_APPROVAL` shows up on the "still to do" list when the server starts,
and `null` doesn't. So use `PENDING_APPROVAL` for "I still need to check this" and
`null` for "we don't do that / not applicable".

**Every field supports being left blank.** You never have to invent a value.

---

## Editing rules

1. **Don't delete keys.** Change the value, keep the name. If a field doesn't apply,
   set it to `null`.
2. **Text goes in double quotes.** `"72 hours"`, `"(555) 010-4477"`.
3. **Numbers do not.** `250`, not `"250"`.
4. **`null`, `true` and `false` are never in quotes.** `"true"` is the *text* "true"
   and will confuse things.
5. **No trailing commas.** The last item in a list or block must not have a comma
   after it. This is the single most common way to break the file.
6. **Every entry needs a comma after it except the last one.**

If you break the format, the server refuses to start and tells you which line is
wrong. It will not start with a half-broken file, so you can't accidentally take the
bot down with a typo — it just won't restart until it's fixed.

### Checking your work

Ask whoever runs the server to run:

```bash
npm run validate:config
```

It prints every field, grouped into "filled", "still pending approval" and "blank",
plus any mistakes. Nothing is sent anywhere and nothing goes live — it just checks.

---

## The approval switch

At the very top:

```json
"approval": {
  "status": "pending",
  "reviewed_by": null,
  "reviewed_on": null,
  "notes": null
}
```

Leave `status` as `"pending"` until you have read every line of the file. When you're
satisfied, change it to `"approved"` and put your name and the date in. In production
the server refuses to start on a config that is still `"pending"`, so nothing can go
live unreviewed by accident.

---

## Section-by-section

### `restaurant`

Name, phone, email, website, address, opening hours.

**`phone` is the one field that is genuinely required.** Every escape hatch the bot
has — allergy questions, anything it doesn't know, anything it's not allowed to
answer — ends with "call this number". Without it the server won't start.

`hours` is a list. Each row is a group of days and the hours for those days. Write
them however customers should read them:

```json
"hours": [
  { "days": "Monday - Thursday", "hours": "11:00 AM - 9:00 PM" },
  { "days": "Friday - Saturday", "hours": "11:00 AM - 10:00 PM" }
]
```

### `catering.lead_time` — how much notice you need

- `minimum_notice` — the phrase customers should hear: `"72 hours"`, `"3 business days"`.
- `minimum_notice_hours` — the same thing as a plain number, `72`. Used for internal
  checks only; the bot quotes the phrase above, not this.
- `rush_orders` — what to say when someone asks for something sooner. If you'd rather
  the team handle every rush request personally, set this to `null` and the bot will
  pass them straight to a person.

### `catering.minimums` — the smallest order you'll take

- `minimum_order_value` — a number, in dollars, no `$` sign: `250`.
- `minimum_headcount` — a number of guests: `15`.
- `notes` — e.g. whether the minimum is before or after delivery and tax. Customers
  ask this constantly, so it's worth filling in.

Fill in whichever you actually use. If you only have a headcount minimum, set
`minimum_order_value` to `null`.

### `catering.delivery`

- `offered` — `true` or `false`.
- `radius_miles` — a number. **This is a field the bot is specifically prevented from
  guessing**, so if it's blank the bot will always route delivery-range questions to a
  person.
- `radius_notes` — where the radius is measured from, and what happens outside it.
- `fee_structure` — the sentence customers should hear, e.g.
  `"$25 flat within 10 miles, $45 from 10 to 20 miles."`
- `base_fee` / `free_delivery_over` — the same numbers on their own, so the bot can
  recognise them as approved figures.

### `catering.pickup`

Whether pickup is an option, and where from.

### `catering.setup` — the question that loses the most orders

Whether someone sets the food out on arrival, chafing dishes, serving utensils, and
whether staff can stay. `description` should be a plain sentence about what actually
happens when the van arrives.

### `catering.serviceware`

Plates, cutlery, napkins, cups. `included: true` with `fee: 0` means "included, no
charge". `fee: 0` is a real approved value — it is not the same as blank.

### `catering.large_orders`

The biggest headcount you'll take, and what happens above it.

### `catering.deposit` and `catering.cancellation`

The deposit rule and the cancellation policy, in the words you want quoted.

**The bot never takes payment details of any kind** — not a card number, not part of
one. Deposits are always handled by staff off-platform. That's built into the code and
can't be changed from this file.

### `catering.payment`

Which payment methods you accept. Again, informational only.

---

## `packages` — the price tiers

Each package looks like this:

```json
{
  "id": "tier-2",
  "name": "Classic Buffet",
  "description": "The standard event buffet.",
  "price_per_person": 24,
  "minimum_headcount": 20,
  "includes": [
    "Two appetisers",
    "Two curries",
    "Biryani or rice"
  ],
  "available": true,
  "notes": null
}
```

- `id` — leave these alone.
- `price_per_person` — a plain number, no `$`. **This is the field that controls
  whether the bot gives price estimates at all.** If no package has an approved price,
  the bot skips the estimate entirely rather than hedging with a vague number.
- `available` — set to `false` to hide a tier without deleting it.
- `includes` — a list of short lines. Keep them short; they get read on a phone.

When at least one price is approved, the bot shows a **range** across your tiers and
always adds "your final quote is confirmed by our team". It never presents an estimate
as a firm quote.

---

## `menu_items` — dishes and their attributes

```json
{
  "id": "vegetable-kurma",
  "name": "Vegetable Kurma",
  "description": "Mixed vegetables in a coconut and cashew gravy.",
  "category": "Curry",
  "vegan": false,
  "vegetarian": true,
  "contains_dairy": true,
  "contains_nuts": true,
  "spice_level": "mild",
  "available_for_catering": true,
  "notes": null
}
```

- `available_for_catering` — **only `true` makes a dish visible to the bot.** `null`
  means "nobody has confirmed", and the bot treats that as a no. This is how you keep
  a dish on the dine-in menu without offering it for catering.
- `spice_level` — exactly one of `"mild"`, `"medium"`, `"hot"`, or `null`.
- `vegan`, `vegetarian`, `contains_dairy`, `contains_nuts` — `true`, `false`, or
  `null`.

### About the dietary flags — please read this part

The bot will repeat these flags exactly as written, and **only** these flags. It will
say "our config lists this as vegan" or "this one is listed as containing nuts". It
will never say a dish is *safe* for anyone, and it will never answer an allergy
question — anything that sounds like an allergy, an intolerance, coeliac disease or
cross-contamination is handed straight to a person on the phone, every time, with no
exceptions. That is hard-coded and cannot be switched off from this file.

So: `null` is the correct answer whenever you are not completely certain. A blank flag
costs you nothing. A wrong one is a safety problem.

The dish names and descriptions in the starter file are pre-filled so you have
something to edit, but **every dietary flag starts blank on purpose.** Someone who
knows the kitchen needs to go through them.

---

## `seasonal` — things that expire on their own

```json
{
  "id": "onam-sadhya",
  "title": "Onam Sadhya Platter",
  "details": "Traditional banana-leaf Sadhya platter.",
  "starts_on": "2026-08-01",
  "ends_on": "2026-09-15"
}
```

Dates are `YYYY-MM-DD`. The bot mentions the item only between those two dates and
then stops on its own — you don't have to remember to remove it.

**An item with no `ends_on` is ignored completely.** Seasonal things must expire.

Set `"seasonal": []` when you have nothing running.

---

## `faq_extras` — anything the other sections don't cover

Free-form question-and-answer pairs. The answer is quoted as approved fact, so write
it the way you want a customer to hear it.

```json
"faq_extras": [
  {
    "question": "Do you cater on public holidays?",
    "answer": "Holiday catering is available but books up early - the team confirms each date individually."
  }
]
```

Use `[]` when there are none.

---

## `escalation` — what customers hear when the bot hands them off

- `response_time` — e.g. `"within 1 business day"`. Shown on the confirmation screen
  after someone submits an enquiry, so make it a promise you can keep.
- `phone_hours_note` — when the catering line is actually answered.
- `allergy_message` — the exact wording used for every allergy or dietary-safety
  question. Keep it warm and get them to the phone quickly. If you leave it blank the
  bot uses a safe built-in wording — it will never skip the handoff.

---

## Two things the bot will never do, no matter what you put in this file

1. **Confirm that a date is available.** It has no access to the booking calendar. It
   collects the requested date and says the team will confirm. There is no field that
   turns this on.
2. **Give allergy or dietary-safety advice.** Every allergy question goes to a human on
   the phone.

---

## Quick checklist before you flip `approval.status` to `"approved"`

- [ ] Phone number is correct and someone answers it
- [ ] Lead time matches what the kitchen can actually do
- [ ] Minimum order value / headcount are current
- [ ] Delivery radius and fees are current
- [ ] Setup description matches what the drivers actually do on arrival
- [ ] Every package price is current
- [ ] Every dish marked `available_for_catering: true` really is available
- [ ] Every dietary flag was checked by someone who knows the kitchen — anything
      uncertain is `null`
- [ ] Cancellation and deposit wording matches the paperwork
- [ ] `response_time` is a promise the team can keep
- [ ] Any seasonal item has an `ends_on` date
- [ ] `reviewed_by` and `reviewed_on` filled in

---

## Where the missing answers show up later

Every time a customer asks something the bot couldn't answer, the question is logged
verbatim. The dashboard at `/admin/stats` lists them under **Unanswered questions**.

That list is the most useful thing this system produces. It tells you exactly which
fields to fill in next, in the order customers actually care about. Check it weekly
for the first month.
