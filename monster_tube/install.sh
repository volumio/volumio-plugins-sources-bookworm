#!/bin/sh
set -eu

# Monster Tube: installs yt-dlp (a pinned release, checked against its SHA-256)
# with python3, and Node 22, which yt-dlp needs for YouTube (Volumio 4 has Node 20).

YTDLP_VERSION="2026.12.12"
YTDLP_SHA256="64dc23fcd1838b1c085d20b4e60c63add7d8847f93348f58f28dc91ddf9a07cf"
NODE_VERSION="22.24.0"
PLUGIN_DIR="/data/plugins/music_service/monster_tube"

apt-get update
apt-get install -y python3 libatomic1

mkdir -p "$PLUGIN_DIR/bin"
DOWNLOAD="$PLUGIN_DIR/bin/yt-dlp.download"
curl -fsSL --retry 3 -o "$DOWNLOAD" "https://github.com/yt-dlp/yt-dlp/releases/download/$YTDLP_VERSION/yt-dlp"
echo "$YTDLP_SHA256  $DOWNLOAD" > "$PLUGIN_DIR/bin/yt-dlp.sha256"
sha256sum -c "$PLUGIN_DIR/bin/yt-dlp.sha256"
mv "$DOWNLOAD" "$PLUGIN_DIR/bin/yt-dlp"
rm "$PLUGIN_DIR/bin/yt-dlp.sha256"
chmod 755 "$PLUGIN_DIR/bin/yt-dlp"
# Without Node 22 the plugin still works, but only without a YouTube sign-in
install_node() {
  case "$(dpkg --print-architecture)" in
    armhf) NODE_ARCH="armv7l"; NODE_SHA256="3346a150f211a3213997c5c7343d025fb530323974a9e12c904cbf15d57e5d2e" ;;
    amd64) NODE_ARCH="x64"; NODE_SHA256="041b90ba23e6cdf953295aa9eb437e4eba1e161eb492d52b63c1860ae428a463" ;;
    *) return 1 ;;
  esac
  NODE_NAME="node-v$NODE_VERSION-linux-$NODE_ARCH"
  curl -fsSL --retry 3 -o "$PLUGIN_DIR/bin/node.tar.gz" "https://nodejs.org/dist/v$NODE_VERSION/$NODE_NAME.tar.gz" || return 1
  echo "$NODE_SHA256  $PLUGIN_DIR/bin/node.tar.gz" > "$PLUGIN_DIR/bin/node.sha256"
  sha256sum -c "$PLUGIN_DIR/bin/node.sha256" || return 1
  tar -xzf "$PLUGIN_DIR/bin/node.tar.gz" -C "$PLUGIN_DIR/bin" --strip-components=2 "$NODE_NAME/bin/node" || return 1
  NODE_OPTIONS="--max-old-space-size=512" "$PLUGIN_DIR/bin/node" --version || return 1
}
if ! install_node; then
  echo "Node $NODE_VERSION not installed: YouTube works only without a sign-in"
  rm -f "$PLUGIN_DIR/bin/node"
fi
rm -f "$PLUGIN_DIR/bin/node.tar.gz" "$PLUGIN_DIR/bin/node.sha256"
chown -R volumio:volumio "$PLUGIN_DIR/bin"

# Required by Volumio: marks the end of the installation
echo "plugininstallend"
