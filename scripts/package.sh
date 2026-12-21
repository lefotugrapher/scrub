#!/bin/sh
# Builds dist/scrub.zip: one folder called "scrub", ready to load. Attach it to a release tagged v<manifest version>.
set -e
cd "$(dirname "$0")/.."
rm -rf dist/scrub dist/scrub.zip dist/active.txt; mkdir -p dist
cp -R extension dist/scrub
(cd dist && zip -qrX scrub.zip scrub -x '*.DS_Store')
rm -rf dist/scrub
echo 'Fetched once a day by each active install, so its download total counts them.' > dist/active.txt
echo "dist/scrub.zip dist/active.txt  v$(sed -n 's/.*"version": "\(.*\)".*/\1/p' extension/manifest.json)"
