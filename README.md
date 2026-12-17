# Makeline Trainer

An installable iPhone web app (PWA) for learning pizza builds by heart: toppings, build order,
portions for every size, per-slice placement and which drizzles go on before or after the bake.
It also sends quiz questions as notifications through the day.

**No build data lives in this repo or on the website.** The app works from your own
`builds.json`, which you load from the Files app. It stays on your phone (IndexedDB), and so does
your progress. Push messages carry no build data either: your phone picks the question.

## Install on iPhone

1. Open the site in **Safari** → **Share** → **Add to Home Screen** (leave "Open as Web App" on).
2. Open **Makeline** from the Home Screen icon, not from Safari. Safari and the Home Screen app
   keep separate storage.
3. Tap **Load builds** → choose `builds.json` from Files.

## What's in it

- **Home**: cards due, streak, accuracy, range/size filter chips (remembered), a button per mode
  and **Weak spots**.
- **Browse**: search, pizza pages with a size switcher, numbered build steps, "After the bake",
  base, placement, notes, facts and ⚠ flags.
- **Shared toppings** (Browse): pizzas side by side by what they have in common: a different
  sauce or cheese, extra cheese on top, something after the bake, each topping on more than one
  pizza (with per-slice counts for the size you pick, highest first) and toppings that are only
  on one pizza. Matching "Which of these have …?" questions are in Placement & rules.
- **Modes**: Flashcards · Build it (pick what goes on, then the counts) · Counts & placement (how
  many on the whole pizza, how many per slice, drizzle lines, and where they go) · Topping codes
  (both ways, plus the portion marks) · Pizza codes (codes only: what's on each pizza by tapping
  code chips, which pizza a list of codes is, and code ↔ name) ·
  Toppings & rules (odd one out, "which of these have …?", slices per size, drizzles before or
  after the bake, what goes on after the bake, extra cheese, sizes, facts).
- **Codes** tab in Browse: the pizza-code and topping-code charts as a study sheet.
- **"What goes on it?" after every pizza question.** Straight after any question about a pizza
  (a count, placement, a drizzle…), you tap every topping that goes on that pizza. The chips
  show each topping's code, so pizza names, toppings and codes are learned together. Once it's
  right for a pizza it isn't asked again that round; a miss comes back.
- **What's on it, not the order.** Pizza pages and flashcards list toppings the way they go on:
  sauce & cheese, placed (counted), scattered, drizzle, after the bake.
- **Grams and build order are off by default.** The **Also quiz** chips on Home turn them on
  (build order brings back numbered steps, tap-in-order and "what goes on next?").
- **Varied formats** so you can't just recognise the answer: each time a question comes up
  it may be multiple choice, typed on the number keypad, or "right or wrong?". Questions you
  know lean towards typing; new or missed ones lean towards multiple choice.
- **Spaced repetition**: Leitner boxes 1–5, due again after 0 / 1 / 3 / 7 / 14 days. Misses go
  back to box 1 and come round again in the same session. Progress is keyed by stable IDs, so
  it survives re-importing an updated `builds.json`.
- **Deep links**: `#/q/<question key>` opens one question (notifications use this), then offers
  "3 more?".
- **Settings**: re-import, export/import/reset progress, notifications, check for updates.

## Limited-time pizzas (e.g. Christmas)

