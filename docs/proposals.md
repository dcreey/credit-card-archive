# Proposals: finding new cards automatically, and more uses of the data

Written 2026-12-23. Nothing here is built yet. Details about the CFPB datasets are from memory and need checking before building.

## 1. Finding new cards automatically

Today `tools/discover.js` reads each issuer's "all cards" page every week. That misses issuers we don't list yet and
cards an issuer doesn't put on its main list. And as the 2026-12-23 run showed, a loose link pattern lets category
pages (Amex's `/cash-back`, `/travel`) in as cards.

Suggested sources, all free and needing no account or key:

| Source | What it adds | How |
| --- | --- | --- |
| Issuers' `sitemap.xml` (listed in their `robots.txt`) | Every card page an issuer publishes, including ones left off its "all cards" page. Plain XML, so no Chrome needed and no layout changes to break | Weekly: fetch each catalog site's sitemap, keep addresses that match that issuer's card pattern, compare with `catalog.json` |
| CFPB credit card agreement database (consumerfinance.gov, quarterly) | Issuers file their card agreements with the CFPB (I believe above a size threshold of about 10,000 accounts; not checked), so this lists issuers and card products we don't cover yet | Quarterly: download the index and list issuers and product names not in the catalog. A person then decides whether to add an issuer to `discover.js` |
| CFPB "Terms of Credit Card Plans" survey (twice a year) | Card plans from many issuers (the exact count and fields not checked), with fees and whether they offer rewards. A second source to check our fees against | Twice a year: compare annual fees for matching cards and list differences for review |
| Internet Archive CDX API (already used by `tools/history.js`) | New addresses under an issuer's card folder the week the archive first sees them | Weekly: query captures under each issuer's card path from the last 14 days |

How a new card gets in (same rules as today):

1. Candidates from all sources go into the weekly **Weekly data** pull request under "Possible new cards", each with
   where it was found. Nothing goes live until a person merges.
2. A candidate needs a card-like address (it names a card, as the Amex pattern now requires) and a page that loads
   with a fee or earn rate on it. Category, compare and landing pages are dropped.
3. Existing limits stay: at most 15 new cards a week, links only to sites already in the catalog. A new issuer is
   added by hand in `discover.js`, never automatically.
4. The details of a new card are read in a Claude Code session a person starts (`tools/extract.js --from`), as now.

Effort: the sitemap step is about a day (one function in `discover.js` plus tests). CFPB and CDX reports are about
half a day each and can come later.

## 2. What else this data can do

All of these fit the site's rules: static files, no accounts, no tracking, nothing leaves the browser.

For cardholders:

- **Credit calendar.** Download the credits of the cards you picked as a calendar file (`.ics`), with a reminder
  before each one resets ("$10 Uber Cash expires Friday"). It's built in the browser, so the cards stay private.
- **Spend calculator.** Enter monthly spending by category and see each card's value after its fee, worked out in the
  browser from `earn` and `credits`, without an AI. The "Find a new card" AI question would become optional.
- **"Am I using it?" checklist.** Tick the credits you actually use and see what the card is really worth to you
  compared with its fee. Saved in the browser like the picked cards.
- **Change feed.** An RSS/Atom feed made from `changes.json` and `benefits-history.json` at build time, so people
  can follow fee and benefit changes without the site knowing who they are.

For research and reporting (from `benefits-history.json`, since 2018):

- **Premium card index.** Median annual fee and headline credits for $300+ cards by year: how much fees rose and how
  much of the rise came back as credits.
- **The shift to monthly credits.** The share of card value paid as monthly or semiannual credits ($15 a month)
  rather than yearly ones, by year. It measures how much effort a card asks of its holder.
- **Enrollment friction.** The share of credits that need enrolling or linking, by issuer and year.
- **Open dataset releases.** A dated CSV snapshot of `cards.json` and the history each quarter, with a short
  data note, so journalists and researchers can cite a fixed version.

For keeping the data right:

- **Fee cross-check.** Compare our fees with the CFPB survey and the page's own rate table (`pageFees`) and list
  disagreements on the Status page.
- **Unknowns from the fine print.** Many credits whose activation is unknown are explained in the issuer's linked
  terms, not on the card page. Reading those linked pages in the same person-started sessions would close most of
  the remaining gaps on the Coverage page.
