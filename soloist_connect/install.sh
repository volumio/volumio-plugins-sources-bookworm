#!/bin/sh
# Volumio runs this with sh (dash) as root: POSIX sh only, no pipefail.
set -eu

echo "Installing Spotify Soloist (Volumio 4 ALSA)..."

PLUGIN_DIR="/data/plugins/music_service/soloist_connect"

# Userspace arch, not kernel uname -m: the official Pi image is armhf even on
# a 64-bit kernel.
ARCH="$(bash "$PLUGIN_DIR/detect-arch.sh")"
echo "Detected userspace $ARCH (uname=$(uname -m))"
if [ ! -f "$PLUGIN_DIR/alsa-lib/$ARCH/libpulse.so.0" ]; then
  echo "ERROR: this package has no Pulse shim for $ARCH."
  exit 1
fi

# libatomic1 is needed by Soloist, patchelf to point it at the newer glibc.
if ! command -v patchelf >/dev/null || ! ldconfig -p | grep -q libatomic.so.1; then
  apt-get update
  apt-get install -y libatomic1 patchelf
fi

mkdir -p /data/soloist/data /data/soloist/cache /data/soloist/bin /data/soloist/staging
chown -R volumio:volumio /data/soloist

# No [Install] section: the plugin's onStart and onStop are the only start and
# stop. An older install may have left the unit enabled.
cp "$PLUGIN_DIR/service/soloist.service" "$PLUGIN_DIR/service/soloist-update.service" /etc/systemd/system/
systemctl daemon-reload
systemctl disable --now soloist.service

# The Soloist binary, from Spotify's CDN, patched against the glibc shipped here.
bash "$PLUGIN_DIR/download-soloist.sh"

# install.sh runs as root, the daemon and the plugin as volumio.
chown -R volumio:volumio "$PLUGIN_DIR"

# ---------------------------------------------------------------------------
# An update leaves the plugin stopped. Volumio's updatePlugin stops the running
# instance before the install, runs this script, then only sets the enabled
# flag: it never starts the plugin again, and a toggle from the UI would load
# the previous version from Node's require cache. A fresh install has no entry
# in plugins.json yet and is asked about enabling by the UI, so nothing is done
# then. On an update of an enabled plugin, a restart of the Volumio backend is
# scheduled a few seconds out, as a transient systemd timer outside the
# backend's own cgroup, so the plugin manager finishes its bookkeeping first.
# The backend then loads this version and its onStart brings the daemon up.
#
# An update of a disabled plugin leaves it enabled: updatePlugin sets the flag
# whatever it was. At the next start this plugin would come up and turn off the
# Spotify plugin in use, so it is disabled again in the same way.
# ---------------------------------------------------------------------------
PLUGIN_ENABLED=$(node -e '
  try {
    const d = JSON.parse(require("fs").readFileSync("/data/configuration/plugins.json", "utf8"));
    const p = d.music_service && d.music_service.soloist_connect;
    console.log(p && p.enabled ? p.enabled.value === true : "new");
  } catch (e) { console.log("new"); }
')
if [ "$PLUGIN_ENABLED" = "true" ]; then
  echo "Update of an enabled plugin: the Volumio backend restarts in 8 seconds so this version starts."
  systemd-run --quiet --on-active=8 --timer-property=AccuracySec=1s \
    --unit="soloist-connect-backend-restart-$$" /bin/systemctl restart volumio.service
elif [ "$PLUGIN_ENABLED" = "false" ]; then
  echo "Update of a disabled plugin: it stays disabled."
  systemd-run --quiet --on-active=3 --timer-property=AccuracySec=1s --property=RuntimeMaxSec=30 \
    --unit="soloist-connect-stay-disabled-$$" /usr/bin/node "$PLUGIN_DIR/stay-disabled.js"
fi

echo "plugininstallend"
