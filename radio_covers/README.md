# Radio Covers for Volumio

The album cover of the song a web radio station plays, instead of the station logo, and the
stream title as artist and title.

Volumio shows a web radio stream with the station logo and the stream title as it comes
("Artist - Title"). With this plugin, for web radio only:

- the stream title becomes **"Title - Artist"** in the right order and spelling, with the
  **station's name** on the line below: Volumio's artist line, where Volumio itself puts the
  name a stream sends (icy-name). The name comes from Volumio's queue, so it is there for every
  station, also when the stream sends none. Alternatively title and artist apart, with the
  station as album. The station stays in its place during ads, news and jingles. Stations that
  send **"Title - ARTIST"** (e.g. Qmusic) are recognised: the part in capitals is the artist,
  and the lookup corrects the order when that guess was wrong;
- the **album cover** is looked up at iTunes (the labels' full artwork, the song's own album before live versions, remixes and compilations), in the store of the country of Volumio's language (the US store lacks many songs of other countries' artists), then Deezer, which also gets the last word when iTunes has only another recording (a live version, a remix), and shown once found. A result
  counts only when its artist and title both match the song, so an unrelated album is never
  shown. Covers found are remembered while Volumio runs; a song for which none was found is looked
up again the next time it comes by (only once while it plays), so covers added to the catalogue
later appear;
- **ads, news, jingles and cue names** of the stations' automation ("dynamic_break_1",
  "commercial-in", "Reclame", ...) keep the station logo and are not looked up. During ads the
  title is "Ad break", as Volumio itself shows it; news and jingles keep the title the station sends. The rules
  follow moOde's Radio Cover+ noise filter, with these cue names added.

**AirPlay too** — from an iPhone, a Mac or Music Assistant: the cover is looked up by artist
and title (Volumio itself looks one up by artist and album, which a radio stream sent over
AirPlay usually lacks), names in capitals are tidied, and a "Title - ARTIST" radio title that
the sender split the wrong way round (Music Assistant does with Qmusic) is swapped back.
Volumio's own cover stays when none is found. Radio sent over AirPlay is shown like web radio,
"Title - Artist" with the station below, once the plugin knows the sender's "album" is a
station: Music Assistant sends the station's name as album. Two signals tell: the "album" stays
while the artists change (three different artists under it, unless the catalogue found a song
on that very album, as with a compilation), or the songs the catalogue finds keep coming from
other albums (three, 80 %). An iPhone playing a real album is left as it is.

**Each station's order is learned.** Most stations send "Artist - Title"; some send it the
other way round (Qmusic NL and Joe NL send "Title - ARTIST"). Until it knows a station, the
plugin guesses from capitals. Every song the catalogue finds shows which part was the artist,
so the plugin counts per station (and per AirPlay sender's album, i.e. the station Music
Assistant names) which way round it sends; from three confirmed songs that agree for at least
80 %, it puts every song of that station in that order, also the ones it cannot find. What it
learned is kept in the plugin's settings and survives restarts; recent songs weigh more, so a
station that changes is learned again.

Only the artist and title of the song leave the player, to iTunes and Deezer; no account or
key is needed. Both can be switched off in the plugin's settings (*Album cover of the song*,
*Tidy title*, *Station name*), and *Look covers up again* forgets the covers found.

## How it works

The plugin wraps the two functions through which Volumio hands the player state to its
interfaces and clients, `commandRouter.volumioPushState` and `volumioGetState`, and changes a
copy of the state for web radio. Nothing in Volumio's interfaces or files is changed. Volumio's state machine and queue are not changed, other
sources are passed on untouched, and stopping the plugin puts Volumio's own functions back.
When a cover is found while the song still plays, the plugin asks the state machine to push the
state again. `index.js` only starts and stops the plugin and keeps its settings; the logic is in
`lib/core.js`, which it loads afresh, with the rest of `lib/`, each time the plugin starts.

## Tested on

- Volumio 4, x86_64: Lenovo ThinkPad R500, Manifest UI, in the browser
- Volumio 4, Raspberry Pi with a 5" touchscreen: on the local display and in the browser

## Install

From Volumio's plugin store, once it is accepted (Plugins > Search plugins > Radio Covers).

By hand, on the player (SSH, user `volumio`):

```
git clone https://github.com/Perjan-smul/volumio-radio-covers.git radio_covers
cd radio_covers
volumio plugin install        # or: volumio plugin update, for a newer version
```

Then enable *Radio Covers* under Plugins > Installed plugins. After an update, switch the
plugin off and on under Plugins > Installed plugins: it loads its logic (`lib/`) afresh each
time it is switched on, so the radio keeps playing. Only a change to `index.js` itself needs
Volumio to restart; the changelog says so when that happens. (Updating to 1.0.2 from an earlier
version needs one restart, as those versions cannot reload yet.)

## Tests

```
npm install
npm test               # title rules, lookup and plugin against stand-ins for Volumio and the services
node test/test.js --live   # also asks the real iTunes / Deezer
```

## License

GPL-3.0-or-later.
