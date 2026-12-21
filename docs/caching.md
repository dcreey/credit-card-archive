# Caching and costs

Goal: as much caching as possible, and no bill. As of December 2026 everything here runs free, and the one service that can cost money (the Claude API) is optional and capped.

## How this differs from the other Useful AI Lab sites

| Site | Served by | What a cache miss costs | Caching set by |
| --- | --- | --- | --- |
| usefulailab.org | Cloudflare Worker, files only | nothing | Cloudflare defaults; `_headers` for security only |
| medical-costs, who-owns-it (the maps) | Cloudflare in front of Google Cloud Run | Cloud Run requests and egress (about $0.12/GB) | a Cloudflare Cache Rule, Smart Tiered Caching and nginx's `Cache-Control` (see each map's `docs/cdn.md`) |
| **wallet.usefulailab.org** (this repo) | Cloudflare Worker, files only | **nothing** | `_headers` and `build.sh` |

The maps need a Cache Rule and Tiered Caching because every request that reaches Google is billed. This site has no origin server: Cloudflare stores the files and, per its Workers pricing, "requests to static assets are free and unlimited", with no charge for storage. So there's no Cache Rule to add, and nothing to purge. The caching below is for speed and to save visitors' data.

## What browsers keep

| Files | Cache-Control | Why |
| --- | --- | --- |
| `style.css`, `common.js` | `public, max-age=31536000, immutable` | `build.sh` links them as `?v=<content hash>`, so a changed file gets a new address and old copies are never used by mistake. |
| `data/*.json` | `public, max-age=1800, stale-while-revalidate=86400` | The data changes once a day. Visitors reuse it for 30 minutes, then see what they have while the new copy loads. |
| Pages (`index.html`, `coverage.html`, `status.html`), `llms.txt` | Cloudflare's default: `public, max-age=0, must-revalidate`, with an ETag | Always current; an unchanged page costs only a tiny "not modified" reply. |

Rules:
- **Never** give a file without `?v=` a long lifetime: visitors would keep an old copy. A new stylesheet or script goes in the `for a in …` line of `build.sh`, and gets its own entry in `_headers`.
- `_headers` entries for the same path combine. To change one of `/*`'s headers for a path, remove it first with `! Header-Name` (Cloudflare's docs), or the two values merge.
- Free plan limits: 20,000 files and 25 MiB per file. The site is under 0.5 MB.

## Running the pipeline for free

| Step | Where | Cost | Kept down by |
| --- | --- | --- | --- |
| Daily page checks, weekly card lists | GitHub Actions | free (public repository) | — |
| Rebuilding the site after the daily data commit | Cloudflare Workers Builds | free up to 3,000 build minutes a month; a build takes about a minute | one commit a day, only when something changed |
| Reading new or changed cards with Claude | Claude API | about $0.05 a card; **the only cost** | runs only with the `ANTHROPIC_API_KEY` secret; only cards whose page text changed (by `textHash`) or that have no details; at most 40 a run (`--limit 40` in the workflow) |
| Card history from the Internet Archive | GitHub Actions, Mondays (the first backfill also by hand) | free | one copy a quarter; what each copy gave is kept in `data/history-captures.json` (committed, not published), so later runs fetch only quarters not yet recorded |

Without an API key, the whole pipeline is free; cards just wait for a person to read them.
