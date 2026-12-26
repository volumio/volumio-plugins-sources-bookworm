#!/bin/sh

# Monster Tube: removes what install.sh added (python3 stays: other software may use it)
rm -rf /data/plugins/music_service/monster_tube/bin
rm -f /data/configuration/music_service/monster_tube/youtube-cookies.txt*
rm -rf /tmp/monster_tube_buffer

echo "pluginuninstallend"
