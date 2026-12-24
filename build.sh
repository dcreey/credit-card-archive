#!/bin/sh
# Cloudflare build (build command: sh build.sh, output directory: dist).
# Copies only the site's own files into dist/, so repo files (.github/, tools/, sources/, README) are never
# published. Add any new file the site serves to this list.
# style.css and common.js are linked as ?v=<content hash>, so browsers can keep them for a year
# (see docs/caching.md): a new version gets a new address.
set -e
rm -rf dist
mkdir -p dist/data
cp index.html history.html coverage.html status.html style.css common.js llms.txt robots.txt _headers dist/
cp data/cards.json data/catalog.json data/health.json dist/data/
for f in data/listings.json data/history.json data/benefits-history.json data/changes.json; do [ -f "$f" ] && cp "$f" dist/data/; done
for a in style.css common.js; do
  v=$(shasum -a 256 "$a" | cut -c1-10)
  sed -i.bak "s|\"$a\"|\"$a?v=$v\"|" dist/index.html dist/history.html dist/coverage.html dist/status.html
done
rm -f dist/*.bak
node tools/sitemap.js dist/sitemap.xml
exit 0
