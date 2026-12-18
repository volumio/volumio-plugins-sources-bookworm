#!/bin/sh
# Volumio runs this with sh (dash) as root: POSIX sh only, no pipefail.
set -eu
apt-get update
apt-get install -y python3-mutagen
echo "plugininstallend"
