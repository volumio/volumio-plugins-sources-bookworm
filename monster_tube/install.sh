#!/bin/sh
set -eu

# Monster Tube: installs yt-dlp (a pinned release, checked against its SHA-256)
# and python3, which yt-dlp needs.

YTDLP_VERSION="2026.10.21"
YTDLP_SHA256="b7af77f686e95f7845ce8d09d21957718febb8b48b30555adb9dd2292ad7bf14"
PLUGIN_DIR="/data/plugins/music_service/monster_tube"

apt-get update
apt-get install -y python3

mkdir -p "$PLUGIN_DIR/bin"
DOWNLOAD="$PLUGIN_DIR/bin/yt-dlp.download"
curl -fsSL --retry 3 -o "$DOWNLOAD" "https://github.com/yt-dlp/yt-dlp/releases/download/$YTDLP_VERSION/yt-dlp"
echo "$YTDLP_SHA256  $DOWNLOAD" > "$PLUGIN_DIR/bin/yt-dlp.sha256"
sha256sum -c "$PLUGIN_DIR/bin/yt-dlp.sha256"
mv "$DOWNLOAD" "$PLUGIN_DIR/bin/yt-dlp"
rm "$PLUGIN_DIR/bin/yt-dlp.sha256"
chmod 755 "$PLUGIN_DIR/bin/yt-dlp"
chown -R volumio:volumio "$PLUGIN_DIR/bin"

# Required by Volumio: marks the end of the installation
echo "plugininstallend"
