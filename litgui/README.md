# LitGUI

Another interface for Volumio, for phones, tablets and computers: large covers, browsing, search, playlists and the queue, with audio quality at a glance.

It runs beside Volumio's own interface. Nothing of Volumio is replaced. **You need Volumio 4.**

At home LitGUI needs no account and costs nothing. Two optional parts, remote access and AI playlists, need a LitGUI account and a paid subscription. Until you link the player to an account, both are off.

## Set it up

1. Install LitGUI under Settings, Plugins, and switch it on.
2. Open `http://<your player>:7777`. LitGUI's settings page in Volumio has a button for each address.
3. To open Volumio with LitGUI from now on, press "Open Volumio with LitGUI" on that settings page. LitGUI's own Settings lead back.

After an update from Volumio's plugin page, LitGUI starts again by itself in a few seconds, and stays off if it was off. The music plays on. Only when the version before was older than 0.2.4 is Volumio restarted once, which stops the music.

## At home

- **Zones:** play and pause the other Volumio players at home, and let one go on with what another one plays.
- **This player's Google Cast speakers:** on, off, volume and mute. Volumio does the casting, and that needs Volumio Premium.
- **Home Assistant:** if you use it with LitGUI's integration, the devices you choose there appear in LitGUI. Home Assistant connects to the player, and you have to allow it on the player's page.
- **PIN:** you can put a PIN before LitGUI's page, against curious guests. It doesn't protect Volumio itself.

## Remote access (optional)

You can also use the player away from home. This needs a LitGUI account with a subscription, from [litgui.com](https://litgui.com).

- How it works: a service on the player keeps a connection to LitGUI's server through a Cloudflare Tunnel. No port is opened on your router. You sign in on litgui.com, and only your account reaches the player.
- It is off until you link the player with a code from your LitGUI dashboard. LitGUI takes a code for one hour after the installation, or for 10 minutes after "Allow linking for 10 minutes" on its settings page.
- It is on only while LitGUI is switched on in Volumio. Switching LitGUI off ends it, and the link stays for later.
- The Cast speakers and the Home Assistant devices can't be used from away until you switch that on: the speakers in LitGUI at home, the devices in Home Assistant. From away a speaker is never set above 40 %.
- Uninstalling LitGUI ends it and removes the link from the player. Remove the old entry on your dashboard too.

## AI playlists (optional)

Part of the same subscription, on a linked player, and only after you have agreed to it. Your request goes to LitGUI's server, and so do the titles, artists, albums, years and lengths of the tracks the player finds for it, from your own music and from Qobuz and Tidal if you use them. The server passes them to an AI model at Cloudflare. Details: [litgui.com/ai](https://litgui.com/ai). Making them on the player's own page at home, without signing in, is a separate switch that only the owner has.

## What it installs outside its own folder

Only remote access and AI playlists need these. Uninstalling removes them.

| What | Why |
|---|---|
| The service `litgui-tunnel.service` | Keeps the connection. LitGUI starts and stops it; it never starts by itself at boot. While the player isn't linked it only waits for a code |
| `/usr/local/sbin/litgui-tunnel-wrapper` | The script the service runs. It lies outside the plugin folder so that only root can change it |
| The system user `litgui-tunnel`, without a login | The service runs as this user, never as root and never as `volumio`. So the player's key stays out of reach of other programs |
| `/var/lib/litgui-tunnel` | The player's key, its link, and Cloudflare's program `cloudflared` |
| `/var/lib/litgui-pair`, `/etc/litgui-tunnel`, `/run/litgui-tunnel`, `/run/litgui-ai`, `/etc/tmpfiles.d/litgui-ai.conf` | The code while you link, the address of LitGUI's server, the state, and a short-lived key for AI playlists |

`cloudflared` isn't in the package. It is fetched from Cloudflare's releases on GitHub once a player is linked, in one fixed version, and is started only when its checksum is the one written in the script.

LitGUI's settings are in `/data/configuration/user_interface/litgui`, where Volumio keeps every plugin's: the PIN (as a hash), the key shared with Home Assistant, the switches for linking and for speakers away from home, the queues that "Put back" can return, and for AI playlists your consent, the daily count and the numbers of recent requests. Volumio removes this folder when you uninstall LitGUI.

After an update from Volumio's plugin page, a job runs once, a few seconds later (`after-update.js`, as `volumio`), and is gone. It starts LitGUI again, or keeps it off.

## What it connects to

- **At home:** this player; the other Volumio players that Volumio has found; and the Cast speakers that Volumio lists, for their volume and whether they can play. LitGUI finds these with mDNS, and only while speakers are shown or used.
- **`litgui.com`:** once the player is linked, or when you enter a code. The player's name in Volumio goes along, so that you can tell your players apart.
- **`<the player's ID>.litgui.app`:** the linked player's own address away from home. It asks there whether speakers away from home are available.
- **GitHub and Cloudflare:** once the player is linked, for `cloudflared` and its connection.

## For reviewers

- Remote access and AI playlists need an account with a subscription. Test access is available: please ask, and we send it privately.
- `ui/litgui-panel.js` is built. Its source isn't in this folder: write to support@litgui.com and you get it.

## Help

[litgui.com](https://litgui.com), or an issue in the [repository](https://github.com/jonkatz1/ha-volumio-ws/issues).

LitGUI is made by Jon Katz and isn't a Volumio product. Licence: GPL 3.0, see `LICENSE`. Parts by others: `THIRD-PARTY-NOTICES.txt`.
