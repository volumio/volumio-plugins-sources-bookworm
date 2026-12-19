# Changelog

All notable changes to **Media Tag Manager for Volumio** are listed here, newest first.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the version numbers follow [Semantic Versioning](https://semver.org/).

Versions before 0.9.0 were development builds and are not listed (this includes an earlier variant built on the Volumio plugin SDK, which was dropped in favour of the classic plugin).

## [1.0.0] - 2026-12-19

Major release: the plugin id is `media_tag_manager`, as in 0.13.1. Read *Upgrading* if an older copy is installed.

### Fixed
- **A rejected save no longer changes anything.** The MusicBrainz contact was written before the Discogs token was checked, so a save that ended in an error could still change one value. Every field is now checked first, and values are written only when all of them pass.

### Added
- A test that fails when the plugin id in the manifest, `package.json`, the log prefix and the settings page endpoints (Save and rescan) differ. Volumio drops a call to an unknown plugin name without any message, so a mismatch shows as a Save button that does nothing.

### Upgrading
- Versions up to 0.13.0 were installed as `media_tags_manager` (with an "s"). That copy's settings page sends Save to `media_tag_manager`, so **Save does nothing there**. Uninstall the old copy in Settings → Plugins, then install this version. Settings are not carried over: they live in `/data/configuration/user_interface/media_tags_manager/`, and this version uses `/data/configuration/user_interface/media_tag_manager/`.

## [0.13.1] - 2026-12-18

### Changed
- Brought the plugin in line with the Volumio plugin SDK: added `volumio-plugin.json` and load `v-conf` from Volumio by its fixed path.
- Tests: three timer tests now also run on Node 20.5, and two theme tests no longer read the real `/data/active_volumio_ui` of the device they run on.

## [0.13.0] - 2026-12-07

### Added
- **Fix extra spaces in titles** in the Library check (check *Possible wrong track titles*): one button removes the extra spaces (at the start, at the end, or two in a row) from the title tag of all tracks that have them. It shows how many titles will change and some examples, asks for confirmation, and only changes the title tag: **file names are not touched**. Titles excluded from the check are left alone, at most 2,000 titles are fixed per click, and it is one step for **Undo last change**.

### Fixed
- **Undo** now puts back exactly what was there. It used to trim spaces at the start and the end of the values it restored, so an undone title could differ from the original.

## [0.12.1] - 2026-12-07

### Fixed
- **File name → tags** split a disc and a track number that are written together wrongly: with `%discnumber%tracknumber` the name `0101 - Artist - Title` gave disc `0` and track `101`. Now the track number gets the last two digits and the disc number the digits before them, so `0101` is disc 01, track 01, `0201` is disc 02, track 01, and the disc number can have 1 to 4 digits.

### Added
- A number of digits can be given for disc and track numbers: `%discnumber:1%tracknumber:3` reads `1101` as disc 1, track 101. For *Tags → file name*, `%tracknumber:3` pads to three digits (`007`).
- Ready-made patterns for names like `0101 - Title` in both file name tools.
- A number that is directly followed by another tag (`%tracknumber%title`, for `01Song`) now takes the digits as the number.

## [0.12.0] - 2026-12-07

### Changed
- **After a save, Volumio's music library is no longer rescanned completely.** Saving tags, renaming files and undoing a rename now tell MPD to update only the folders that changed (`update "NAS/QNAP/D/Depeche Mode"`), so only the changed files are read. Before, the plugin asked Volumio for `rescanDb`, which reads every file of the library again: on a library of tens of thousands of tracks on a NAS that took very long and loaded the device after every batch of changes.
  - The MPD folder names (`NAS`, `USB`, `INTERNAL`) are taken from MPD's own music folder, so they follow your setup.
  - Changes in more than 8 folders are sent as one update of their common parent folder, because MPD only queues 16 updates.
  - If MPD cannot be reached, Volumio is asked for an incremental update of everything that changed, never for the forced rescan.
  - The "Rescan library" buttons still do the full rescan on request.
- The scan skips the recycle bins, snapshot folders and transcode folders that QNAP (`@Recycle`, `@Recently-Snapshot`, `@Transcode`) and Synology (`#snapshot`) keep next to your music. Files from there that an earlier version indexed are removed by the next scan.

### Fixed
- Undoing a rename now also reaches Volumio's music library. Before, only an undone tag change did.

## [0.11.0] - 2026-12-06

### Added
- **Exclude results that are fine.** Every result of the Library check has an **Exclude…** menu: a track, an album (the folder), or a folder and everything below it, for the check you are looking at or (with a tick box) for all checks. Excluded results are left out of the list, the totals and the counts, also in later runs.
- **Excluded items**: a list of everything that is excluded, with **Include again** for one item and **Reset all exclusions** to start over.
- Exclusions are stored in `library.db`, so they stay after a rescan, "Read everything again" and a restart. A track that is renamed in the plugin keeps its exclusion.

### Fixed
- The result tables are laid out properly: the columns share the width of the frame (the first column was cut off at the left), the column headers stay in view while you scroll, and the table scrolls inside its own frame.
- While a scan was running, saving something to the index (an exclusion, or the update after saving tags) could wait for 30 seconds and then fail with "database is locked". The scan now saves what it has read at least every two seconds.

## [0.10.7] - 2026-12-06

### Fixed
- During a long library scan the page kept saying "The page lost contact with the plugin". Every status request started a new process and had to wait for the scan to finish writing its current batch. Now:
  - while a scan runs, the status is answered from memory, without starting a process or touching the database;
  - the status, the checks and the summary no longer wait for a scan that is writing to the database;
  - the page asks for the status one request at a time, instead of every 1.5 seconds regardless of the last answer;
  - it only says it lost contact after 5 missed answers in a row, and then shows the reason of the last failure. The scan itself was never affected.

## [0.10.6] - 2026-12-06

### Added
- The Library check shows where the library index is stored and how big it is, and lists the last five scans, so it is clear what was kept after a restart.
- The Library check opens the check you used last, with its answer straight from the stored index.
- One line in the Volumio log at plugin start says where the library index is and what it holds (`journalctl -u volumio -n 200 --no-pager | grep "Library index"`), or that there is no file yet.

### Changed
- The Library check loads the list of checks, the status and your last view separately. When one of them fails, the page says why (with a "Try again" button) and the rest stays usable, instead of showing an empty index.
- After a scan or a stop, everything is written into the one file `library.db`, with no data left in a separate log file.

### Fixed
- A scan that is cut off (a power failure, a restart) carries on where it was instead of looking like nothing was scanned.

## [0.10.5] - 2026-12-06

### Changed
- The default port of the web interface is now **6543** (it was 3456). Installs where the settings were already saved keep their saved port; change it under *Settings > Plugins > Media Tag Manager > Web interface port*.

## [0.10.4] - 2026-12-06

### Added
- A **Ready-made patterns** dropdown for *Tags → file name* and *File name → tags*. For *Tags → file name* every entry shows what it gives for the first selected track, and a line under the field shows the full example with the extension.
- An **Add a tag** dropdown that puts a placeholder (`%title`, `%artist`, `%album`, `%albumartist`, `%tracknumber`, `%discnumber`, `%date`, `%genre`, `%composer`, `%comment`, and `%ignore` for *File name → tags*) where the cursor is.

### Changed
- The two file name patterns are stored on the device (with the column widths in `prefs.json`, plus a copy in the browser), so they survive a reboot and are the same in every browser.
- The tool boxes of the editor panel stay open or closed the way you left them, also when you select other tracks and after a reboot.

## [0.10.3] - 2026-12-06

### Fixed
- The status line of a running library scan showed "nullnullnullnull" while it was looking for files.

## [0.10.2] - 2026-12-06

### Added
- After a scan the page shows where the time went: finding the files, reading the tags, and how many files were read at the same time.

### Changed
- A much faster library scan: 6 files are read at the same time (set `MTM_SCAN_THREADS`, 1 to 16, to change this). Most of a scan on a network share is waiting for the NAS.
- A file that stalls is given up on without holding up the others.

## [0.10.1] - 2026-12-05

### Fixed
- A library scan stopped silently when it met a file or folder name that is not valid UTF-8 (common on old NAS files). Such names are now skipped and counted in the "last scan" line.
- One file that cannot be read or stored no longer ends a scan.
- A damaged MP3 tag with very many tiny frames can no longer keep a scan busy.

### Added
- A file that takes longer than two minutes to read is skipped and marked unreadable.
- If a scan fails unexpectedly, the page says "The last scan failed" with the reason, and the details are in the log.
- While a scan runs the page shows the file it is on, warns after 90 seconds without progress, and says when it has lost contact with the plugin.

## [0.10.0] - 2026-12-05

### Added
- **Library index**: a SQLite database (`library.db`, made with Python's own `sqlite3`, nothing extra to install) with the tags of all music files below the music folders.
  - The first scan reads every file once, in the background at low priority, and can be stopped. Later scans only read new, changed and removed files.
  - Saving tags, renaming files and undoing a change in the plugin update the index by themselves, so no rescan is needed.
  - A drive that is not mounted, or empty, never wipes what the index knows. Music folders that are removed from the settings are forgotten.
  - Embedded covers and ID3 details are detected with a few seeks only, so a scan of a network share never downloads the pictures.
- **Library check**: a new page with checks on the index.
  - *Track titles*: empty, equal to the file name, starting with the track number or the artist, ending in a file extension, placeholders such as "Track 01", underscores, web addresses, extra spaces, ALL CAPS and "title not in the file name" (soft hints); the same title twice on one disc of a folder.
  - *Tag encoding*: garbled accents ("CafÃ©"), replacement and control characters, a question mark inside a word, accents lost compared with the file name, ID3 text stored as Latin-1 with accents, and MP3 files with only the old ID3v1 tag.
  - *Missing tags*: artist, album artist, album, title, track number, year, genre.
  - *Albums*: albums with missing tracks (gaps, fewer tracks than the total in the track number such as `7/12`, a number used twice), and album names that may have typos (editions, numbers and Roman numerals are left out).
  - *Covers*: tracks without a cover in the tags.
  - *Cover images in the folders*, as Volumio looks for them (exact, case-sensitive names `cover`, `Cover`, `folder`, `Folder` in `.jpg`/`.png`, plus `coverart` and `albumart`): folders without a usable image, images under another name, images that may be too big (1 MB or 5 MB), a cover in the tags but no folder image, and a folder image but no cover in the tags.
  - Click a result to open its folder. For checks that list tracks, **Show these tracks in the list** puts them from all folders in the main list so they can be selected and edited there.
- Setting **Check for changed files after the plugin starts** (off by default).
- New routes `/api/library/status`, `/summary`, `/queries`, `/query`, `/scan` and `/stop`.

### Changed
- A `hidden` element is now always hidden in the web page.

## [0.9.2] - 2026-12-05

### Added
- The settings page is translated into 20 more languages: `nl`, `de`, `fr`, `es`, `it`, `pt`, `pt_BR`, `pl`, `ru`, `uk`, `sv`, `da`, `nb`, `fi`, `hu`, `cs`, `tr`, `ja`, `ko`, `zh_CN`, `zh_TW`. A test keeps all language files in sync with the English one.

## [0.9.1] - 2026-12-05

### Changed
- The file list scrolls inside its own frame, so the horizontal scrollbar is always in view instead of at the end of a long list. The folder buttons scroll in their own small area when there are many, and the list frame is hidden until a folder is open.

## [0.9.0] - 2026-12-05

First full release of the classic plugin (no plugin SDK).

### Added
- A web interface served by the plugin (port 3456 at the time) for browsing music on NAS and USB storage and editing it: title, artist, album, album artist, composer, genre, year/date, track, disc and comment, for one file or many at once ("different values" is shown when files differ). MP3, FLAC, Ogg Vorbis/Opus and M4A/MP4 are editable through `python3-mutagen`; MP3 tags are saved as ID3v2.3.
- Cover art: show, replace and remove.
- Batch tools with a preview in the list itself (green rows with the changes marked, sticky Apply/Cancel): clean up whitespace, number tracks, find and replace (also regular expressions), file name → tags, tags → file name.
- Undo of the last 30 changes (tags and renames).
- Online lookup of albums and single tracks: **MusicBrainz** (retries, caching and pacing that follow its rate limits; your own contact in the User-Agent), **Deezer** (no account) and **Discogs** (with your token), with a source selector and fallbacks when a source is busy.
- Looks that follow the Volumio interface in use: Manifest, Contemporary, Classic and Nova, plus light and browser/device modes and an optional accent colour.
- Automatic read-write switching of drives that Volumio mounts read-only: the drive is switched to read-write when you save and back afterwards (idle timeout, and on stop, shutdown and reboot), with a second read-write mount as a fallback for network shares.
- Loading a whole folder tree with one click (up to 5000 tracks, with progress and a stop button), header rows per album, selecting whole albums, collapse and expand all, and a Folder column.
- Resizable columns, remembered on the device.
- Settings: web interface port, music folders, read-only mode, update of the Volumio music library after changes, switching of read-only drives, idle minutes, look, accent colour, MusicBrainz contact, Deezer on/off and Discogs token; buttons to open the tag manager in a new tab and to rescan the music library.
- Safety: every path is checked to be inside the music folders, changes need a custom header and JSON (so another website cannot trigger them), the Host header is checked, a content security policy is set and request bodies are limited to 16 MB.

[0.13.0]: https://github.com/OWNER/REPO/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/OWNER/REPO/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/OWNER/REPO/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/OWNER/REPO/compare/v0.10.7...v0.11.0
[0.10.7]: https://github.com/OWNER/REPO/compare/v0.10.6...v0.10.7
[0.10.6]: https://github.com/OWNER/REPO/compare/v0.10.5...v0.10.6
[0.10.5]: https://github.com/OWNER/REPO/compare/v0.10.4...v0.10.5
[0.10.4]: https://github.com/OWNER/REPO/compare/v0.10.3...v0.10.4
[0.10.3]: https://github.com/OWNER/REPO/compare/v0.10.2...v0.10.3
[0.10.2]: https://github.com/OWNER/REPO/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/OWNER/REPO/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/OWNER/REPO/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/OWNER/REPO/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/OWNER/REPO/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/OWNER/REPO/releases/tag/v0.9.0
