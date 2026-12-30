# Card Benefits

A static page and open dataset of US credit card benefits (fees, earn rates, statement credits, perks), read from each issuer's own public page. No accounts, no tracking, no backend. A [Useful AI Lab](https://usefulailab.org) project: <https://usefulailab.org/projects/card-benefits>.

## How the data stays current

`.github/workflows/update.yml` runs every Monday (and whenever it's started by hand from the Actions tab) and proposes what it found as one pull request, **Weekly data**. Nothing reaches the site until a person merges it. The steps:

1. **Card lists** (`--discover`): `tools/discover.js` reads each issuer's "all cards" page; `tools/build-catalog.js` updates `data/catalog.json`. A card that disappears is kept as `not listed`. If an issuer's list comes back with far fewer cards than last time, the old list is kept and the failure goes in `data/listings.json`.
2. **Card pages**: `tools/fetch-all.js` fetches every listed card's page, with a plain request and, when that falls short, headless Chrome. Each result is `ok`, `blocked`, `gone`, `degraded` or `error` (`tools/lib.js`, `classify`). For a page that loads, the sentences about benefits go in `snapshots/<id>.txt` and their fingerprint (`textHash`) and the date they last changed go in `data/health.json`. A failed fetch never overwrites the last good snapshot. Results go in `data/health.json`, which the page shows on every card.
3. **Benefit changes**: the same read also records the numbers in each page's benefit text: the annual fee, earn rates (3x, 2%) and credit amounts (`tools/lib.js`, `benefitFacts`), in `data/health.json`. Some sites serve two or more versions of a page at random (Chase does), so each card keeps the versions of its numbers it has seen (`factVariants`), and each run reads every page 4 times. The first run only learns the versions, so nothing is reported before the second week. After that, a change counts when new numbers show up on at least two reads and none of the run's reads shows a version seen before (a page with several versions still shows its old numbers on some reads; the new ones are kept as one more version). It goes in `data/changes.json` in words ("annual fee $95 → $150; the 4x rate now appears on the page"), and `tools/archive-save.js` asks the Internet Archive to save a copy of the page that day. Rewording doesn't count, and neither do welcome offers or APRs. Changes with no numbers (a new lounge perk) aren't caught here; the archive history below catches them later. Tested on the archived copies since 2018, the numbers alone catch about half the changes found by reading. Reading six pages that switch between versions, 4 times a run for 4 runs, gave no false alarms, and a simulated new credit was caught. The History page shows a spotted change on the card's timeline until it is read. Known gaps: a fee dropping to $0 isn't caught (only dollar fees are recorded); a page shared by several cards logs the change once per card; a change on a card with no benefits history yet is logged but not shown on the History page. A page read a different way than before (plain request or Chrome) starts learning again instead of counting the difference, so a page that keeps switching never reports a change (2 of about 290 pages switched in a test of three reads).
3b. **Leads for a person** (proof of concept): `tools/verify.js` compares each card's details in `data/cards.json` with the numbers on its page that run (annual fee, earn rates, credit amounts) and lists mismatches in `data/checks.json`. With `--discover`, `tools/sitemaps.js` reads each issuer's sitemap (named in its `robots.txt`) for card pages that aren't in the catalog: pages in the same folder as a listed card, whose name looks like a card rather than a guide or tool. It lists them in `data/candidates.json`. Both appear in the pull request; neither changes what the site shows, and nothing is added automatically.
4. **Proposal**: the job's data files go to a second job that never opens a web page. It checks them with `tools/validate.js` (see "What the automatic jobs can do") and, only if they pass, puts them in the **Weekly data** pull request, with a summary written by `tools/pr-summary.js` from the checked data: benefit changes with their archived copies, new cards, cards no longer listed, details to re-check, possible new cards from the sitemaps, and pages not loading. Each week replaces the pull request's contents, so unmerged weeks don't pile up. If the check fails, the run fails, GitHub emails the repository's owner, and nothing is proposed.
5. **History**: `tools/history.js` asks the Internet Archive for its copies of each card page, about one a quarter back to 2018, and records the annual fee each copy states. `data/history.json` lists, per card, the runs of copies with the same fee, with links to the archived pages; `data/history-captures.json` keeps what each copy gave so later runs fetch only new quarters. The first full run takes about a day (archive.org asks for a slow pace), so it's best run by hand: `node tools/history.js`, which can be stopped and re-run. Pages built by scripts (such as American Express's before 2026) often hold no terms in their archived copies; those copies are counted as `unreadable`.
6. **Benefits history**: `tools/benefit-history.js` turns the archived copies into periods of each card's fee, earn rates, credits and perks, in `data/benefits-history.json`, shown on the History page. The reading is done by Claude with the rules in [docs/benefit-history.md](docs/benefit-history.md), not on a schedule. To bring it up to date, read only what's new since the last reading: `node tools/history.js`, then `node tools/benefit-history.js --inputs <folder> --new`, read those, and merge with `--from <folder>`. Merging marks the spotted changes it covers as read.
7. **Details**: reading a card's details is done in a Claude Code session a person starts, never by the weekly job: save one JSON object per card in a folder (`<id>.json`, the shape of `SCHEMA` in `tools/extract.js`) and run `node tools/extract.js --from <folder>`, which checks each file and merges it, marked `reviewed: false`. When the benefit text gives no annual fee but the page states exactly one (the `fees` that `tools/fetch-all.js` records in `data/health.json`), that fee is used. (`tools/extract.js` can also call the Claude API itself with an `ANTHROPIC_API_KEY`, run by hand.)

