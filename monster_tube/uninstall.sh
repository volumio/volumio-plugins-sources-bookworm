#!/bin/sh

# Monster Tube: removes what install.sh added (python3 stays: other software may use it)
rm -rf /data/plugins/music_service/monster_tube/bin
rm -rf /tmp/monster_tube_buffer

echo "pluginuninstallend"
