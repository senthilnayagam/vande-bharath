#!/bin/sh
# Records the 60-second Vande Bharat film (1920x1080, 24 fps, with sound) on this machine's GPU.
#   sh tools/record-vande-bharat.sh
# Writes film/vande-bharat-60s.mp4, plus film/stills/*.png and film/segments/*.mp4.
set -e
cd "$(dirname "$0")/.."
command -v ffmpeg >/dev/null 2>&1 || { echo "ffmpeg is needed first:  brew install ffmpeg"; exit 1; }
[ -d node_modules/playwright ] || npm install
npx playwright install chromium
mkdir -p film
VIDEO_ENCODER=${VIDEO_ENCODER:-libx264} node tools/render-video.mjs \
  --plan tools/film-vande-bharat.json --html index.html --out film --name vande-bharat-60s
echo "Done: film/vande-bharat-60s.mp4"
sh tools/make-davinci-project.sh
