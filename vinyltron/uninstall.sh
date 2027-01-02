#!/bin/bash
# Called by Volumio when the plugin is uninstalled.
# User settings/photos and legacy boot edits are preserved. Remove only our
# exact module rule and marked boot block, never overwrite later user edits.

/bin/systemctl stop vinyltron || true
/bin/systemctl disable vinyltron || true
PLUGIN_DIR="$(cd "$(dirname "$0")" && pwd)"
python3 "$PLUGIN_DIR/vinyltron/pwm_setup.py" remove || echo "WARNING: PWM cleanup failed; see install guide."
rm -f /run/vinyltron/pwm.json
rm -f /etc/systemd/system/vinyltron.service
rm -f /etc/sudoers.d/vinyltron  # written by versions before 0.5.1
# The extra package source the installer added for HEIC support (the package itself stays).
# A file that someone else wrote or has changed since is left alone.
BACKPORTS_LIST=/etc/apt/sources.list.d/vinyltron-backports.list
BACKPORTS_LINE="deb http://deb.debian.org/debian bookworm-backports main"
if [ -f "$BACKPORTS_LIST" ]; then
    CONTENT="$(cat "$BACKPORTS_LIST")"
    if [ "$CONTENT" = "$BACKPORTS_LINE" ] || [ "$CONTENT" = "# added by Vinyltron
$BACKPORTS_LINE" ]; then
        rm -f "$BACKPORTS_LIST"
    fi
fi
systemctl daemon-reload

echo "pluginuninstallend"
