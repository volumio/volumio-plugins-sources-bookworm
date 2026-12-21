# Media Tag Manager for Volumio

Browse music on **USB** and **NAS** storage and edit metadata from a web page on your Volumio device.

- Folder browser for `/mnt/NAS` and `/media` (configurable)
- Edit title, artist, album, album artist, composer, genre, date, track, disc and comment
- Multi-select: change one field on a whole album, mixed values are shown as "different values"
- Cover art: show, replace and remove (MP3, FLAC, M4A)
- Batch tools with a **preview before anything is written**: trim whitespace, number tracks, find and replace, file name to tags, tags to file name
- **Undo** for the last 30 changes (tags and renames; cover art is not restored)
- **MusicBrainz lookup**: find an album online and tag all selected tracks (matched by title, then track number, then order), with a preview first; optional cover from the Cover Art Archive. Single-track lookup fills the form for you to check.
- **The list scrolls in its own frame**: the folder buttons and the info bar stay put, and the list has its own vertical and horizontal scrollbar at the edge of the visible frame (no need to scroll to the end of a long list to reach the horizontal bar). With very many sub-folders, the folder buttons scroll in their own small area so the list always keeps its room.
- **Resizable columns**: drag the edge of a column header (or use the arrow keys, Shift for bigger steps), double-click to reset one column, "Reset columns" for all. Widths are stored on the device (`prefs.json` next to the plugin's configuration), so they survive a reboot and are the same in every browser.
- **Automatic read-write**: read-only NAS and USB drives are switched to read-write while you edit and back afterwards (see below)
- **Load everything in a folder**: next to every folder is a **⤓** button, and every folder view has **⤓ Load everything in this folder**. The overview then shows all tracks in that folder and in all folders below it (for example everything by AC-DC), with a **Folder** column that tells the albums apart. The tracks are listed at once and their tags are loaded in batches of 100 with a progress bar and a **Stop loading** button. At most 5000 tracks are shown; open a subfolder to see the rest. Hidden folders and linked folders are skipped. After saving, only the selected tracks are read again. **Only this folder** goes back to the normal view.
  Every album in the tree has its own **header row**: tick its checkbox to add or remove the whole album from the selection (ticking several albums adds them up), click the album name to select only that album (Ctrl/Cmd-click adds it), and use the arrow to hide or show its tracks (**Collapse all** / **Expand all** in the bar above the list). The header shows how many tracks the album has and how many are selected.
- **More lookup sources**: MusicBrainz stays the default; **Deezer** (no account) and **Discogs** (free token) can be chosen in the lookup panel. Same album matching, preview and cover options for all of them.
- Optional read-only mode
- Asks Volumio (MPD) to refresh its library after changes

Editable formats: MP3, FLAC, Ogg Vorbis/Opus, M4A/MP4. Other formats (WAV, DSF, WMA, ...) are listed and read but not edited.

## How it works

`index.js` follows Volumio plugin API 1 (kew promises, everything started in `onStart`, undone in `onStop`).
It runs a small HTTP server (default port **6543**) serving the web UI in `web/` and a JSON API.
Tags are read and written in place by `tagtool.py`, which uses `python3-mutagen` (installed by `install.sh`).

Open `http://<volumio-ip>:6543` after enabling the plugin. The settings page shows the exact address.

## Install (classic Volumio plugin, no SDK)

Work on a copy, and leave the folder before installing, because the installer replaces files:

```
cp -r ~/media_tag_manager_classic ~/mtm_install
cd ~/mtm_install
volumio plugin install
cd ~
```

Then enable *Media Tag Manager* under Plugins > Installed plugins.
Logs: `journalctl -u volumio -n 100 --no-pager | grep -i media_tag`

## Read-only drives: the plugin switches them to read-write for you

Volumio mounts network drives read-only by default, so writing tags would fail (`[Errno 30] Read-only file system`). The plugin handles this itself:

- When you save, rename or undo on a read-only drive, the plugin switches that drive to **read-write**: `mount -o remount,rw <mount point>` (this also works for USB drives).
- If a **network share** refuses the remount, the plugin falls back to a **second read-write mount** at `/mnt/tagmanager/<name>`, using the user name from the existing mount and the password from Volumio's own settings (`/data/configuration/system_controller/networkfs/config.json`; a temporary 0600 credentials file, deleted right after mounting). Files are then read and written through that path; the page still shows the usual paths.
- The drive is switched **back to read-only** (or the second mount is unmounted) after the idle time set in the plugin settings (default 5 minutes without changes, `0` = never by itself), with the **Back to read-only** button in the page header, when the plugin is stopped or restarted, and when Volumio **shuts down or reboots** (the plugin does `sync` first). Anything left over after a crash is undone the next time the plugin starts.
- Settings: **Switch read-only drives to read-write while editing** (on by default; when off, the page shows a **Switch to read-write now** button instead) and **Back to read-only after (minutes)**.
- Only real drives inside your configured music folders are touched (types cifs, nfs, ext4, ntfs, exfat, vfat, ...), never `/` or system mounts. Nothing is run through a shell, and the page can only name a folder: the mount point comes from the system's own mount table.
- The commands run through `sudo -n` (Volumio's `volumio` user normally may do that). If switching fails, the message says why, and the manual alternative stays available: set `rw` instead of `ro` in the drive's options under Volumio > Settings > Sources.

## Security notes

- The web interface has **no login**. Anyone on your LAN who can reach the port can edit your tags, and can make the plugin switch your drives to read-write (turn off automatic switching in the settings if you do not want that). Use read-only mode, or do not expose the port beyond a trusted network.
- All paths are checked against the configured folders, including after symlinks are resolved.
- Requests that change anything need a custom header and a JSON body, and requests whose Host header is a public DNS name are refused (DNS-rebinding protection).
- Tags are written directly into your files. Take a backup of important libraries first. Undo restores previous tag values, not a byte-for-byte copy.

## Known points to verify on a device

- **Volumio's own library after a change.** When you save tags, rename files or undo a rename, the plugin waits 8 seconds for more changes and then tells MPD (Volumio's music database) to update only the folders that changed: `update "NAS/QNAP/D/Depeche Mode"`. MPD notices changed files by their modified time, so it reads only those, and Volumio's library refreshes by itself. The folder names MPD uses (`NAS`, `USB`, `INTERNAL`) are taken from the links in MPD's music folder (read from `/etc/mpd.conf`), so they follow your setup. Changes in more than 8 folders become one update of their common parent folder (MPD only queues 16 updates), and a file that MPD does not know about becomes a plain `update`, which still only reads what changed. If MPD cannot be reached, Volumio is asked for the same incremental update. **The forced rescan** (`rescanDb`, which reads every file of the library again) is only used by the "Rescan library" buttons. Switch the whole thing off with *Update the Volumio music library after changes* in the settings.
- Volumio normally mounts USB drives under `/mnt/USB`. If your drives only appear under `/media`, the default folders work; otherwise add the real path in the plugin settings.

## Online lookup

MusicBrainz searches are made by the Volumio device itself (it needs internet access). MusicBrainz limits every client to about one request per second, and it also has a limit across all its users, so it sometimes answers "busy" even when you did nothing wrong. The plugin handles that for you:

- it waits as long as MusicBrainz asks (the `Retry-After` header) and tries again by itself, up to four times, so you normally never see the message;
- the same search is remembered for ten minutes and is never sent twice at once, and the search buttons lock while a search runs;
- the setting **MusicBrainz contact (optional)** puts your own email address or web page into the User-Agent, as MusicBrainz asks of every application. It is sent to MusicBrainz only, in that header, and it helps when the service is busy;
- if MusicBrainz is still busy after the fourth try, the message says so; wait a minute and search again.

There is no way around the limit, and there should not be: faking the User-Agent or rotating addresses breaks MusicBrainz's terms and gets an address blocked. Nothing is sent except the artist/album/title text you search for.

## Other lookup sources: Deezer and Discogs

In the lookup panel the **Source** list offers more than MusicBrainz. MusicBrainz remains the default; the choice is remembered in the browser.

| Source | Account | Limit | Best for |
| --- | --- | --- | --- |
| MusicBrainz | none | about 1 request/second, plus a limit across all users | The best structured data; open database |
| Deezer | none (on by default, switch it off in the settings) | about 50 requests per 5 seconds | Mainstream releases; large cover |
| Discogs | free token (plugin settings, "Discogs access token") | 60 requests/minute with a token | Exact CD and vinyl releases, deluxe editions, genre and style |

- Create the Discogs token on discogs.com under Settings > Developers > Generate new token. It is stored on this device (in the plugin's `config.json`), only sent to Discogs, and never shown by the tag manager's pages. Discogs also requires the token to download covers.
- All sources are turned into the same album format, so matching (by title, then track and disc number, then order), the green preview and the cover option work the same. Vinyl sides (A1, B2, ...) become disc and track numbers; Discogs' "(2)" name suffixes are removed; Discogs genre and style are used as genre.
- Searches wait and retry when a source is busy. If a search fails, buttons offer the other sources ("Search Deezer instead").
- A cover that cannot be downloaded never stops the tags from being written; you get a message instead.
- "Look up a single track" uses MusicBrainz only.
- Deezer and Discogs data is written the way those services spell it (for example title versions or artist names), so look at the preview first.

## Translations

The settings page of the plugin is translated in 21 languages (`i18n/strings_<code>.json`): Czech `cs`, Danish `da`, German `de`, Spanish `es`, Finnish `fi`, French `fr`, Hungarian `hu`, Italian `it`, Japanese `ja`, Korean `ko`, Norwegian Bokmål `nb`, Dutch `nl`, Polish `pl`, Portuguese `pt`, Brazilian Portuguese `pt_BR`, Russian `ru`, Swedish `sv`, Turkish `tr`, Ukrainian `uk`, Simplified Chinese `zh_CN` and Traditional Chinese `zh_TW`. Volumio shows the file for the language you chose in Volumio; anything missing falls back to English.

To add or correct a language: copy `i18n/strings_en.json` to `i18n/strings_<code>.json`, translate the values (not the keys), keep names such as Volumio, MusicBrainz, Deezer, Discogs, `User-Agent`, paths and examples as they are, and run `npm test`: it checks that every key is there. The translations were written without a native review, so corrections are welcome. If Volumio uses a different code for a language than the file name (for example `no` instead of `nb`), rename the file.

The tag manager page itself (the web page on port 6543) is in English.

## File name patterns: Tags → file name and File name → tags

Both tools have a **Ready-made patterns** dropdown. For *Tags → file name* every entry shows what it would give for the first selected track (for example `03 - Hells Bells   (%tracknumber - %title)`), and a line under the field shows the full example, with the extension, for that track as you type. **Add a tag** puts a placeholder (`%title`, `%artist`, `%album`, `%albumartist`, `%tracknumber`, `%discnumber`, `%date`, `%genre`, `%composer`, `%comment`; for *File name → tags* also `%ignore`) where the cursor is.

**Disc and track numbers in one number.** Names like `0101 - Artist - Title.flac` (disc 01, track 01) are read with `%discnumber%tracknumber - %artist - %title`: when the two follow each other directly, the track number gets the last two digits and the disc number the digits before them (1 to 4 digits: `0101` is disc 01 track 01, `212` is disc 2 track 12, `1005` is disc 10 track 05). To choose the number of digits yourself add `:N` (1 to 9) to a number: `%discnumber:1%tracknumber:3` reads `1101` as disc 1, track 101. The digits are kept as they are in the name (`01` stays `01`). A number with a width must have exactly that many digits, otherwise the track is skipped in the preview. For *Tags → file name* `:N` is the number of digits the number is padded to (`%tracknumber:3` gives `007`; the default is 2).

What you choose is kept: the two patterns and the tool boxes you left open are stored on the device with the column widths (`prefs.json` next to the plugin's settings, with a copy in the browser), so they survive a reboot and are the same in every browser. An empty pattern goes back to the default, `%tracknumber - %title`.

## Library check (the SQLite index)

The **Library check** button in the page opens a database of all music files below your music folders and a set of checks on it. The database is one file, `library.db`, next to the plugin's settings (`/data/configuration/user_interface/media_tag_manager/`). It is made with Python's own `sqlite3` module, so nothing extra is installed. It is only a copy of what is in the files: you can delete it and scan again at any time.

**Scanning.** The first scan reads every file once (slow on a big NAS, it runs in the background at low priority and can be stopped). Later scans only read files that are new or changed and forget files that are gone. A drive that is not mounted (or empty) never wipes what the index knows, and music folders you remove from the settings are forgotten. When you save tags, rename files or undo a change in this plugin, the index updates those files by itself, so no rescan is needed. The setting *Check for changed files after the plugin starts* also scans one minute after start-up, for files changed in other ways.

**The checks**

| Group | Check | What it finds |
| --- | --- | --- |
| Track titles | Possible wrong track titles | empty, equal to the file name, starting with the track number or the artist, ending in `.mp3`, placeholders ("Track 01"), underscores, web addresses, extra spaces. Soft hints (ALL CAPS, title not in the file name) can be picked as a reason. |
| Track titles | Same title twice in one folder | two tracks of one disc with the same title |
| Tag encoding | Tags with encoding problems | garbled accents ("CafÃ©"), replacement characters, control characters, a question mark inside a word, accents lost compared with the file name, ID3 text stored as Latin-1 with accents, and MP3 files with only the old ID3v1 tag |
| Missing tags | artist, album artist, album, title, track number, year, genre | tracks where that tag is empty |
| Albums | Albums with missing tracks | gaps (1, 2, 4), fewer tracks than the total in the tag (`7/12`), a number used twice. Albums are folder + album name + disc. Without a total only gaps inside the album are reported (and a missing first track when the album starts at 2 or 3). |
| Albums | Album names that may have typos | an album name that looks like another name of the same artist or in the same folder ("Abbey Raod", "Dark Side Of The Moon"). Editions, numbers and Roman numerals ("Greatest Hits 2", "Volume II", "(Deluxe Edition)") are left out. It finds inconsistent spellings, not a misspelling that is the same on every track. Artists with more than 250 album names (Various Artists) are skipped. |
| Covers | Tracks without a cover in the tags | MP3, FLAC, M4A and Ogg/Opus files with no embedded picture |
| Cover images in the folders | no image Volumio can use; image under another name; image too big; cover in the tags but no folder image; folder image but no cover in the tags | see below |

**Folder images as Volumio looks for them.** Volumio looks in the album folder for these exact, case sensitive names: `coverart.jpg`, `albumart.jpg`, `coverart.png`, `albumart.png`, and `cover`, `Cover`, `folder`, `Folder` with `.jpg`, `.png`, `.JPG` or `.PNG`. So `front.jpg`, `album.jpg`, `COVER.jpg` and `cover.jpeg` are not found. On drives that ignore the case of names (USB sticks, many NAS shares) the check ignores it too. The list comes from Volumio's album art code as quoted on the Volumio community forum. Forum posts disagree on how big a folder image may be (about 1 MB on older versions, 5 MB on newer ones; the check lets you pick) and on whether Volumio reads covers embedded in the tags (its help says it does not, so a cover in the tags alone shows nothing there).

**Kept after a restart.** The index is one file, `library.db`, in the plugin's data folder on the device (`/data/configuration/user_interface/media_tag_manager/`), next to the other saved settings. The Library check shows where it is and how big it is, the last five scans, and opens the check you used last. When the plugin starts, the log has one line with what the index holds: `journalctl -u volumio -n 200 --no-pager | grep "Library index"` (it says "no file yet" when the file is not there). If something goes wrong when the page loads the index, the page says what, instead of showing an empty index. After a scan or a stop, everything is written into that one file, and a scan that was cut off (a power failure, a restart) carries on where it was instead of starting over.

**Folders that are not music.** The scan skips the recycle bins, snapshots and thumbnail or transcode folders that NAS systems keep next to your music (`@Recycle`, `@Recently-Snapshot`, `@Transcode` and `@eaDir`, `#recycle`, `#snapshot`, `$RECYCLE.BIN`, and folders that start with a dot). Files of such a folder that were indexed by an earlier version are removed from the index by the next scan.

**Speed.** On a network share most of the time of a scan is spent waiting for the NAS, so the scan reads 6 files at the same time. After a scan the page shows where the time went ("finding the files 40 seconds, reading the tags 6 minutes, 6 at a time"). Later scans only read new and changed files, so they are much faster than the first one. The number of files read at once can be changed with the environment variable `MTM_SCAN_THREADS` (1 to 16) of the process that runs Volumio; there is no setting for it yet.

**If a scan stops.** A scan never ends silently any more. Files or folders whose names are not valid UTF-8 (old NAS files) are skipped and counted in the "last scan" line. A file that takes longer than two minutes to read is skipped and marked unreadable. One file that cannot be read or stored does not end the scan. If something unexpected goes wrong, the page says *The last scan failed* with the reason, and the log has the details: `journalctl -u volumio -n 200 --no-pager | grep -i media_tag`. While a scan runs the page shows the file it is on, and warns when there has been no progress for a minute and a half.

**Excluding results that are fine.** Every result has an **Exclude…** menu: *This track*, *This album (the folder)* or *This folder and everything below it* (for folder and album results: the folder, or the folder and everything below it). By default this only counts for the check you are looking at; tick *Exclude from all checks* first to leave it out of every check. Excluded results disappear from the list, the totals and the counts next to the checks, also in later runs, after a rescan (also *Read everything again*) and after a restart: they are stored in `library.db`. A track that you rename in this plugin keeps its exclusion. **Excluded items** (button at the top) lists everything that is excluded, with **Include again** for one item and **Reset all exclusions** to start over. An exclusion on a path that no longer exists simply matches nothing.

**Fixing extra spaces in titles.** In the check *Possible wrong track titles* the button **Fix extra spaces in titles…** removes the extra spaces from the title tag of all tracks that have them (at the start, at the end, or two or more in a row). It first says how many titles it will change and shows examples with the extra spaces marked (`·`), and asks for confirmation. Only the **title tag** changes: **file names are not touched**, a file called `01 Dreams  (live).flac` keeps its name. It uses the normal save: read-only drives are switched to read-write, the index and Volumio's library are updated, and **Undo last change** puts all the old titles back in one step, with their spaces exactly as they were. Titles you excluded from the check are left alone. At most 2,000 titles are fixed per click; press it again for the rest.

**Working with the results.** Click a result to open its folder. For checks that list tracks, *Show these tracks in the list* puts them (from all folders, up to 5000) in the main list, where you select and edit them like any others; *Run the check again* drops the ones you fixed.

**Not verified here.** The tag values themselves come from `python3-mutagen` through `tagtool.py`; the tests use a stand-in for it, so please try a real scan on your device. The title, encoding and typo checks are heuristics and will show some false alarms. How long a first scan takes on a real NAS is unknown.

## Look and theme

The tag manager is its own web page, so it cannot inherit Volumio's styles directly. Instead it has one look for each Volumio web interface:

- **Manifest**: mid grey, rounded panels, accent `#68c28d`
- **Contemporary**: near-black, very round corners, accent `#54c688`
- **Classic**: black, green outlined inputs, accent `#54c688`
- **Nova**: warm near-black, a darker side panel, big rounded cards, accent `#51b289`. The dark colours are measured from a screenshot of Nova's dark theme; the light colours are an approximation. Like Nova's "System" setting, the look follows the device's light or dark mode.
- **Light** and **Follow browser / device** are extra options.

In the plugin settings, **Follow Volumio** (default) finds the active interface in this order:

1. `/data/active_volumio_ui`, where Volumio records the interface it serves (`uiName`: `manifest`, `contemporary`, `classic` or `nova`).
2. Volumio's own web server: the plugin loads its start page (`127.0.0.1:3000`, then port 80 and this device's address) and recognises the style sheet.
3. The UI layout stored in Volumio's Appearance settings.
4. The flag files in `/data` (`manifestUI`, `volumio2ui`, `disableManifestUI`), and finally Manifest.

The top of the tag manager page shows which look is used and how it was found (hover for details), and the page re-checks when you return to the tab. You can also pick a look by hand and override the accent colour (empty = the colour of the look).

Troubleshooting: `cat /data/active_volumio_ui` and `curl -s http://localhost:6543/api/theme`.

## Opening the tag manager from Volumio

The plugin settings page has an **Open the tag manager in a new tab** button.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for what changed in every version.
