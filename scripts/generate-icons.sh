#!/usr/bin/env sh
# Regenerates the PNG app icons from the SVG sources in public/icons (requires librsvg's rsvg-convert).
set -eu
cd "$(dirname "$0")/../public/icons"
rsvg-convert -w 192 -h 192 icon-full.svg -o icon-192.png
rsvg-convert -w 512 -h 512 icon-full.svg -o icon-512.png
rsvg-convert -w 512 -h 512 icon-maskable.svg -o icon-maskable-512.png
rsvg-convert -w 180 -h 180 icon-full.svg -o ../../src/app/apple-icon.png
cp icon.svg ../../src/app/icon.svg
echo "Icons generated."
