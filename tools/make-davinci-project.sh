#!/bin/sh
# After recording (sh tools/record-vande-bharat.sh): sets the film up for DaVinci Resolve.
#  1. film/vande-bharat-60s.fcpxml: the timeline, for File > Import > Timeline in any Resolve project.
#  2. Installs the script "Vande Bharat Express" in Resolve's Workspace > Scripts > Utility menu: run it and
#     it builds the whole project (1080p 24 fps, Takes and Stills bins, the timeline with a marker per shot).
set -e
cd "$(dirname "$0")/.."
REPO="$(pwd)"
node tools/make-resolve-timeline.mjs --film film --plan tools/film-vande-bharat.json --name vande-bharat-60s
case "$(uname)" in
  Darwin) DEST="$HOME/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility" ;;
  Linux) DEST="$HOME/.local/share/DaVinciResolve/Fusion/Scripts/Utility" ;;
  *) DEST="$APPDATA/Blackmagic Design/DaVinci Resolve/Support/Fusion/Scripts/Utility" ;;
esac
mkdir -p "$DEST"
sed -e "s#__FILM_DIR__#$REPO/film#" -e "s#__PLAN__#$REPO/tools/film-vande-bharat.json#" tools/resolve_vande_bharat.py > "$DEST/Vande Bharat Express.py"
echo "Installed: $DEST/Vande Bharat Express.py"
echo "In DaVinci Resolve: Workspace > Scripts > Utility > Vande Bharat Express"
echo "(or import film/vande-bharat-60s.fcpxml with File > Import > Timeline)"