Give a pizza its own `range` (that's the section name) and the last day it's sold:

```json
{ "id": "XM1", "name": "…", "code": "…", "range": "Christmas", "limitedUntil": "2027-01-03", "sizes": ["S", "M", "L"], … }
```

Limited-time sections come after the usual ranges. They have their own filter chip on Home
and show "Limited time · until 3 Jan 2027" in Browse. After that day they drop out of quizzes
and notifications on their own, and Browse marks them "Ended".

## Code chart (optional)

`builds.json` can carry the makeline code posters. Topping names given here replace the card
names in the code quizzes, and pizzas on the chart that aren't in the file are still drilled by code:

```json
"codeChart": {
  "marks": [{ "mark": "+", "meaning": "More" }, …],
  "toppingGroups": [{ "name": "Sauce", "codes": [["X", "Pizza sauce"], …] }, …],
  "pizzaGroups": [{ "name": "Meat", "pizzas": [{ "code": "AA", "toppings": ["+P", "O"] }, …] }, …]
}
```

## Quiz notifications

iPhone only allows web push for Home Screen apps (iOS 16.4+), and web apps can't schedule
notifications themselves. So a GitHub Actions workflow (`.github/workflows/quiz-notify.yml`) runs
every hour at about :17 and sends a push when the UK hour matches one of your times.

**Pick your times in the app**: Settings → Notifications → *Your times*. They travel to GitHub
inside the `PUSH_SUBSCRIPTION` secret (the **Copy my push subscription** button copies your
subscription *and* your times). If you change times later, the app says so: copy again and paste
over the secret. GMT/BST is handled for you, and there's one notification per hour at most.
Without times in the secret, [`notifier/default-schedule.json`](notifier/default-schedule.json)
is used (quiz at 10:00, 13:00, 16:00, 19:00, and the summary at 21:00).

How it stays private and reliable:

- The push is a [Declarative Web Push](https://github.com/w3c/push-api) message
  (`"web_push": 8030`, a generic `notification` with an absolute `navigate` URL, and
  `"mutable": true` next to it). It holds no build data.
- Whenever the app is open, it saves the next ~30 notification questions (favouring due and
  often-missed ones, mixing types, respecting your filters) in IndexedDB, with a backup copy in
  Cache Storage.
- On a push, the service worker (`docs/sw-push.js`) shows the next question with
  `tag: "quiz"`, and tapping it opens `#/q/<key>`. It **always** shows something; if anything
  fails it falls back to "🍕 Quiz time, tap to practise". The evening summary shows what's due
  and your streak. The app icon badge shows how many cards are due.

Secrets (repo **Settings → Secrets and variables → Actions**):

| Secret | What |
| --- | --- |
| `VAPID_PRIVATE_KEY` | Private half of the key pair. The public half is in `docs/js/config.js`. |
| `PUSH_SUBSCRIPTION` | From the app: Settings → Notifications → **Copy my push subscription** (includes your times). |
| `VAPID_SUBJECT` | Optional, e.g. `mailto:you@example.com`. Defaults to the app's address. |

If the push service says the subscription has gone (404/410), the run **fails** with "Re-enable
notifications in the app and update PUSH_SUBSCRIPTION", so GitHub emails you. To test, open
**Actions → Quiz notifications → Run workflow**.

GitHub turns off scheduled workflows in public repos after 60 days without activity. To stop
that, the workflow re-enables itself through the GitHub API once a day (the 03:17 UTC run). If
it's ever switched off anyway, open Actions → Quiz notifications → **Enable workflow**.

## Pay Tracker (`/pay/`)

A second app on the same site, at `<your Pages address>/pay/`. It tracks the hours you work,
works out what you should be paid, checks your payslips and, at the end of the tax year, whether
you're owed tax back. Install it the same way (Safari → Share → Add to Home Screen from the
`/pay/` page).

- **Hours**: copy the table of shifts from the Domino's hours page and paste it in. Pay Tracker
  reads dates (`15/12/2025`, `Mon 15 Dec`, `2025-12-15`…), times (`17:00-23:30`, `5pm - 11pm`,
  past midnight), breaks and hour totals, shows what it found, then adds them (shifts already
  there are skipped). You can also add a shift by hand. **It can't sign in to the Domino's site
  itself**: there's no public API, and it never asks for or keeps your Domino's password.
- **Payslips**: shifts are grouped into pay periods (weekly, 2-weekly, 4-weekly or monthly). Enter
  the hours, gross, tax and NI from each payslip and it flags any period paid less (or more)
  than your hours × rate.
- **Tax year** (6 April – 5 April): total pay, income tax due, tax taken, and whether you're
  probably owed a refund (for example when you earn under the £12,570 allowance but tax was
  taken). Uses England, Wales and NI rates, one job, a standard tax code. It's an estimate.
- **Several people**: each person has their own hours, rates and payslips (switch at the top).
- Rates have start dates, so a pay rise doesn't change older shifts.

Everything stays in the browser on your device (localStorage); nothing is sent anywhere. Use
Settings → **Save backup file** now and then. Files: `docs/pay/`, sums in `docs/pay/js/pay.js`,
tests in `tests/unit/pay.test.mjs`.

## Updating the app

Change files in `docs/`, then bump the version (`npm run bump 1.0.1`) and push. The installed
app shows **"Update available · tap to refresh"**. The service worker caches the app shell with a
versioned, cache-first cache and deletes old caches. Your builds and progress are untouched.

## Development

Plain HTML, CSS and JavaScript (ES modules). No framework, no build step, no CDNs.

```sh
npm test                 # unit tests (Node's test runner), FAKE fixture only
npm run e2e              # Playwright pass at an iPhone viewport (WebKit if installed, else Chromium)
npm run serve            # http://127.0.0.1:8080/makeline/
npm run icons            # re-render the icons
```

- `docs/`: the app (published by GitHub Pages)
- `notifier/`: the push sender run by GitHub Actions
- `tests/fixtures/sample-builds.json`: **fake** sample data. Never put a real `builds.json` in
  the repo; `.gitignore` blocks it.
