# Codex handoff — Opportunity Radar

Date: 25 December 2026 · Production: https://opportunity-radar.omodingisaac123.workers.dev

Sections 1 to 6 describe the December release and the current state. From section 7 on is the November history: still
useful for the reasons behind the design, but where the two differ, the first part is right.

## 1. Where things are

| Item                | Value                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------- |
| Repository          | https://github.com/Isaac25-lgtm/opportunity-radar, branch `main` (everything is pushed there)            |
| Live Worker version | `3b34b82c-17ef-469e-96ae-0d1e0d82ffc8` at 100%                                                           |
| Rollback version    | `7187b373-aa96-4109-9ca1-7810c25a1052`. Do not go back past `75db1fbc-…` (it has the missing-script fix) |
| Migrations          | `0001` to `0014` applied to production, all additive                                                     |
| Tests               | 605 passing (Vitest). They need no local server: `npx vitest run`                                        |
| Default branch      | `main` on GitHub. `release/v1.0` is an old branch with nothing that is missing from `main`               |

## 2. What the owner asked for in December

1. "fix everything" (an outside review, checked claim by claim first) and "also audit the existing code".
2. "all the tests will be on the live system - I do not have RAM to waste on local host tests". **Rule: no local
   servers** (`wrangler dev`, Playwright against localhost). Unit and integration tests run in memory; everything else is
   checked on a preview URL and then on production.
3. "give it capabilities to write also ordinary CVs and cover letters without colorings".
4. "run tests on the browser on the full system functionality and give Codex a handoff".
5. "look at the dashboard - give it the look of a proper homepage".
6. "make sure there are pop up notifications".
7. "make sure it is ADA compliant since I am going to market it abroad".
8. Amounts in US dollars for visitors ("shillings only makes it look locally built", "people trust international systems more"), and
   local "once someone signs in and selects a geographic region" (25 December, section 4d). This replaces the earlier wish to follow
   the country of the visit. Translating the site is not done.

Left out on purpose, because they need the owner: online payments and trials (merchant account), email (provider), a
Gemini adapter, "agents", WhatsApp, Google Calendar sync, a new headline, a CI workflow.

## 3. What changed

**Matching and ranking** (`worker/domain/matching/`, `worker/domain/feed.ts`)

- Whether you can apply is separate from how well it fits. "You qualify" appears only when a person checked the
  requirements; requirements read automatically give "You may qualify" at best.
- Every open listing is scored before ranking (it used to be the newest 400).
- Personal rules (places, employers to avoid, full funding only) are never broken by a recommendation.
- A remote-only person no longer sees office jobs near the top (capped at 35). A tender outside a firm's area is capped at 50. Job titles must share the kind of work, not one common word ("Recruitment Analyst" is not "Data Analyst"). Another kind of job that
  shares only one skill is capped at 45, below the alert level.

**Check a notice** (`/app/check`, `worker/routes/check.ts`, `worker/domain/notice.ts`): paste a notice or choose a PDF or
Word file. AI facts are kept only with a quote that is really in the notice. Private to the user.

**Plain CV and letters** (section 4).

**Sources** (`docs/OPPORTUNITY_SOURCES.md`): 15 automatic sources, about 1,300 open listings. New sources are checked on the next
tick. The World Bank source reads every notice still open, and takes the country from
the title, project or contact when the country field is empty. An unchanged listing counts as re-checked only if the source
was read far enough to prove it (`still_listed` and `read_back_to` in `worker/domain/ingestion/types.ts`).

**Alerts and reminders** (`worker/domain/alerts.ts`): page through all members and resume; reminders at 72 and 24 hours.

**The "Something went wrong" bug.** During a release, an old edge server answered a request for a new script with the
home page, marked "cache for a year", which broke the site for that browser. Now a missing file is a real 404 that is
never cached (`worker/index.ts`, `not_found_handling: "none"`), scripts live in `/static/`, and a page that fails to load
its script retries (`src/lib/lazyPage.ts`). `tests/unit/assets.test.ts` guards this.

