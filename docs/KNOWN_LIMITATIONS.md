# Known limitations and risks

## Product scope

- **The help assistant can be wrong.** Ask Opportunity Radar AI (DeepSeek) answers from a product guide and is told
  not to invent facts, but like any AI it can make mistakes; it says so in the chat. It cannot see accounts or the
  live list of opportunities.
- **AI can still be wrong.** DeepSeek powers the assistant, Check a notice and, when the user asks, letters. Checks
  drop quotes and figures that have no source, but wording can still overstate; the app tells people to read before sending.
  AI spending stops at a monthly limit (`ai.monthly_budget_usd`, 5 US dollars); the built-in tools then take over.
- **The Python AI service (`ai-service/`) is not hosted.** CV files are read by the built-in parser, which can miss
  unusual layouts.
- **Scholarships depend on administrators.** Most programmes publish no feed. Six checked ones are live. Uganda public
  tenders also wait for a permitted feed.
- **Some job listings show "May be out of date".** Remotive returns only its latest jobs, so an older one cannot be
  re-checked after 72 hours.
- **ReliefWeb** needs an approved appname before it can be enabled.
- **Payments are not activated.** The Pesapal adapter is complete and unit-tested against the documented API 3.0
  contract with mocked responses, but it has **not** been exercised against the Pesapal sandbox or production (no
  merchant credentials). Checkout returns "Online payments are not yet activated" in production until credentials are
  set and `payments.enabled` is switched on.
- **Cards are not charged automatically.** The owner wants the card charged when the trial ends. Pesapal supports recurring card
  payments that the customer accepts on its page, but its documentation does not say whether the first charge can wait for a trial.
  Confirm that when the merchant account is opened. Until it is built and tested, people pay by hand each month and the site says so.
- **Email is not configured.** Notifications are recorded in-app; email deliveries are marked `skipped` until
  `EMAIL_PROVIDER`, `EMAIL_API_KEY` and `EMAIL_FROM` are set. Password-reset emails therefore cannot be delivered in
  production yet; administrators can help users through the contact form.
- **Device pop-ups** go to at most 25 devices per 15-minute tick, so a large audience needs a queue. iPhones and iPads show them only
  after "Add to Home Screen" (iOS 16.4 or later).
- **WhatsApp/SMS** channels are not implemented.
- **Local amounts are estimates.** They use one public daily rate, which differs from what a bank charges, and in some countries from
  the everyday rate. Payment is in US dollars. Members can choose another currency.
- **The site is in English only.** Currency follows the member's country; language does not.
- **Prices are in US dollars.** Pesapal accepts USD card payments; whether mobile-money methods are offered for USD
  depends on the merchant account. Confirm with Pesapal before launch, or offer local-currency prices per country.
- **No company capability statement.** Companies get tender matching and a tracker, but the CV builder produces
  personal CVs only (useful for key-expert CVs in bids). A company profile/capability-statement document is not built.
- **`plans.price_ugx` is unused** since migration 0004 (kept so the previous Worker version kept working during the
  switch). Drop it in a later migration.

## Technical

- **Documents use Workers KV**, because the Cloudflare login has no R2 permission. KV is eventually consistent
  (a download right after upload from another region can briefly 404) and the free tier allows 1,000 writes/day.
  Switching to R2 is a contained change behind `DocumentStore` in `worker/lib/providers.ts`.
- **A cancelled print still counts as an export**, because browsers do not report it. The same unchanged CV is free to print again for
  24 hours.
- **Ranking scores up to 5,000 open listings per request** (about 1,300 today). Beyond that it needs stored scores.
- **Workers Free plan limits** (10 ms CPU and 50 subrequests per invocation) can be reached by large ingestion
  batches; `ingestion.max_tasks_per_tick` (default 3) keeps each tick small. If runs show CPU-limit errors, lower it to
  1 or move to the Workers Paid plan (ask before enabling any paid service).
- **Heuristic requirement extraction** can produce generic "skills mentioned" (e.g. "research"). Listings are labelled
  "extracted automatically — confirm on the official page", and confidence is capped at medium.
- **Deadline timezones** are inferred from the country for World Bank notices; other sources' deadlines are stored
  as published (UTC where unspecified).
- **Open Graph image is SVG**, which some social platforms do not render; replace with a PNG for rich previews.
- **Privacy policy and terms** have not had legal review.
- **Lint-time dependency advisory**: moderate `minimatch` issue inside `typescript-eslint` (development only).

## Accessibility

Keyboard navigation, visible focus, labelled controls, skip link, dialog focus management and colour-contrast-safe
palette were implemented and spot-checked; there has been no full WCAG 2.2 AA audit with assistive technology.
Known gaps: the kanban tracker relies on modal editing rather than drag-and-drop (keyboard-friendly, but no live region
announcements of moves), and CV preview thumbnails are decorative (`aria-hidden`) with the content available in the
form fields.
