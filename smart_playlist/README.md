# Smart Playlist for Volumio

A Volumio plugin (Bookworm) that builds a playlist from your **stored music library** using rules you choose:

- **Genres** to include and to exclude, picked from a **dropdown with checkboxes**
- **Release year or era** (for example 1980 to 1989, or one click on "1980s")
- **Max tracks per artist** (for example 2 or 3)
- **Max tracks per album** (for example 2)
- **Max albums per artist**
- Number of tracks, minimum track length, "no same artist back to back"

The plugin runs its own small web page (Node.js) with all these controls, shows a **preview of the tracks**, and only saves
the playlist when you press **Save**. It is saved as a normal Volumio playlist (under *Playlists*).

It is also a **music source in Volumio's Browse**: open **Smart Playlist** to get a new mix with your saved rules, play
it or save it, and open or play the smart playlists you made before (see [Browse source](#browse-source-in-volumio)).
Needs the Volumio plugin type *music service*, so the update from 2.2.x needs a reinstall (see [Updating from 2.2.x](#updating-from-22x)).

![Genre dropdown](docs/genre-dropdown.png)

![Preview and save](docs/preview.png)

![Playlist dropdown](docs/playlist-dropdown.png)

> **Status:** early release. The page, the selection logic and the server were tested in a real browser and against a
> simulated MPD library of about 2,400 tracks. It has had limited testing on real Volumio devices, so reports are welcome
> (see [Limitations](#limitations-and-things-to-verify)).

## Installation

On the Volumio device (SSH):

```bash
git clone https://github.com/WheatenSudo/smart_playlist.git
cd smart_playlist
volumio plugin install
```
update:
```bash
cd ~
cd smart_playlist
git pull
volumio plugin update
cd ~
sudo systemctl restart volumio
```

Then enable **Smart Playlist** under **Plugins -> Installed plugins**. Manual install: copy the folder to
`/data/plugins/music_service/smart_playlist/` (the folder name must be `smart_playlist`) and run
`sudo systemctl restart volumio`. After updating files, restart Volumio so the new code is loaded.

### Updating from 2.2.x

From 2.3.0 the plugin is a *music service* plugin, which is what lets it appear in Browse. Volumio keeps a plugin in a
folder named after its type, so this is a new plugin as far as Volumio is concerned: the old copy is not replaced.

1. Note your rules if you want to keep them (they are also on the builder page; the new copy starts with the defaults).
2. In **Plugins -> Installed plugins**, switch **Smart Playlist** off and uninstall it. Your saved playlists stay: they are
   normal Volumio playlists.
3. Install 2.3.0 as above and enable it.

To keep your settings, the list of recent lists and the last result, copy the old configuration folder before you
install the new version (use the folder that exists on your device, `miscellanea` or `user_interface`):

```bash
sudo mkdir -p /data/configuration/music_service
sudo cp -r /data/configuration/miscellanea/smart_playlist /data/configuration/music_service/
```

Playlists saved by older versions show up in the Browse source too: the plugin takes their names from the lists it
remembers (the last 20).

## Using it

1. Open the plugin's page in Volumio (**Plugins -> Installed plugins -> Smart Playlist -> Settings**). It shows the address
   of the playlist builder, for example `http://192.168.1.96:3410` (or `http://<hostname>.local:3410`). Open that
   address in the browser of any phone or computer on your network.
2. **Genres:** open the dropdown. Every genre of your library is listed with its number of tracks. Tick **Include** for the
   genres you want and **Exclude** for genres that must never appear. A search box helps with long lists. Leave everything
   unticked to use all genres.
3. **Era:** type a from/to year, or click a decade.
4. **Limits:** number of tracks and the per-artist / per-album / albums-per-artist limits (0 = no limit).
5. **Playlist:** type a name, or click the **▾ arrow** in the name field to see **all** your saved playlists and pick one.
   The list is read again each time you open it, so playlists made elsewhere in Volumio show up too. Typing narrows it down.
6. Press **Generate preview**. Check the list, press **Re-roll** for another selection, then **Save playlist** or
   **Save & play**.
7. The **Back to Volumio** button at the top returns to the plugin's page in Volumio
   (`<ip>/plugin/music_service-smart_playlist`).

The playlist list opens inline, so it never covers the Replace tick box or the buttons below it. Nothing is written until you press Save. A playlist is **never overwritten by accident**: if the name already exists, the new
playlist gets a number added (`Name (2)`) unless you tick **Replace the existing playlist with this name**.

### Genre dropdown details

- Click a genre's name (or its Include box) to include it; the Exclude box excludes it. Ticking one clears the other.
- The chips under the dropdown show your choice; click the x on a chip to remove it.
- **Match genre names loosely** makes a selected genre match any genre containing it (`Rock` also matches `Hard Rock`).
- If the genre list can't be read, the page says why and shows two text fields (comma-separated) so you can still type genres.

### On the Volumio settings page

| Item | Meaning |
|---|---|
| Address / **Open playlist builder** | Where the builder page is reachable. |
| Port | Port of the builder page (default 3410). Change only if it is in use. |
| Last result | Size of the last saved playlist. |
| **Generate again and play** | Builds a new list with the rules from the page and refreshes the last playlist, then plays it. |
| **Play last playlist** | Plays the last saved playlist without regenerating. |
| **Test library access** | Asks your MPD a few simple questions (genre list, genre counts, a sample search) and shows the answers. |

## Browse source in Volumio

Under **Browse** you now find **Smart Playlist** next to your other music sources.

- **New mix** builds a fresh random list with the rules you last used on the builder page (the same rules the Volumio
  button **Generate again and play** uses). Open it to see the tracks. Nothing is saved yet, and the mix doesn't count as a
  recent list.
  - **Play all** puts the whole mix in the queue and plays it. Tap a track to play just that one.
  - **Save this mix as a playlist** saves it as a normal Volumio playlist, with the name from the builder page (a number
    is added if the name exists). Opening it a second time shows the same playlist; it isn't saved twice.
  - Choosing **Play** from the menu of the *New mix* item itself plays a new mix straight away.
- **Saved smart playlists** lists the playlists this plugin saved, newest first. Open one to see its tracks, or use its menu
  to play it. Playlists you made in Volumio itself are not listed here; they stay under *Playlists*. A playlist you delete
  in Volumio disappears from this list.

The last 30 mixes you opened are kept in memory so that **Play all** and **Save** work on the list you are looking at.
After a Volumio restart, or when you have opened more than 30, an old mix is gone and the page asks you to open
**New mix** again. A mix is built from the whole library on the device, so on a very large library the page can take a
few seconds to open.

## Variety: a different list every time

Every run builds a **new random list**: all matching tracks are shuffled, the playlist is picked from the shuffled order
(applying your limits), and the order is shuffled again so the same artist doesn't play twice in a row. **Re-roll**,
**Generate preview** and **Generate again and play** each give a different result, also after a Volumio restart.

To keep consecutive lists from overlapping, the plugin can also **avoid tracks from your recent lists**:

- The setting **Avoid tracks from my recent lists (number of lists)** is in the *Limits* box. Default **3**, `0` = off.
- Only lists you **save** are remembered (**Save playlist**, **Save & play** and the Volumio button **Generate again and
  play**). Previews and re-rolls are never remembered, so trying out lists doesn't use up your library. Up to the last 20
  saved lists are kept (`history.json` in the plugin's configuration folder).
- It is a **soft rule**: fresh tracks are always picked first, and tracks from recent lists are only used to fill up a list
  when there are not enough other matching tracks. A narrow selection (say, one genre in one decade) therefore still gives a
  full list, just with repeats.
- The preview tells you what happened, for example *"6 matching tracks were left out because they were in your recent
  lists. There were not enough fresh tracks, so 4 tracks from recent lists were used."*
- **Forget recent lists** (next to the explanation) clears the memory.

![Recent lists](docs/recent-lists.png)

How much variety you get depends on how many tracks match: with a large library and wide rules, consecutive lists share
almost nothing; with very narrow rules the same few tracks come back in a different mix and order.

## Languages

All text is available in **20 languages**: Czech, German, English, Spanish, French, Croatian, Hungarian, Italian, Japanese,
Korean, Dutch, Polish, Portuguese, Russian, Slovenian, Swedish, Turkish, Ukrainian, Vietnamese and Chinese. This covers the
Volumio settings page, the notifications and the whole playlist builder page (labels, hints, preview, messages and errors).

- The language follows the language set in Volumio. Codes with a region (`pt_BR`, `zh-TW`) fall back to the base language
  (`pt`, `zh`); any other language uses English.
- To look at the builder page in another language, add `?lang=` to its address, for example `http://<ip>:3410/?lang=de`.
- The translations are written by hand for this plugin and have not been reviewed by native speakers. Corrections are welcome.

**Adding or fixing a language:** copy `i18n/strings_en.json` to `i18n/strings_<code>.json` (the code Volumio uses; see
`ls /volumio/app/i18n` on the device) and translate the values. Keep the keys and the `{placeholders}` (such as `{name}`
or `{error}`) unchanged. Keys without a prefix are used on the Volumio settings page and in notifications, keys starting with
`W_` and `E_` on the builder page. On the settings page, don't put double quote characters inside a value (use typographic
quotes such as « » or „ “ instead).

## How it works

1. The genre list is read with `list genre`; if that fails, from Volumio's own Browse -> Genres list, then by scanning the
   tracks. Track counts come from `count ... group genre` when MPD supports it.
2. Each included genre is fetched from MPD with its own simple filter (older MPD versions only support `AND` in filters, not
   `OR`), in pages of 1,000 tracks, and the results are merged.
3. Excluded genres, the year range and the minimum length are applied to the results.
4. The remaining tracks are shuffled and picked one by one, skipping any track that would break a limit (per artist, per
   album, albums per artist, or the same song twice).
5. If requested, the picked tracks are reordered to avoid the same artist back to back.
6. On **Save**, the list is written to `/data/playlist/<name>` in Volumio's playlist format and, optionally, played.

Artists are identified by *album artist* when set (so "Artist feat. X" counts as the artist), otherwise by the track artist.
Compilation albums ("Various Artists") use the track artist.

## Limitations and things to verify

- **No login.** The builder page has no password, like Volumio's own web interface: anyone on your local network can open it,
  create or replace playlists and start playback. Don't expose port 3410 to the internet. The page only accepts JSON
  requests from itself, which blocks other websites from controlling it.
- Two Volumio internals are used from memory of the core code: the playlist file format in `/data/playlist` and the
  `playPlaylist` call. If a saved playlist doesn't appear or doesn't play, please report your Volumio version and the log lines
  (`journalctl -u volumio | grep smart_playlist`).
- The **Open playlist builder** button uses Volumio's `openUrl` button type. If it does nothing on your version, use the
  address shown as text above it (the Back button then falls back to the address the browser reports, or to
  `<ip>/plugin/music_service-smart_playlist`).
- `<hostname>.local` addresses depend on mDNS working on your network; the IP address always works.
- The Browse source follows Volumio's documented plugin interface for music services (`handleBrowseUri`, `explodeUri`), but
  it has been tested here only against a simulated Volumio and MPD, not yet on a real device. If the source doesn't
  show up, or a mix doesn't play, send me your Volumio version and the log lines
  (`journalctl -u volumio | grep smart_playlist`). The Browse source has no search; Volumio's search doesn't look into it.
- Needs MPD 0.20 or newer (uses `window` paging, with a fallback without it).
- Genres and years come from your file tags. Untagged files can't be matched by genre or year.
- Translations have not been reviewed by native speakers.
- Volumio itself is translated into more languages than the 20 listed above; those fall back to English.

## Troubleshooting

| Symptom | Check |
|---|---|
| The page doesn't open | Check the address and port on the Volumio settings page. If it says the port is in use, choose another one and save. |
| Genre dropdown replaced by text fields | The plugin couldn't read the genre list (the page shows the MPD error). Typing still works. Press **Test library access** at the bottom of the page and send me the text. |
| "No tracks matched these rules" | Use fewer genres, a wider era, or looser limits. A year limit skips tracks without a year tag. |
| Fewer tracks than requested | The limits are too strict for what matches (for example 1 track per artist with few artists). The preview says how many fit. |
| No **Smart Playlist** under Browse | The plugin must be enabled, and installed as a music service plugin (folder `/data/plugins/music_service/smart_playlist`). If you updated from 2.2.x, see [Updating from 2.2.x](#updating-from-22x). Restart Volumio after copying files. |
| "This mix or playlist is no longer available" | The mix was opened a long time ago (or Volumio restarted), or the playlist was deleted. Open **New mix** again. |
| Saved but doesn't play | Open it under *Playlists* and press play, then send me the log lines. |

## Repository layout

```
smart_playlist/
  index.js          plugin logic and web server
  web/index.html    the playlist builder page (no external dependencies)
  UIConfig.json     Volumio settings page (address, port, buttons)
  config.json       default settings
  volumio-plugin.json / package.json   plugin manifest (type: music_service)
  smart_playlist.png   icon of the Browse source
  test/             tests (npm test)
  install.sh / uninstall.sh
  i18n/strings_*.json   texts in 20 languages (settings page, notifications, builder page)
  docs/             screenshots
```

## License

MIT
