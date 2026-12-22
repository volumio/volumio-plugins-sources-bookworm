set -eu

rm -f /etc/dbus-1/system.d/volumio-bt-metadata.conf
systemctl reload dbus

echo "pluginuninstallend"

