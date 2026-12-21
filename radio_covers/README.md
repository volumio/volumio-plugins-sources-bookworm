# Extended Cover Finder for Volumio

Album covers where Volumio has none, and better web radio. (Installed as `radio_covers`; it
started as Radio Covers.)

## What it does

- **Fills in missing covers.** Volumio looks for a cover in the music folder, in the file and
  online. Where it finds none, the plugin looks one up at iTunes, then Deezer: own music files by
  artist and album (every track of an album gets the same cover), other sources such as Bluetooth
  or DLNA/UPnP by artist and title. **Volumio's own covers are never replaced**, nor a service's
  own cover (Spotify, Qobuz, ...).
- **Web radio, and radio sent over AirPlay** (e.g. by Music Assistant):
  - the cover of the song that plays, instead of the station logo;
  - "Title - Artist" in the right order and spelling, with the station's name below. Stations
    that send "Title - ARTIST" (Qmusic NL, Joe NL) are recognised, and the plugin learns each
    station's order from the songs it finds;
  - "Ad break" during ads and the stations' cue names ("dynamic_break_1"), with the station logo.

## Privacy

Only the artist, title and album of what plays are sent to iTunes and Deezer, to find a cover. No
account or key is needed, and nothing else leaves the player.

## Settings

- **Album covers**: fill in covers (on by default).
- **Tidy title**: artist and title in order and spelling, the station's name, "Ad break".
- **Station name**: below the song (as Volumio shows a station's name), or as album.
- **Look covers up again**: forget the covers found so far.

## Install

From Volumio's plugin store, once it is accepted (Plugins > Search plugins).

By hand, on the player (SSH, user `volumio`):

```
git clone https://github.com/Perjan-smul/volumio-radio-covers.git radio_covers
cd radio_covers
volumio plugin install        # or: volumio plugin update, for a newer version
```

Enable it under Plugins > Installed plugins. After an update, switch it off and on there.

## Tested on

- Volumio 4, x86_64 (Manifest UI, browser)
- Volumio 4, Raspberry Pi with a 5" touchscreen (local display and browser)

## Development

`npm install && npm test` runs the tests (no player needed; `--live` also asks the real iTunes
and Deezer). How it works inside: see [PLAN.md](PLAN.md).

## License

GPL-3.0-or-later.
