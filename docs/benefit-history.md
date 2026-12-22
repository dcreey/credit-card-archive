# Benefits history

`data/benefits-history.json` holds each card's ongoing benefits over time (annual fee, earn rates, credits, perks), in periods, read from the Internet Archive's copies of the card's official page.

## How it's made

1. `node tools/history.js` saves the archived copies (about one a quarter since 2018) in `sources/wayback/<id>/` and lists them in `data/history-captures.json`. The copies stay on the machine and are never committed.
2. `node tools/benefit-history.js --inputs <folder>` writes one text file per card: the first copy's benefit sentences in full, then the sentences each later copy added (`+`) and removed (`-`).
3. Each file is read into periods with the rules below, saved as `<folder-out>/<id>.json`. The first full read (270 cards, about 1.3 million tokens of text) was done in a Claude Code session in December 2026.
4. `node tools/benefit-history.js --from <folder-out>` checks each file and merges it, adding each period's archive link and the dates of its first and last copy.

Only facts are published: amounts, rates, dates, short descriptions in our own words, and links to the archived pages. Never the page text.

## Reading rules

Output per card:

```text
{ "periods": [ { "from": "YYYY-MM-DD", "annualFee": number|null,
                 "earn": [{"rate": number, "unit": "x"|"%", "on": string}],
                 "credits": [{"name": string, "perYear": number|null, "period": "monthly"|"quarterly"|"semiannual"|"calendar-year"|"cardmember-year"|"every-4-years"|"once"|"unknown"}],
                 "perks": [string], "changes": string } ],
  "notes": string }
```

- Start a new period ONLY when an ongoing benefit changes: the fee, an earn rate or category, a credit added/removed/changed, a perk added/removed. Rewording, new footnotes, page layout, dates of fine print, and welcome or sign-up offers are NOT changes. Many cards will have one to five periods.
- Temporary or limited-time benefits that a cardholder gets (e.g. "3X on groceries through April 2021", "Peloton credit through 12/31/2021") count: add them in the period they appear, with the end date in "on" or "name", and remove them in the period they disappear.
- Ignore welcome offers, sign-up bonuses, intro APRs, interest rates and balance transfer terms.
- Use only what the text states. Never fill in from your own knowledge. If the text never states something (e.g. the fee), use null or leave it out; don't guess.
- If a sentence was removed with no replacement and nothing contradicts it, treat the benefit as still present only if later text still implies it; otherwise end it.
- The text may describe other cards (cross-sells, comparison tables). Record only the card named at the top.
- Never copy sentences from the page; write names, perks and changes in your own short plain words.

## Limits

- Dates are those of the archived copies: a change happened between the last copy of one period and the first copy of the next, often a quarter apart.
- Pages built by scripts (American Express before 2026) hold no terms in their archived copies, so those cards' history starts late or is missing.
- A page shared by several cards (Bilt, Amtrak) is read for the named card only, which is less reliable.
- Archived copies are sometimes incomplete, so a benefit can look ended when the copy simply left it out, most often in the latest period. The History page shows today's details above the full benefits for comparison; the `notes` of each card say where the reader suspected this.
- Everything is marked `reviewed: false` until a person checks it.

## Keeping it current

The weekly read spots changes in the numbers on each card's page and logs them in `data/changes.json` (README, "How the data stays current"), with an Internet Archive copy saved that day. To read them in, along with anything else the archive has picked up:

1. `node tools/history.js` fetches the archive's newer copies, including the ones saved on change days.
2. `node tools/benefit-history.js --inputs <folder> --new` writes an input only for cards with copies newer than their last recorded period. Each starts with that period as recorded, then what each newer copy added and removed.
3. Read each input with the rules above. Answer with only the new periods, if any, and `"append": true`; an empty `periods` list means nothing changed, and the last period is extended to the newest copy.
4. `node tools/benefit-history.js --from <folder>` merges them and marks the spotted changes they cover as read.
