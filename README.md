# Card Benefits

A static page and open dataset of US credit card benefits (fees, earn rates, statement credits, perks), read from each issuer's own public page. No accounts, no tracking, no backend.

## How the data stays current

`.github/workflows/update.yml` runs `node tools/pipeline.js --discover --reads 4` every Monday (and whenever it's started by hand from the Actions tab):

1. **Card lists** (`--discover`): `tools/discover.js` reads each issuer's "all cards" page; `tools/build-catalog.js` updates `data/catalog.json`. A card that disappears is kept as `not listed`. If an issuer's list comes back with far fewer cards than last time, the old list is kept and the failure goes in `data/listings.json`.
2. **Card pages**: `tools/fetch-all.js` fetches every listed card's page, with a plain request and, when that falls short, headless Chrome. Each result is `ok`, `blocked`, `gone`, `degraded` or `error` (`tools/lib.js`, `classify`). For a page that loads, the sentences about benefits go in `snapshots/<id>.txt` and their fingerprint (`textHash`) and the date they last changed go in `data/health.json`. A failed fetch never overwrites the last good snapshot. Results go in `data/health.json`, which the page shows on every card.
3. **Benefit changes**: the same read also records the numbers in each page's benefit text: the annual fee, earn rates (3x, 2%) and credit amounts (`tools/lib.js`, `benefitFacts`), in `data/health.json`. Some sites serve two or more versions of a page at random (Chase does), so each card keeps the versions of its numbers it has seen (`factVariants`), and each run reads every page 4 times. The first run only learns the versions, so nothing is reported before the second week. After that, a change counts when new numbers show up on at least two reads and none of the run's reads shows a version seen before (a page with several versions still shows its old numbers on some reads; the new ones are kept as one more version). It goes in `data/changes.json` in words ("annual fee $95 → $150; the 4x rate now appears on the page"), and `tools/archive-save.js` asks the Internet Archive to save a copy of the page that day. Rewording doesn't count, and neither do welcome offers or APRs. Changes with no numbers (a new lounge perk) aren't caught here; the archive history below catches them later. Tested on the archived copies since 2018, the numbers alone catch about half the changes found by reading. Reading six pages that switch between versions, 4 times a run for 4 runs, gave no false alarms, and a simulated new credit was caught. The History page shows a spotted change on the card's timeline until it is read. Known gaps: a fee dropping to $0 isn't caught (only dollar fees are recorded); a page shared by several cards logs the change once per card; a change on a card with no benefits history yet is logged but not shown on the History page. A page read a different way than before (plain request or Chrome) starts learning again instead of counting the difference, so a page that keeps switching never reports a change (2 of about 290 pages switched in a test of three reads).
4. **Alerts**: the job keeps one open GitHub issue labelled `page-health` with the latest report, and comments on it (which notifies watchers) when pages start failing or a benefit change is spotted. Wording-only changes are counted in the report without a comment. The run fails if more than 20% of pages fail, which usually means the sites are blocking the job rather than the pages changing.
5. **History**: `tools/history.js` asks the Internet Archive for its copies of each card page, about one a quarter back to 2018, and records the annual fee each copy states. `data/history.json` lists, per card, the runs of copies with the same fee, with links to the archived pages; `data/history-captures.json` keeps what each copy gave so later runs fetch only new quarters. The first full run takes about a day (archive.org asks for a slow pace), so it's best run by hand: `node tools/history.js`, which can be stopped and re-run. Pages built by scripts (such as American Express's before 2026) often hold no terms in their archived copies; those copies are counted as `unreadable`.
6. **Benefits history**: `tools/benefit-history.js` turns the archived copies into periods of each card's fee, earn rates, credits and perks, in `data/benefits-history.json`, shown on the History page. The reading is done by Claude with the rules in [docs/benefit-history.md](docs/benefit-history.md), not on a schedule. To bring it up to date, read only what's new since the last reading: `node tools/history.js`, then `node tools/benefit-history.js --inputs <folder> --new`, read those, and merge with `--from <folder>`. Merging marks the spotted changes it covers as read.
7. **Details** (only if the `ANTHROPIC_API_KEY` secret is set): `tools/extract.js` asks Claude to read the cards whose page changed, or that have no details yet, from their snapshot. The results go in a pull request, marked `reviewed: false`, for a person to check. Without a key, the same reading can be done in a Claude Code session with the same rules: save one JSON object per card in a folder (`<id>.json`, the shape of `SCHEMA` in `tools/extract.js`) and run `node tools/extract.js --from <folder>`, which checks each file and merges it the same way. When the benefit text gives no annual fee but the page states exactly one (the `fees` that `tools/fetch-all.js` records in `data/health.json`), that fee is used.