## Suggestions and corrections

Anyone can open an issue with one of two forms (the site's footer links to them):

- **Add a card**: card name, issuer and official page. `.github/workflows/intake.yml` runs `tools/intake.js check` on it within minutes: it fetches only public https pages, and replies with whether the page loads, has the card's name, and the fee and earn rates it found (no page text). It labels the issue `checked`, `needs a look` (blocked or unreadable page), `needs info` or `already listed`. A maintainer confirms it's an official page for a card open to new applicants, then adds the label `add card` (only people with write access can label). That runs `tools/intake.js add`, which adds the card to `tools/singles.json` and rebuilds the catalog in a pull request that closes the issue. After merging, the next weekly run reads its page; its details are read like any other card's (step 7 above).
- **Fix a card's details**: which card, what's wrong (a detail, its history, a moved page, a closed card), what it should say and a link to the issuer's page that shows it. A maintainer checks the link, then fixes it as in "Reviewing" below, and closes the issue.

The issue text is never run or put into a command: the workflow reads it from GitHub's event file as data. Create the labels `new card`, `correction` and `add card` once in the repository's Labels page: a form's label only applies if it exists, and the check runs only on issues labelled `new card`.

## What the automatic jobs can do

The data comes from banks' pages and from anyone who opens an issue, so all of it is treated as hostile. The design doesn't rely on parsing it safely; it limits what a successful attack could do.

- **Reading holds no keys.** The weekly job's `read` job, which opens banks' pages (some in headless Chrome), has read-only access and no secrets. If a hostile page broke the parser or the browser, it would control a machine that can't change the repository. Its only output is a set of data files.
- **Proposing never opens a page, and checks with code from `main`.** The `propose` job takes those files and runs `tools/validate.js` from `main`, not from the reading job. The check is an allow-list: each file must have exactly the fields our tools write, numbers must be in range (fees $0–1,500, rates up to 25x or 10%, credits up to $2,000), text may hold only letters, digits and ordinary punctuation (no `< > { } = @`, control or direction-changing characters), links must be https and go only to sites already in the published catalog or Internet Archive copies of them, every card mentioned must be in the catalog, logged changes must use the generated wording, earlier logged changes can't be rewritten, and a week can add at most 15 cards and 40 changes, lose at most 15% of listed cards, and have no more than 20% of pages failing. Anything else fails the run. A test of 12 hostile edits (script tags, foreign links, `javascript:` links, hidden characters, an extra field, a $40,000 fee and others) was refused in full.
- **Only data files, only through a pull request.** The `propose` job copies named data files and stops if anything else is staged. It can push only the `weekly-data` branch's pull request; with branch protection on (below), nothing reaches `main` without a person's merge.
- **The pull request's summary is built from checked data**, never from the reading job's own report.
- **Suggested cards** are checked with a plain download, so the suggested page's scripts never run. The check job can only read the code and comment; it strips @-mentions, links and markup from names and shows the suggested address as text. A card is added only after a maintainer labels the issue, through a pull request checked the same way.
- **No AI runs in any workflow.** Claude reads benefit details and history only in sessions a person starts, and those changes are reviewed and committed by a person.
- **Actions are pinned** to exact commit IDs. The weekly job installs no packages.
- **On the site**, every data file also passes through `clean()` in `common.js`: `<` and `>` are dropped, `"` becomes `”`, and links that aren't http(s) are emptied. The Content-Security-Policy (`_headers`) lets the pages load nothing from other sites.

**Locking `main`** (Settings → Rules → Rulesets, or Branches → Add rule, for `main`): require a pull request before merging, block force pushes, and don't add GitHub Actions to the bypass list. Then neither job can change `main` itself. Also turn on Settings → Actions → General → "Allow GitHub Actions to create and approve pull requests", which the `propose` and suggestion jobs need to open their pull requests (they can't approve or merge them under the rule above).

