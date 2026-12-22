set -eu

cat << 'DBUSCONF' > /etc/dbus-1/system.d/volumio-bt-metadata.conf
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-BUS Bus Configuration 1.0//EN"
 "http://freedesktop.org">
<busconfig>
  <policy user="volumio">
    <allow own="org.volumio.btmetadata"/>
    <allow send_destination="org.bluez" send_interface="org.bluez.Media1"/>
    <allow send_destination="org.bluez" send_interface="org.freedesktop.DBus.Properties"/>
    <allow send_destination="org.bluez" send_interface="org.freedesktop.DBus.ObjectManager"/>
    <allow send_type="signal" send_interface="org.freedesktop.DBus.Properties"/>
  </policy>
</busconfig>
DBUSCONF

systemctl reload dbus

echo "plugininstallend"