**Dashboard** (`src/pages/app/Dashboard.tsx`): looks like a home page now, with the same sections in the same order. An
edge-to-edge photo greeting (`HeroSlideshow` with `light`; its photos follow the person's profiles), photo cards for the three
profiles, and the site footer. `AppLayout` lets only `/app` run edge to edge.

**Pop-up notifications** (section 4b).

**Smaller:** closing dates show the earlier of the official and the reader's day; error messages scroll into view; a
dropped read is retried once (saves never are); page titles; plainer wording.

## 4. Plain CV and letters

- **Template:** `plain` in `CV_TEMPLATES`. `src/cv/plain.tsx` draws the CV and the letter; `src/cv/plainDocx.ts` makes the
  same two in Word. Black text on white, ruled headings, "Name | CV | Page 1" footer, no accent colour.
- **Letters:** `shared/letter.ts` (request schema, formal layout), `src/components/LetterForm.tsx` (dialog),
  `src/pages/app/CoverLetter.tsx` (editor with a live page beside it), `LetterPrint.tsx` (PDF). Cover or motivation letter, for a
  saved listing or any role typed in.
- **AI is off until the user switches it on** for that letter. `worker/domain/letter.ts` removes the name, contacts, links
  and referees first, and drops any sentence with a figure that is in neither the CV nor the notice. If AI fails, the user gets
  the built-in draft and their allowance back.
- **Printing:** page numbers use CSS `@page` boxes. An empty `@top-left` box is what turns off Chrome's own date and address
  header. Keep it.

## 4b. Pop-up notifications

- **While the site is open:** `src/components/Popups.tsx` asks `GET /api/notifications/new?after=` every minute and shows up to two
  cards for 12 seconds. What was already shown is kept in `localStorage` (`popups_seen:<user>`), so a card does not come back.
- **When the site is closed:** Web Push, with no outside account to pay for. `worker/lib/webPush.ts` signs (VAPID, RFC 8292) and encrypts (RFC 8291)
  with WebCrypto. The signing key is created on first use and kept in the D1 table `push_key`. **Do not delete that row:** every
  device would have to switch pop-ups on again.
- **Sending:** `worker/domain/popups.ts` runs on each tick, before the digests, for at most 25 devices. Deadlines and follow-ups go at once; new
  matches follow the chosen alert frequency; quiet hours hold everything. A failed send is tried again; a browser that is gone is removed.
- **Only known push services** are contacted (Google, Mozilla, Apple, Microsoft). `public/sw.js` handles pop-ups only and caches nothing. Keep
  it that way: a caching worker could bring back the "Something went wrong" bug.
- Switched on per device in Settings or from the "Never miss a deadline" card. Signing out switches the device off. iPhones need "Add to Home Screen" first.

## 4c. Accessibility

Target WCAG 2.2 AA, the standard behind the ADA. The rules for new code, the checker (`node scripts/a11y.mjs <address>`) and what is still open are in
[ACCESSIBILITY.md](ACCESSIBILITY.md). Run the checker on the preview before each release. Never write "certified" on the site.

## 4d. Amounts: US dollars first, local for members

- **Visitors see US dollars only**, wherever they are (the owner's decision, 25 December 2026). Do not bring back detection by the
  country of the visit.
- **Members** see their own currency small, next to the dollars, once they choose a country in their profile (career, academic,
  business, in that order). `GET /api/public/money` (`worker/index.ts`) decides. The plan price in large type is always in dollars.
- **Choice:** "Currency" in the footer and in Settings. Saved in `users.currency` (NULL = follow the profile) or, for visitors,
  `localStorage` (`or-currency`).
- **Rates:** `worker/lib/rates.ts`, step `rates` of the 15-minute schedule, at most once in 20 hours. Free public-domain feed
  (fawazahmed0/currency-api) with a mirror, checked before it is stored in `exchange_rates`. Rates older than 14 days are not used:
  the site goes back to dollars.
- **Payment is always in US dollars.** The local amount is an estimate and every price says what is charged.
- **Companies:** turnover bands are in US dollars and also shown in the local currency; contract sizes have their own currency
  (`contract_currency`). Notices keep amount and currency (`min_turnover_amount`, `min_turnover_currency`). A bare "$" is never
  guessed. A converted minimum excludes a firm only when it is clearly above its band (15% margin); without a rate the person is
  asked to confirm.
- **Code:** `shared/currency.ts`, `src/lib/money.tsx`, `src/components/CurrencyPicker.tsx`. **Tests:** `tests/unit/currency.test.ts`,
  `tests/integration/currency.test.ts`.

## 4e. Fixes after the production readiness audit

An outside audit of `13bfb59` was checked against the code. These were real and are fixed, each with a test unless noted
(`tests/integration/reliability.test.ts`, `popups.test.ts`, `currency.test.ts`):

- Deleting is final (it only hid the row before).
- A document's record is written before its file, and removed if the file cannot be stored, so no file is ever left without an owner.
- Plan limits are counted and used in one SQL statement: `insertWithin` in `worker/lib/store.ts`. Use it for any new limited item.
- Leaving a profile or letter with unsaved changes asks first: `useUnsaved` in `src/components/Unsaved.tsx`. This needs the data router
  in `src/main.tsx`. Typing during a save is kept. Checked in Chrome, no unit test.
- Exchange rates go by the day they are for (`as_of`), not the day they were downloaded.
- A signed-in person's currency never comes from what was chosen on that computer while signed out.
- Daily and weekly match pop-ups keep their pace when a deadline pops up earlier.
- No new-match alert for a dismissed listing; dismissing also clears one that is waiting.
- "Check a notice" follows the same plan rules as the feed (kinds outside the plan are not matched).
- `GET /api/health` answers 503 when the database is down or the 15-minute schedule has not run for 50 minutes, and gives the number
  of steps that failed in the last run. Point an uptime monitor at it.

Left as they are, on purpose: ranking reads up to 5,000 open listings (about 1,300 now), 25 devices per run, documents in KV.
Revisit them before a large campaign.

## 4f. Fixes after the second audit

A second outside audit (of `fdc4c4a`) was checked the same way. Fixed, with tests in `tests/integration/lifecycle.test.ts`,
`ingestion.test.ts` and `tests/unit/ocds.test.ts` unless noted. 19 of these tests fail on the code before this release.

**Plans.** Paid periods never overlap (`activateSubscription` in `worker/domain/payments/service.ts`):

- the same plan again adds a month; the date shown is the end of everything paid for;
- a bigger plan starts at once and what is left of the smaller one moves behind it;
- a smaller plan is refused at checkout while a bigger one runs; if its payment is confirmed late, it starts after the bigger one;
- after a refund, later periods move forward so there is no gap. Plans are compared by `plans.sort`: keep it in order.

**Listings.** Tender feeds go by the newest release of each tender, so a withdrawal or an award takes the listing down, and those
who saved or track it are told. A changed contract value is an amendment and can alert other companies. A source that truthfully
returns an empty list now counts as an answer (three in a row, as before). A list cut off at 500 no longer makes the rest look gone.

**Reminders and email.** No deadline reminder for a tracked listing that was cancelled or closed. No email for a match that was
dismissed, or a listing taken down, while the email waited. Listings taken down also leave the home page.

**Files and tracker.** Every file to delete is first written to `file_deletions` (migration 0012) in the same transaction, and
deleted again by the schedule an hour later (`worker/lib/files.ts`). Use `markFiles` and `removeFiles` for any new deletion. A deleted
CV or file is taken off a tracked application instead of blocking the save. A listing is tracked once. A CV and its first version
are written together (`insertWithin` takes extra statements in `also`).

**Exports.** The browser cannot say whether printing was cancelled, so printing the same unchanged CV within 24 hours is free
(`cvs.exported_at`).

**Screens** (checked in Chrome with blocked requests, no unit test). A sign-out that does not reach the server says so and stays
signed in. Pages that cannot load show the error and "Try again": use `LoadError` with `useLoad`.

**Administrators.** Paying members are counted once and only while paying. Merging listings keeps matches and alerts.
`alerts.min_score_default` is now used for new accounts.

**Health.** `GET /api/health` also lists `problems` (failing steps or sources, old exchange rates, waiting emails, payments to
review). It answers 503 only when the database is down, the schedule stopped or no source was read for a day. A monitor can also
look for `"problems":[]`.

Checked and not changed: the World Bank limit is 800 notices and 414 are open; if it is passed, nothing is closed by mistake.

## 4g. Fixes after the independent Codex audit (25 December)

Codex tested and audited a copy of the code (`gpt-6.3-astra`, medium). Round one gave 16 audit findings and 8 from testing; round
two checked the fixes and found 11 gaps, 10 of them now closed. Tests: `tests/integration/second-opinion.test.ts` (fail on the old
code), `independent.test.ts` (written by Codex), `tests/unit/zoned.test.ts`, `letter.test.ts`, `ai-service/tests`.

**One source leads each listing** (`applyUpdate` in `worker/domain/ingestion/pipeline.ts`). The source in `opportunities.source_id`
decides its text, dates, rules and addresses. A better-verified one takes over; an equal one only when the leader stops listing it or
is switched off (`handOver`). Others only confirm that it exists. What a source said and its effect are written in one batch.
The same title in another town is another listing (`samePlace`).

**Followers.** `deadlineChanged` and `statusNotice` are the only way a date or status change reaches people, from a source or an
administrator: announced, moved, removed, cancelled. Days are written in the listing's own time zone. Each kind of notice follows the
person's choice (`WANTS`) when it is made and again when the email leaves. "Off" as a frequency is about new matches only.

**Administrators.** Rules count as checked only after ticking "I compared these requirements with the official notice". If the notice
changes later, `meta.review_needed` withdraws that until it is ticked again. The deadline field works in the listing's time zone
(`shared/zoned.ts`). Merging two listings joins the tracker entries of people who followed both.

**Tenders.** A release with only an award closes the tender, and an older release cannot undo a newer one (`meta.source_version`).

**Accounts.** Migration 0013 has triggers that refuse any new row for a deleted account: **a new table with `user_id` needs one too**.
It also allows one tracker entry per person and listing. The data export adds CV versions, matches and usage.

**AI.** Money and allowance are settled in the month they were taken from. Links, street addresses and the person's name inside CV text are removed
where recognised; the Privacy page says that this is not complete.

**Screens.** The CV editor saves before a link is followed and asks only if that fails. Currency resets when the account changes.

**Health.** 503 also when the schedule never ran or no source was ever read, and with the database down whether signed in or not.

**Open from this audit:** an award read for a tender we never held is not remembered, so an older release of it arriving later could show it as
open until its closing date.
The second half of round two ran after the free trial was added: see 4i.

## 4h. The free trial replaces the $0 plan

The owner's decisions on 25 December 2026: no plan that costs nothing; seven days with **everything**; then **read-only** without a plan;
the days count **only once people can pay**; later, the card should be charged automatically when the trial ends (not built, see
KNOWN_LIMITATIONS: Pesapal must first confirm that a first charge can be delayed).

- `worker/lib/trial.ts`: `ON_TRIAL` and `MEMBER` are the SQL rules. **Anything that sends matches, alerts or reminders must use `MEMBER`.**
- `worker/domain/payments/trials.ts`: step `trials` of the schedule. It sets `trial.from` when payments open, deletes it when they close, and
  tells people when the days start, two days before the end, and at the end.
- `userPlan` in `worker/lib/store.ts` returns `trial`, `none` (read-only) or the paid plan. Paying during the trial keeps everything until it ends.
- `planMiddleware` refuses new work with 402 when read-only. Downloads, deletions, settings and payment stay open.
- Tests: `tests/integration/trial.test.ts`. `endTrial(env, client, plan?)` in `helpers.ts` puts a test person after the trial.

## 4i. The last audit round of 25 December

Twelve findings (4 high, 8 medium), all confirmed in the code and fixed:

- **Shared computers:** the chat and the notice being checked are kept in the tab apart for each person (`src/lib/drafts.ts`) and removed at
  sign-out. Use that file for any new draft. Pages and the chat start afresh when the account changes.
- **Plans:** only profiles of kinds in the plan take a place. "Everything" is the biggest plan, also when it is not for sale. Payments count as
  open only with a plan to buy.
- **Scholarships:** a nationality rule is judged by nationality. Living in the country gives "confirm that residents may apply".
- **Notices:** emails and pop-ups are checked again when they leave (trial or plan, kind switched off, listing closed). Trial notices carry no
  date, because the app shows it in the reader's time zone. A frequency from a bigger plan no longer blocks saving other settings.
- **Listings:** hiding one refills the page; a page past the end shows the last one. A feed read with gaps no longer marks unread listings as
  checked, and Admin shows how many records could not be read.
- **Check a notice:** a result goes away when its text changes.

Codex traced code only and said it did not read every file: exports, small screens, all connectors and all texts are only partly covered.

## 5. How it was checked

| Check                                                                                                                | Result                                                                                           |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Vitest, typecheck (both configs), ESLint, Prettier                                                                   | 605 passed; clean                                                                                |
| Smoke run on the preview URL of the live version                                                                     | All passed; its accounts were deleted                                                            |
| Chrome on the live site, computer width                                                                              | All public and signed-in pages, filters, profiles, tracker, CVs, letters with real AI, assistant |
| Chrome on the live site, phone width (398 px), 29 pages                                                              | No sideways scrolling, no script errors                                                          |
| Printed PDF and Word files (fictional person)                                                                        | Correct margins, page numbers, only black and grey                                               |
| Accessibility checker on the preview, every public and member page, dialogs, menus and the CV print page, two widths | One small overlay change came after it; nothing else open                                        |
| Device pop-up sent by the 15-minute schedule with the site closed                                                    | Received and decrypted by Chrome                                                                 |

Not checked: the admin console in the browser (no admin password was available; its API is covered by tests), and real
payments or email (not switched on). After pressing **Download PDF**, Chrome's print window blocks browser automation.

## 6. Open items

For the owner: rotate the DeepSeek key before launch · email provider · payment merchant account ·
Google sign-in keys · add more scholarships in the admin console (6 checked ones are live).

For the next engineer:

1. More sources, **worldwide** (the owner's decision on 24 December 2026: no region first). Check each portal's access rules and terms before adding it.
2. Languages: the site is in English only. Translation needs all wording moved out of the pages first, and people who check it.
3. The Python AI service in `ai-service/` is tested but not hosted, and nothing depends on it.
4. `.github` has no CI workflow; `npx vitest run` is the check to automate.

**To release:** `npx vite build` → `npx wrangler versions upload` → check the preview URL (and `node scripts/a11y.mjs <preview URL>`) → `npx wrangler versions deploy <id>@100% --yes`
→ push to `main`. Apply migrations before the deploy and keep them additive.

---

# November history

## 7. What the owner asked for (in their words), and the rules that came out of it

1. "make this site look very professional and not AI generated looking … especialy
   https://imprintsites.omodingisaac123.workers.dev/ because they are both Saas products"
2. "everything remains organized the same way but the aesthetic premium like i guided"
   → **Rule: change only the look.** Keep every page's sections, order, copy, links and nav items.
3. "this is just DARK BACKGROUND" / "SURELY WE CAN DO BETTER … THIS IS JUST WHITE"
   → Imagery like Imprint: a darkened photo slideshow hero and photo-backed profile cards (owner approved six
   Unsplash photos).
4. "look at how clumsy its edges look" → no rotated elements (they alias in Chrome); stacked, straight, opaque.
5. "make sure it can work for atleast 5 different professionals, 5 different companies and 5 different people looking
   for scholarships. the first payment thing will be 10 dollars, then 15 and 25 with the most popular being 15 you
   segment them. only jobs, then jobs and scholarships then the third one is for those looking also for contracts …
   add what you think i missed"
6. "after checking how each CV works i want to see samples"
7. "allow everything": production migration and deploy approved.

## 7b. Later requests in this session (in the owner's words)

8. "put the pricing on the landing page": the home page shows the plan cards before the FAQ. `PlanCards` in
   `src/components/PlanCards.tsx` is shared with the Pricing page, so the two never disagree.
9. "go through the mobile view well - the hero section epsecially". On phones:
   - the photo overlay darkens evenly so the photo shows;
   - the CV picture is centred and cropped with a fade, under the match card;
   - spacing is tighter and the source strip sits on two lines;
   - the templates become a swipeable row.
10. "clients have to enter details not upload stuff … when they create a profile they have to enter details but most
    importantly the system has to give suggestions so that they can click on them". Guided entry:

    - **Rules and vocabularies:** `shared/suggestions.ts` has the lists (job titles, skills, industries, fields of
      study, research interests, company services and products, certifications, licences, buyers, languages, every
      country). Its rules read the form so far:
      - Civil Engineer → AutoCAD, Road design;
      - Economics → Public finance;
      - a solar company's description → Solar installation.
    - **Family detection:** role families come from job titles first, so a skill word ("Road design") can't switch
      them. Description keywords describe what a company does, not its customers.
    - **Inputs:** `TagInput` and `SuggestInput` in `src/components/ui.tsx` offer an ARIA combobox type-ahead and
      "Suggested" chips. Enter keeps the typed text unless an option was chosen with the arrow keys.
    - **Forms:** `FieldDef` takes `vocab` and `suggest(ctx)`. All three forms are wired in `profileConfigs.ts`, and the
      Uganda-only lists were replaced.
    - **Onboarding:** leads into filling in the profile. CV import remains on the CVs page only.
    - **Tests:** `tests/unit/suggestions.test.ts`.

11. "i hope the option of users selecting regions or countries where they want their opportunities from is there …
    worldwide … this should be advertised as a worldwide thing" / "this should be stated clearly in the landing page".

    - **Sources:** migration 0005 makes the World Bank source worldwide (one request, no country filter), widens
      Grants.gov to international keywords and removes Remotive's location filter. `shared/countries.ts` knows World
      Bank naming ("Kyrgyz Republic", "Congo, Democratic Republic of") and regional labels.
    - **Profiles:** each opens with "Where should we look?" (`preferred_countries` / `preferred_geographies`). It
      offers Worldwide, regions (`REGION_CHOICES`) or countries, with suggestions from `suggestWhere()`.
    - **Matching:** `placeCovers(preference, country)` in career, academic and business matching.
    - **Feed:** the "Where" filter calls `/api/opportunities?region=` (Worldwide, `remote`, a region or a country),
      filtered in SQL with `json_each`.
    - **Landing page:**
      - a Worldwide badge in the hero, and "around the world" in the intro;
      - a band of clickable regions linking to the filtered feed;
      - a new FAQ and a worldwide meta description.

12. "DARK BACKGROUND A BIT TOO STRONG. MAKE IT NATURAL AND ALSO ADD GOOGLE AUTH EVEN IF NOT ACTIVE":
    - **Auth panel:** the sign-in/up side panel is a photo with a soft bottom fade.
    - **Google sign-in:** lives in `worker/routes/oauth.ts`. It is OpenID Connect with PKCE; state and verifier are
      kept in an HttpOnly cookie scoped to `/api/auth/google`.
      - Google must verify the email. Existing users sign in first and choose **Connect Google** in Settings to link the accounts.
      - Google-created accounts get an unusable `oauth$…` password hash. They can set a first password in Settings
        and delete by typing DELETE.
      - Links are stored in `user_identities` (migration 0006).
    - **Switch:** it is off until `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set. `/api/auth/providers` tells
      the UI, which shows "Coming soon" until then. Activation steps are in `RELEASE_REPORT.md` §12.
    - **Tests:** `tests/integration/oauth.test.ts`.
13. "MAKE SURE THESE ARE WELL EXPLAINED - THESE ARE RANDOM USERS" (the How it works links):

    - **How it works page:** rewritten as a plain guide. Each part says who it is for, how to start, what we check,
      how fit is decided, gives an example and names the plan.
    - **Labels:** shown labels are plain everywhere ("You qualify", "You may qualify", "Need more details", "Official
      source", "Job board", "Checked by our team"; "how well it fits" instead of "relevance").
    - **Rule for future copy:** write for someone new to the product; no internal terms.

14. "i anticipated my backend to be python because i will be integrating AI": the owner chose a separate Python
    AI service, keeping the Cloudflare app as is.
    - **Service:** `ai-service/` (FastAPI + Claude, `claude-opus-5-5` by default). Endpoints: CV parsing, wording
      suggestions, cover letters, requirement extraction. Structured outputs; bearer-token auth; 17 pytest tests
      with a fake model (no key, no cost). See `ai-service/README.md`.
    - **Never inventing facts** is enforced in code: parsed fields must be found in the CV text; wording and letters
      that add numbers or names not in the CV are rejected.
    - **Worker:** `AI_PROVIDER=python` with `AI_SERVICE_URL` (https in production) and `AI_SERVICE_TOKEN`. Answers
      are re-validated with `cvDataSchema`; any failure falls back to the built-in tools. Cover letters use it when on.
    - **Status:** built and tested, not hosted. Hosting needs the owner's choice (it costs money), an Anthropic key,
      and a privacy-notice update.
15. A Codex audit (`docs/CLAUDE_AUDIT_HANDOFF.md`) was reviewed and merged. Its fixes were kept, with these changes:
    - **Regions:** East and Southern Africa keep their common-usage meaning (Zambia, Zimbabwe, Malawi and
      Mozambique are Southern Africa, matching `regionOf`), Cyprus stays in Europe, and sub-Saharan Africa
      includes Sudan (World Bank usage). The audit's ECOWAS, Horn of Africa, "Congolese", Middle East/MENA and
      Asia fixes are kept.
    - **CV saves:** the audit made saves without a revision fail when two arrive together (the existing
      concurrent-snapshot test caught it on real local D1). The revision check now applies only when the client
      sends one; the editor always does.
    - **Settings:** the Google connect link and error use the design system's button and alert.
16. Found while re-testing: PDF import failed on browsers older than Chrome 119 / Safari 17.4
    (`Promise.withResolvers`). PDF reading now uses pdf.js's legacy build, which includes the polyfills.

17. "create an AI chatbot guiding users through the system ... Ask Opportunity Radar", with a DeepSeek key and
    sample questions, "even in the landing page":

    - **Widget:** floating dark pill bottom-right on every page including the home page (hidden in the CV editor,
      print view and admin; raised above fixed save bars). Opens a chat styled like the owner's reference: dark
      header, greeting with an AI disclaimer, six suggested questions, streamed answers with page links. Full screen
      on phones.
    - **Server:** `POST /api/assistant/chat` streams DeepSeek (`deepseek-flash`) as plain text. Details, privacy and
      limits in `AI_AND_MATCHING.md`. Privacy notice updated.
    - **Key:** read from the `DEEPSEEK_API_KEY` Worker secret, never stored in the repository. The owner sets it
      with `npx wrangler secret put DEEPSEEK_API_KEY`; the button appears without a redeploy.
    - **Tests:** `tests/integration/assistant.test.ts` (9, with a stand-in for DeepSeek).

18. "FOR EACH SECTION ONE OPENS THE MOTION AI suggested questions change to guide them there": the assistant's
    one-tap questions now depend on the page (pricing, CV builder, each profile type, tracker, settings and so on).
    The product guide gained facts on alerts, saved vs tracked, documents, locked profiles and business details.

## 8. Plans are segments

| Code    | Name                | Price | `profile_types`                 |
| ------- | ------------------- | ----- | ------------------------------- |
| `basic` | Jobs                | $10   | career                          |
| `pro`   | Jobs & Scholarships | $15   | career, academic (Most popular) |
| `elite` | Complete            | $25   | career, academic, business      |

- **Entitlement:** `profile_types` (in `shared/entitlements.ts`) replaces `business_matching`. It is enforced
  server-side in four places:
  - profile creation (`requireProfileType` in `worker/lib/store.ts`, a 402 naming the plan that unlocks it);
  - feeds and match details (`gated: 'plan_segment'` plus `upgrade_plan`);
  - the dashboard top matches;
  - alerts.
- **Browsing:** every listing stays free to browse.
- **Money handling:**
  - Prices are stored in **minor units** with a currency: `plans.price_minor` and `plans.currency`.
  - Payments store minor units in their own currency, so historical UGX payments stay correct.
  - `shared/money.ts` converts at the provider boundary, because Pesapal speaks major units. `formatMoney()` formats
    for display.
  - `plans.price_ugx` is now unused and can be dropped in a later migration.
- **UI updated:**
  - Pricing: segment checklist and comparison rows.
  - Billing, mock checkout, and admin plans/payments.
  - Profiles page: locked types link to the plans page.
  - Dashboard tiles, onboarding hints and the feed notice.

## 9. Matching changes (November)

- **Countries:** `shared/countries.ts` covers all UN member states with demonyms and aliases. It also knows the groups
  notices use: Africa, Sub-Saharan Africa, East Africa/EAC, West Africa/ECOWAS, Southern Africa/SADC, Commonwealth,
  EU, MENA, Asia, Latin America and the Caribbean.
  - `countryEligibility()` returns `yes`, `no` or `unknown`.
  - Unknown countries, and groups that can't be resolved reliably ("developing countries", "low and middle income"),
    ask the user to confirm instead of disqualifying them.
  - The old helper wrongly treated "Commonwealth" and "developing countries" as Africa only.
- **No home assumption:** the career matcher no longer assumes the user lives in Uganda when no country is set. The
  "nearby" bonus now means the same UN sub-region.
- **Ranking:** eligible and potential matches rank together by relevance, with potential taking a −5 penalty. Not
  eligible always comes last.
- **Fields:**
  - Generic words (science, studies, public, global, supply, services…) are ignored in similarity.
  - Academic fields use a balanced (Dice) overlap.
- **Off-topic cap:** relevance is capped at 35 when the core fit is missing. The core fit is the field of study for
  scholarships, the firm's services for tenders, and the procurement category for tenders.
- **Academic CVs:** `from: 'academic_profile'` builds an academic CV from the academic profile, with education,
  publications and awards first and the Scholar template (`cvFromAcademicProfile` in `shared/cv.ts`). The new-CV
  dialog offers it.

## 10. Fifteen-person check

- **Data:**
  - `tests/fixtures/personas.ts` holds 5 professionals, 5 scholarship seekers and 5 companies, all fictional with
    example.com emails.
  - It also holds 18 fictional opportunities, including deliberate traps: country-restricted jobs, a Commonwealth job,
    a Kenya-only scholarship, a "developing countries" PhD, a turnover-gated tender and an unrelated Head Chef job.
- **Test:** `tests/integration/personas.test.ts` signs each person up on their plan through the API and checks:
  - plan locks;
  - the top match;
  - stated eligibility outcomes, including relevance ≠ eligibility (BrightPrint: printing tender 100 relevance, not
    eligible on turnover);
  - that CVs contain only the person's own facts.
- **Report:** `PERSONA_REPORT=<file> npx vitest run tests/integration/personas.test.ts` writes each person's full
  ranking for review.
- **Samples:**
  - `scripts/seed-sample-personas.mjs` seeds the 15 people into a **local** server. Fixtures are marked as demo data.
  - `scripts/capture-sample-cvs.mjs` renders their CVs through the app's print view as PDF and PNG.
  - Both refuse non-local URLs.

## 11. Design system (Imprint Sites language)

- **Type:** Outfit headings and Inter body text.
- **Colour:**
  - zinc neutrals (`ink-*`) and near-black surfaces (`night*`);
  - hairlines in `line`;
  - blue (`brand-600`) only for links, focus and informational states.
- **Components:** `.btn` has a 10px radius and near-black primary; `.card` is rounded-2xl with a `line` border.
- **Headings inherit colour.** Don't add `text-ink` to base headings, because it breaks dark panels.
- **Imagery:**
  - The hero is `HeroSlideshow` in `src/components/marketing.tsx`: cross-fade, caption pill, dots and pause.
    Auto-play is off for prefers-reduced-motion.
  - Photos are in `public/photos/`, Unsplash License, owner-approved:
    - photo-1499750310107 · 1541339907198 · 1517245386807 (hero);
    - 1522202176988 · 1523240795612 · 1600880292203 (cards).
  - Product shots are `public/product/card-*.jpg`, from `scripts/capture-product-shots.mjs` (local only).

## 12. November test results

| Check                                                                   | Result                                         |
| ----------------------------------------------------------------------- | ---------------------------------------------- |
| `npx vitest run`                                                        | 252 passed (13 files, incl. 76 persona checks) |
| `ai-service`: `python -m pytest`                                        | 17 passed                                      |
| `npx playwright test` against `wrangler dev` (Chrome 107)               | 15 passed, 3 skipped (intentional)             |
| Route sweep: 47 routes × desktop + phone, visitor/user/admin            | 0 errors, 0 failed requests, 0 overflow        |
| Typecheck, ESLint, Prettier                                             | Clean                                          |
| Preview: health, plans, 11-step signed-in smoke (deleted), public suite | All passed                                     |
| Production after promotion: public Playwright suite                     | 5 passed, 1 skipped                            |

Chrome checks:

- **Slideshow:** dots, captions and pause.
- **Pricing page:** USD prices and segment checklist.
- **As a $10 "Jobs" user:**
  - the scholarship feed shows the upgrade notice naming Jobs & Scholarships;
  - the profile cards for other segments are locked.
- **Earlier pass:** save/dismiss, tracker, tailoring, cover letters, templates, history, settings, payment-simulator
  failure path and admin source run.

## 13. Running locally (Windows notes; the owner asks not to use local servers)

```bash
npm ci && npx vite build
npx wrangler d1 migrations apply opportunity-radar-db --local
npx wrangler dev --port 8787 --ip 127.0.0.1 --test-scheduled
npx vitest run && npx playwright test
```

- **Restart after rebuilds:** restart `wrangler dev` after every `vite build`, or routes 404.
- **Chained commands:** a failing lint step in an `&&` chain skips the build. Check the build actually ran before
  testing in a browser.
- **Python-written files:** when writing TS from Python, `\n` inside JS strings becomes a real newline. Use the editor
  tools or raw strings.
- **Playwright:** set `PLAYWRIGHT_BROWSERS_PATH` if the default cache can't be created.
- **Git Bash:** use `MSYS_NO_PATHCONV=1` for bare `/` arguments.
- **Production requests from Windows:** use `curl --ssl-no-revoke` and `node --dns-result-order=ipv6first`.
- **Local admin seed:** `admin@example.test` / `Password1234`. Production admin is set by D1 user ID.

## 14. Deploying (November notes)

1. `npx vite build`, then `npx wrangler versions upload --message "…"`.
2. If there are migrations, keep them **additive** and run
   `npx wrangler d1 migrations apply opportunity-radar-db --remote`. The owner approved this in this session; ask
   again for future releases.
3. Smoke-test the preview URL:
   - health;
   - the public Playwright suite with `E2E_BASE_URL`;
   - a signed-in smoke that deletes its own account.
4. Run `npx wrangler versions deploy <id>@100% --yes`, then re-run the public suite on production.
5. Update `docs/RELEASE_REPORT.md` §12.

## 15. Constraints still in force

- **Product scope:**
  - International product; no "Uganda / East Africa" positioning in marketing copy.
  - resume.io-like layout only, no copied branding.
- **Cloudflare:**
  - Don't change custom domains, routes or DNS.
  - Don't touch `fip-prod`, `jerseyville-db` or KV `link-publishers-orders`.
  - No paid services without asking.
- **Secrets:** never commit secrets. Don't work around the refused `wrangler secret put ADMIN_EMAILS`.
- **Status claims:** Pesapal payments are **not activated**, email is **not configured**, and the Python AI service is not hosted.
  Don't claim otherwise.
- **Code quality:** "no spaghetti code". Keep it small, typed and tested.
