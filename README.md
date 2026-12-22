# Card Benefits

A static page and open dataset of US credit card benefits (fees, earn rates, statement credits, perks), read from each issuer's own public page. No accounts, no tracking, no backend.

## How the data stays current

`.github/workflows/update.yml` runs `node tools/pipeline.js` every day:

1. **Card lists** (Mondays, `--discover`): `tools/discover.js` reads each issuer's "all cards" page; `tools/build-catalog.js` updates `data/catalog.json`. A card that disappears is kept as `not listed`. If an issuer's list comes back with far fewer cards than last time, the old list is kept and the failure goes in `data/listings.json`.
2. **Card pages** (daily): `tools/fetch-all.js` fetches every listed card's page, with a plain request and, when that falls short, headless Chrome. Each result is `ok`, `blocked`, `gone`, `degraded` or `error` (`tools/lib.js`, `classify`). For a page that loads, the sentences about benefits go in `snapshots/<id>.txt` and their fingerprint (`textHash`) and the date they last changed go in `data/health.json`. A failed fetch never overwrites the last good snapshot. Results go in `data/health.json`, which the page shows on every card.
3. **Alerts**: the job keeps one open GitHub issue labelled `page-health` with the latest report, and comments on it (which notifies watchers) when pages start failing or their benefits change. The run fails if more than 20% of pages fail, which usually means the sites are blocking the job rather than the pages changing.
4. **History** (Mondays): `tools/history.js` asks the Internet Archive for its copies of each card page, about one a quarter back to 2018, and records the annual fee each copy states. `data/history.json` lists, per card, the runs of copies with the same fee, with links to the archived pages; `data/history-captures.json` keeps what each copy gave so later runs fetch only new quarters. The first full run takes about a day (archive.org asks for a slow pace), so it's best run by hand: `node tools/history.js`, which can be stopped and re-run. Pages built by scripts (such as American Express's before 2026) often hold no terms in their archived copies; those copies are counted as `unreadable`.
5. **Benefits history**: `tools/benefit-history.js` turns the archived copies into periods of each card's fee, earn rates, credits and perks, in `data/benefits-history.json`, shown on the History page. The reading is done by Claude with the rules in [docs/benefit-history.md](docs/benefit-history.md), not on a schedule.
6. **Details** (only if the `ANTHROPIC_API_KEY` secret is set): `tools/extract.js` asks Claude to read the cards whose page changed, or that have no details yet, from their snapshot. The results go in a pull request, marked `reviewed: false`, for a person to check. Without a key, the same reading can be done in a Claude Code session with the same rules: save one JSON object per card in a folder (`<id>.json`, the shape of `SCHEMA` in `tools/extract.js`) and run `node tools/extract.js --from <folder>`, which checks each file and merges it the same way. When the benefit text gives no annual fee but the page states exactly one (the `fees` that `tools/fetch-all.js` records in `data/health.json`), that fee is used.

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

GitHub's servers use data-center addresses, which some banks block. If the daily report shows many `blocked` pages, the same command can run on a home computer on a schedule (for example with `launchd` or `cron`), and commit and push the results.

## Data and copyright

This is a practical summary, not legal advice.

| What | Published? | Why |
| --- | --- | --- |
| Fees, earn rates, credit amounts, reset periods, dates | Yes (`data/cards.json`) | Facts. |
| Perk and credit descriptions | Yes | Short, in our own words. |
| Card names and links to each issuer's page | Yes | Names used to identify the card; each card links to its source. |
| Past annual fees and their dates, links to the Internet Archive's copies (`data/history.json`) | Yes | Facts, and links to where the pages are archived. |
| Past benefits by period: fees, rates, credit amounts, short perk descriptions (`data/benefits-history.json`) | Yes | Facts, in our own words, with links to the archived pages. |
| Issuers' page text, current or archived (`sources/`, `snapshots/`) | **No** | The wording belongs to the issuers. Only a fingerprint of the text and the date it changed are published, so changes are still tracked. |

Card names and brands are the trademarks of their owners. This project isn't affiliated with any card issuer and has no affiliate links.

## License

Code: MIT (see `LICENSE`). Data in `data/`: same terms; please link back to the source page of any card you republish.
