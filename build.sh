#!/bin/sh
# Cloudflare build (build command: sh build.sh, output directory: dist).
# Copies only the site's own files into dist/, so repo files (.github/, tools/, sources/, README) are never
# published. Add any new file the site serves to this list.
set -e
rm -rf dist
mkdir -p dist/data
cp index.html coverage.html status.html style.css common.js llms.txt robots.txt _headers dist/
cp data/cards.json data/catalog.json data/health.json dist/data/
[ -f data/listings.json ] && cp data/listings.json dist/data/
exit 0
