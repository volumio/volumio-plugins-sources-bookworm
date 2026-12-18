#!/bin/sh
set -eu

if systemctl is-active --quiet fusiondsp.service; then
  systemctl stop fusiondsp.service
fi
rm -f /etc/systemd/system/fusiondsp.service
systemctl daemon-reload

rm -rf /data/INTERNAL/FusionDsp

echo "pluginuninstallend"
