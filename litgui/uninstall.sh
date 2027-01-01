#!/bin/sh
# LitGUI plugin uninstall hook. Volumio runs it as root when the plugin is
# uninstalled, never on an update.
#
# Remote access ends with the plugin: the tunnel service is stopped and
# everything install.sh added outside the plugin directory is removed,
# this player's device key and pairing included. A later install starts
# unpaired. (The player stays listed on the dashboard of the account it
# was paired with until it is removed there.) This is also how an owner
# takes back a player that somebody else paired.
#
# Volumio removes the plugin directory after this script. Only when systemd
# says the service is not running (or doesn't exist) is anything removed: a
# running tunnel doesn't need its files. Otherwise the script fails, and
# Volumio reports the uninstall as failed.
#
# LITGUI_INSTALL_LIB=1 defines the function and does nothing else
# (tests/plugin/install.test.sh).

ROOT=""

remove_all() {
  systemctl disable --now litgui-tunnel.service 2>/dev/null
  case "$(systemctl show -p ActiveState litgui-tunnel.service 2>/dev/null)" in
    ActiveState=inactive|ActiveState=failed) ;;
    *)
      echo "ERROR: could not confirm that LitGUI's remote access has stopped. Nothing was removed. Restart the player and uninstall LitGUI again." >&2
      return 1
      ;;
  esac
  # Every parent is root-owned, and rm -r follows no symlink.
  rm -rf -- "$ROOT/etc/systemd/system/litgui-tunnel.service" \
    "$ROOT/etc/tmpfiles.d/litgui-ai.conf" \
    "$ROOT/usr/local/sbin/litgui-tunnel-wrapper" \
    "$ROOT/etc/litgui-tunnel" \
    "$ROOT/var/lib/litgui-tunnel" \
    "$ROOT/var/lib/litgui-pair" \
    "$ROOT/run/litgui-ai" \
    "$ROOT/run/litgui-tunnel" || return 1
  systemctl daemon-reload
  if id litgui-tunnel >/dev/null 2>&1; then userdel litgui-tunnel; fi
  return 0
}

if [ "${LITGUI_INSTALL_LIB:-}" != 1 ]; then
  echo "Uninstalling LitGUI"
  PATH="/usr/sbin:/sbin:$PATH"
  remove_all || exit 1
  echo "pluginuninstallend"
fi
