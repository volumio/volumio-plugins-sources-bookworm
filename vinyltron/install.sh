#!/bin/bash
# Called by Volumio after plugin zip is extracted. Volumio runs it with "sh" (dash), so no pipefail.
set -eu

PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
VINYLTRON_DIR="$PLUGIN_DIR/vinyltron"
LEGACY_DIR=/home/volumio/vinyltron
CONFIG_DIR=/data/configuration/user_interface/vinyltron
CONFIG_TOML="$CONFIG_DIR/config.toml"
SERVICE=vinyltron
IDLE_IMAGE_DIR=/data/INTERNAL/Vinyltron/idle-images
# Bookworm ships libheif 1.15.1, which rejects HEIC photos from iPhone 15 Pro+ /
# iOS 18 ("Too many auxiliary image references" — HDR gain maps shared between
# images in an 'altr' group). Fixed upstream in 1.18.0; bookworm-backports ships
# 1.19.x prebuilt for armhf. See docs/engineering-spec.md#libheif-build
BACKPORTS_LIST=/etc/apt/sources.list.d/vinyltron-backports.list

# Volumio's plugin manager waits for "plugininstallend" on stdout to know the
# install finished, on success or failure. On failure, also remove the plugin
# folder so a broken install doesn't linger in the plugin list.
exit_cleanup() {
    ERR="$?"
    if [ "$ERR" -ne 0 ]; then
        echo "Vinyltron install failed (exit $ERR). Cleaning up..."
        if ! bash "$PLUGIN_DIR/uninstall.sh" >/dev/null 2>&1; then
            echo "Some cleanup steps failed."
        fi
        rm -rf "$PLUGIN_DIR"
    fi
    echo "plugininstallend"
}
trap exit_cleanup EXIT

if [ ! -f "$VINYLTRON_DIR/vinyltron.py" ]; then
    echo "ERROR: bundled Vinyltron daemon not found at $VINYLTRON_DIR"
    exit 1
fi

echo "Vinyltron hardware PWM reserves the onboard/HDMI audio driver. USB/I2S audio remains supported."
echo "The selected audio output will be checked before any PWM boot settings are changed."
# A failed install removes the plugin (see exit_cleanup), so an update with no network must not
# fail when what it needs is already on the player: only a missing dependency is fatal.
python_deps_present() {
    python3 -c "import PIL, requests, six, toml, websocket; raise SystemExit(int(PIL.__version__.split('.')[0]) >= 10)" >/dev/null 2>&1
}

echo "Installing dependencies..."
if ! apt-get update; then
    echo "WARNING: apt-get update failed (no network?). Continuing with the packages already installed."
fi
if ! apt-get install -y python3-pil python3-requests python3-six python3-toml python3-websocket; then
    python_deps_present || { echo "ERROR: could not install the Python packages Vinyltron needs."; exit 1; }
    echo "WARNING: could not update the Python packages; using the installed versions."
fi

echo "Installing libheif from bookworm-backports (for HEIC/HEIF photo uploads)..."
# The Debian 12 (bookworm) archive signing key is already trusted on Raspbian Bookworm
# images, so this needs no keyring setup. Default backports priority (100) means this
# doesn't affect any other package's install/upgrade candidate.
if [ ! -f "$BACKPORTS_LIST" ]; then
    # uninstall.sh removes this file only while it still holds exactly these two lines
    printf '%s\n' "# added by Vinyltron" \
        "deb http://deb.debian.org/debian bookworm-backports main" > "$BACKPORTS_LIST"
fi
if ! { apt-get update && apt-get install -y -t bookworm-backports libheif-examples; }; then
    echo "WARNING: failed to install libheif-examples from bookworm-backports."
    if command -v heif-convert >/dev/null 2>&1; then
        echo "Keeping the HEIC converter already installed."
    else
        echo "Vinyltron will still install, but HEIC/HEIF photo uploads will show"
        echo "'Could not convert image' until this is resolved."
    fi
fi

echo "Creating idle image folder..."
mkdir -p "$IDLE_IMAGE_DIR"
chown -R volumio:volumio /data/INTERNAL/Vinyltron

echo "Preparing Vinyltron configuration..."
mkdir -p "$CONFIG_DIR"
if [ ! -f "$CONFIG_TOML" ]; then
    if [ -f "$LEGACY_DIR/config.toml" ]; then
        echo "Migrating existing config.toml from $LEGACY_DIR"
        cp "$LEGACY_DIR/config.toml" "$CONFIG_TOML"
    else
        cp "$VINYLTRON_DIR/config.toml" "$CONFIG_TOML"
    fi
fi
chown -R volumio:volumio "$CONFIG_DIR"

# Install and enable systemd service
echo "Installing systemd service..."
cat > /etc/systemd/system/vinyltron.service <<EOF
[Unit]
Description=Vinyltron — HUB75 album art display
After=network.target volumio.service
Wants=volumio.service

[Service]
Type=simple
Group=daemon
RuntimeDirectory=vinyltron
RuntimeDirectoryMode=0775
Environment=PYTHONDONTWRITEBYTECODE=1
WorkingDirectory=$VINYLTRON_DIR
ExecStartPre=/usr/bin/python3 $VINYLTRON_DIR/pwm_setup.py apply
ExecStart=/usr/bin/python3 $VINYLTRON_DIR/vinyltron.py $CONFIG_TOML
ExecReload=/bin/kill -HUP \$MAINPID
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable $SERVICE

echo "Checking persistent matrix PWM protection..."
python3 "$VINYLTRON_DIR/pwm_setup.py" apply

# After an update, a running display is still the previous version
systemctl try-restart $SERVICE