## Suggestions and corrections

Anyone can open an issue with one of two forms (the site's footer links to them):

- **Add a card**: card name, issuer and official page. `.github/workflows/intake.yml` runs `tools/intake.js check` on it within minutes: it fetches only public https pages, and replies with whether the page loads, has the card's name, and the fee and earn rates it found (no page text). It labels the issue `checked`, `needs a look` (blocked or unreadable page), `needs info` or `already listed`. A maintainer confirms it's an official page for a card open to new applicants, then adds the label `add card` (only people with write access can label). That runs `tools/intake.js add`, which adds the card to `tools/singles.json` and rebuilds the catalog in a pull request that closes the issue. After merging, the next weekly run reads its page; its details are read like any other card's (step 7 above).
- **Fix a card's details**: which card, what's wrong (a detail, its history, a moved page, a closed card), what it should say and a link to the issuer's page that shows it. A maintainer checks the link, then fixes it as in "Reviewing" below, and closes the issue.

The issue text is never run or put into a command: the workflow reads it from GitHub's event file as data. The labels `new card`, `correction` and `add card` are created by the weekly job; until it first runs, create them in the repository's Labels page.

## Reviewing

- A changed page: open the card's page and compare it with the card in `data/cards.json`, fix the card, then `node tools/mark-reviewed.js <id>`.
- A failing page: open the link in the issue. If the card moved, update its URL (for partner-site cards, `tools/singles.json`; otherwise the issuer's entry in `tools/discover.js`). If it closed, add it to `CLOSED` in `tools/build-catalog.js`.

## Running it yourself

Needs Node 20+ and Google Chrome (or set `CHROME_PATH`).

```
npm ci
node tools/pipeline.js --discover --no-extract
```

`sources/` (raw pages) and `snapshots/` (benefit text) stay on the machine that ran the job and are never committed.

## Website

Live at https://wallet.usefulailab.org: a Cloudflare Worker that serves files only (`wrangler.jsonc`), connected to this repo, so every push to `main` publishes within a couple of minutes, including the daily data commits. `sh build.sh` copies the four pages, `style.css`, `common.js`, `llms.txt`, `robots.txt`, `_headers` and the `data/*.json` files the pages use into `dist/`; nothing else is published. Caching and costs: [docs/caching.md](docs/caching.md). `_headers` allows no outside scripts, styles, images or trackers.

## Where the job runs

GitHub's servers use data-center addresses, which some banks block. If the report shows many `blocked` pages, the same command can run on a home computer on a schedule (for example with `launchd` or `cron`), and commit and push the results.

## Data and copyright

This is a practical summary, not legal advice.

| What | Published? | Why |
| --- | --- | --- |
| Fees, earn rates, credit amounts, reset periods, dates | Yes (`data/cards.json`) | Facts. |
| Perk and credit descriptions | Yes | Short, in our own words. |
| Card names and links to each issuer's page | Yes | Names used to identify the card; each card links to its source. |
| Past annual fees and their dates, links to the Internet Archive's copies (`data/history.json`) | Yes | Facts, and links to where the pages are archived. |
| Past benefits by period: fees, rates, credit amounts, short perk descriptions (`data/benefits-history.json`) | Yes | Facts, in our own words, with links to the archived pages. |
| Issuers' page text, current or archived (`sources/`, `snapshots/`) | **No** | The wording belongs to the issuers. Only a fingerprint of the text, the numbers in it (fees, earn rates, credit amounts) and the date it changed are published, so changes are still tracked. |

Card names and brands are the trademarks of their owners. This project isn't affiliated with any card issuer and has no affiliate links.

## License

Code: MIT (see `LICENSE`). Data in `data/`: same terms; please link back to the source page of any card you republish.