**Limits.** The checks stop markup, foreign links, odd shapes and broken runs, not wrong facts. A bank page that states a wrong number, or a hacked bank page with believable numbers on the bank's own site, passes every check; the pull request is where a person catches it, and each change links to its archived copy. Plain words on a bank's own page also pass. A card on a site not yet in the catalog is refused until it's added through an approved suggestion or by hand. The checks cover data, not code: changes to tools and workflows are only as safe as the person approving them.

## Reviewing

- A changed page: open the card's page and compare it with the card in `data/cards.json`, fix the card, then `node tools/mark-reviewed.js <id>`, which records today as its `checked` date and `checkedBy: person`.
- `checked` is the day someone or something opened the card's page and found its details there (lab rule 38). It is Claude unless `checkedBy` says a person. The weekly job only loads pages, so it never changes `checked`; a card with no date shows "Not checked yet".
- A failing page (listed in the Weekly data pull request): open its link. If the card moved, update its URL (for partner-site cards, `tools/singles.json`; otherwise the issuer's entry in `tools/discover.js`). If it closed, add it to `CLOSED` in `tools/build-catalog.js`.

## Running it yourself

Needs Node 22+ and Google Chrome (or set `CHROME_PATH`).

```sh
npm ci
node tools/pipeline.js --discover --no-extract
```

`sources/` (raw pages) and `snapshots/` (benefit text) stay on the machine that ran the job and are never committed.

`npm test` runs the unit tests (Node's own test runner, nothing to install). Before a pull request, `npm run lint` runs the same checks as `.github/workflows/lint.yml` (it also needs `actionlint`, `ratchet`, `shellcheck` and `zizmor`, for example from Homebrew).

## Website

Live at <https://wallet.usefulailab.org>: a Cloudflare Worker that serves files only (`wrangler.jsonc`), connected to this repo, so every push to `main` publishes within a couple of minutes, including the daily data commits. `sh build.sh` copies the four pages, `style.css`, `common.js`, `llms.txt`, `robots.txt`, a generated `sitemap.xml` (`tools/sitemap.js`; `npm run lint` checks it covers every page), `_headers` and the `data/*.json` files the pages use into `dist/`; nothing else is published. Caching and costs: [docs/caching.md](docs/caching.md). `_headers` allows no outside scripts, styles, images or trackers.

## Where the job runs

GitHub's servers use data-center addresses, which some banks block. If the Weekly data pull request shows many pages not loading, `node tools/pipeline.js --discover --reads 4` can run on a home computer instead; check the result with `node tools/validate.js` and propose it the same way, through a pull request.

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
