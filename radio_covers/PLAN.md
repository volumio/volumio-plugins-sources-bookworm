# Extended Cover Finder (branch `extended-cover-finder`)

Radio Covers grows into an extension of Volumio's own cover search. Decided:

- **Fill in, never replace.** Volumio looks for a cover first (in the music folder, in the file,
  online at meta.volumio.org by artist and album). Only where its albumart service sends its
  default picture, a source's icon, or nothing, does the plugin look one up at iTunes / Deezer.
- **Own music files by artist + album**, so every track of an album gets the same cover; the
  album with exactly that name wins over a deluxe edition.
- **Other sources** (Bluetooth, DLNA/UPnP, ...) **by artist + title**, cover only, text unchanged.
- **Web radio and radio over AirPlay** stay as they are (artist + title, learned order per
  station, station name, "Ad break"); AirPlay keeps replacing Volumio's lookup, which searches by
  the station name as album there.
- **Name**: shown as "Extended Cover Finder"; the plugin keeps its internal name `radio_covers`,
  so it updates in place and keeps what it learned.
- **Timing**: merged into `main` and offered to Volumio after the review of
  volumio/volumio-plugins-sources-bookworm#318.

Open: a separate on/off switch for other sources (now under "Album covers"); the settings texts
of the 28 other languages still describe the radio-only behaviour.

## How it works

- **Where it sits.** The plugin wraps `commandRouter.volumioPushState` and `volumioGetState`,
  through which Volumio hands the player state to its interfaces and clients, and changes a copy
  of the state. Volumio's state machine, queue and files are not changed; stopping the plugin
  puts Volumio's own functions back.
- **Updates without a restart.** `index.js` only starts and stops the plugin and keeps its
  settings; the logic is in `lib/core.js`, which it loads afresh with the rest of `lib/` each
  time the plugin is switched on.
- **No cover in Volumio?** The plugin asks Volumio's own albumart service on the player for the
  state's `/albumart` address and compares the answer with the default picture it sends when it
  has none (`/volumio/app/plugins/miscellanea/albumart/default.jpg`). A source's icon or no
  albumart counts as none; an http address (a service's own cover) as a cover.
- **Lookups.** iTunes in the store of the country of Volumio's language (the US store lacks many
  other countries' songs), then Deezer, which also gets the last word when iTunes has only
  another recording (live, remix). A result counts only when artist and title (or album) both
  match; the song itself on its own album wins over live versions, remixes, singles collections
  and deluxe editions. Covers found are remembered; a song for which none was found is looked up
  again the next time it comes by (once while it plays).
- **Stations.** The station's name comes from Volumio's queue (consume mode keeps it), else from
  the start of the stream, else from the stream's icy-name. Each station's order of artist and
  title, and whether an AirPlay "album" is a station (it stays while artists change, or the songs
  found come from other albums), are learned (three songs, 80 %) and kept in the settings.
