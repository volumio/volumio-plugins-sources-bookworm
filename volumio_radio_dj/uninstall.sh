#!/bin/sh
# Volumio runs this with sh (dash) as root: POSIX sh only, no pipefail.
set -eu
apt-get remove -y espeak-ng
rm -rf /opt/volumio-radio-dj
echo "pluginuninstallend"
