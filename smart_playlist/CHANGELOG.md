# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [2.3.0] - 2026-12-24
### Added
- **Smart Playlist is now a source in Volumio's Browse.** Open it to get a **New mix** built with the rules from the
  playlist builder, with **Play all**, a track list and **Save this mix as a playlist**, and to see and play the **saved
  smart playlists** this plugin made. A mix is only written to disk when you save it.
- The plugin keeps the names of the playlists it saved in `saved.json`, so the Browse list shows only smart playlists.
  Older installs start from the lists they remember (`history.json`, last result).
- Icon for the Browse source (`smart_playlist.png`). New texts in all 20 languages. Tests for the Browse source.
### Changed
- **The plugin type is now `music_service`** (a plugin must be one to have a Browse source). Volumio therefore installs it
  in `/data/plugins/music_service/smart_playlist`, its settings page is `<ip>/plugin/music_service-smart_playlist`, and the
  settings page buttons call `music_service/smart_playlist`. Uninstall 2.2.x first; see the README.
- The manifest asks for the `browse-source` and `playback` permissions.
### Fixed
- The settings page buttons and the Back link of the builder page used the folder `miscellanea` while the manifest said
  `user_interface`. All of them now agree on `music_service`.

## [2.2.2] - 2026-12-18
### Fixed
- The playlist builder address is now also written as plain text in the settings page. On some Volumio versions the
  read-only Address box stayed empty and the "Open playlist builder" button did nothing.

## [2.2.1] - 2026-12-18
### Changed
- Brought the plugin in line with the Volumio plugin SDK: added `volumio-plugin.json`, a `LICENSE` file and tests.
- The plugin no longer uses Volumio's internal playlist manager or album-art plugin. Playing a saved playlist now
  goes through Volumio's REST API on this device, and album art uses Volumio's own `/albumart` address.
- `kew` ships with the plugin and `v-conf` is taken from Volumio. The plugin name in notifications is translated.
- `install.sh` and `uninstall.sh` run with `sh` and stop on the first error. The plugin type is now `user_interface`.
- Playlists are still saved as files in Volumio's playlist folder.

## [2.2.0] - 2026-12-12
### Added
- **Avoid tracks from recent lists.** New setting *Avoid tracks from my recent lists (number of lists)* in the Limits box
  (default 3, 0 = off). The tracks of your last saved lists are remembered and left out of new lists. It is a soft rule:
  fresh tracks are picked first, and tracks from recent lists are only used to fill up a list when there are not enough
  other matching tracks, so a narrow selection still gives a full list.
- Only saved lists count (**Save playlist**, **Save & play**, and the Volumio button **Generate again and play**);
  previews and re-rolls are never remembered. Up to the last 20 lists are kept in `history.json`, also across Volumio restarts.
- The preview says how many matching tracks were left out and how many repeats were needed.
- **Forget recent lists** link to clear the memory.
- New texts in all 20 languages.

## [2.1.1] - 2026-12-12
### Fixed
- The playlist name field only suggested playlists that matched the text already typed (the browser's built-in suggestion
  list), so with a new name in the field the saved playlists were not visible, and its arrow was almost invisible on the dark
  page. It is now a real dropdown with a visible ▾ button that always lists **all** saved playlists, with the number of
  playlists at the top.
- The list is read again every time it is opened, so playlists made or removed elsewhere in Volumio appear without reloading
  the page. Volumio's own playlist list is used as a second source.
### Changed
- Typing a name narrows the list; the list opens inline (pushing the content down) instead of floating over the Replace tick
  box and the buttons, hides itself when the typed name exactly matches a playlist, and works with the keyboard (arrow keys,
  Enter, Escape).
- New texts (list heading, empty state, arrow label) in all 20 languages.

## [2.1.0] - 2026-12-12
### Added
- **All text in 20 languages** (cs, de, en, es, fr, hr, hu, it, ja, ko, nl, pl, pt, ru, sl, sv, tr, uk, vi, zh): the Volumio
  settings page, the notifications and the whole playlist builder page, including hints, the preview, messages and error
  texts. The builder page follows Volumio's language; `?lang=<code>` overrides it. Region codes such as `pt_BR` or `zh-TW`
  fall back to the base language, anything else to English.
- **Back to Volumio button** on the builder page. It returns to the plugin's settings page in Volumio
  (`<ip>[:port]/plugin/miscellanea-smart_playlist`). The **Open playlist builder** button passes the address of that page
  along as `?back=`; if it is missing, the address the browser says it came from is used; otherwise the plugin works the
  address out itself (port 80 when something answers there, otherwise 3000). Only addresses on the same device are accepted.
### Changed
- Errors returned by the plugin carry a code (busy, expired, not found) so the page can show them in your language.
- The hint under the genre dropdown no longer uses bold words, so it can be translated as plain text.

## [2.0.0] - 2026-12-12
### Added
- **Playlist builder page.** The plugin now serves its own web page (default port 3410) with the controls, because Volumio's
  settings pages have no multi-select. It has:
  - a **genre dropdown with checkboxes**: every genre of the library with its track count, a search box, and separate
    **Include** and **Exclude** boxes per genre (ticking one clears the other), plus chips that summarise the choice;
  - era buttons (1950s to 2020s) next to the from/to years;
  - limits per artist, per album and albums per artist, minimum track length and "no same artist back to back";
  - a **name field that suggests your existing playlists**, with a **Replace** tick box that only appears when the name
    already exists;
  - a **preview of the tracks** before anything is written, with **Save playlist**, **Save & play** and **Re-roll**.
- The settings page shows the address of the builder and an **Open playlist builder** button, and the port can be changed.
- Security: the page's JSON API refuses requests without a JSON content type or from another origin, and playlist names
  can't contain path characters.

### Changed
- The Volumio settings page is now only a launcher (address, port, last result, **Generate again and play**, **Play last
  playlist**, **Test library access**). The genre switches/dropdowns, the rule fields and the several save buttons of
  1.1 to 1.5 are gone from it; all rules live on the builder page. Rules saved by earlier versions are kept.
- Nothing is saved until you press Save on the builder page. A playlist is only replaced when you tick Replace;
  otherwise a number is added to the name.
- **Generate again and play** refreshes the last saved playlist instead of creating copies.

## [1.5.0] - 2026-12-12
### Changed
- Genres are chosen with one switch per genre (with its track count) instead of several single-choice dropdowns. Volumio's
  settings page has no multi-select element, and a list of switches is the closest thing to checkboxes.
- Excluded genres use a second list of switches that is shown while the new **Exclude genres** switch is on; while it is
  off, exclusions are ignored. An exclude list saved by an older version is kept active automatically.
- At most the 300 biggest genres are listed, to keep the page usable on very large libraries.
- If the genre list can't be read, the page still falls back to the typed text fields.

## [1.4.0] - 2026-12-12
### Changed
- Genres are chosen from dropdowns again: **Include genre 1...6** and **Exclude genre 1...3**, each listing every genre in
  the library with its track count. A spare dropdown is added when all are filled. The long one-line genre list is gone.
- If the genre list can't be read, the page falls back to the comma-separated text fields from 1.3.x and shows why.

## [1.3.1] - 2026-12-12
### Changed
- All settings are now in one block with a single **Save & generate playlist** button, instead of three blocks that each
  had their own save button (a Volumio save button only sends the fields of its own block). The second block, Last
  result, only holds the result line and action buttons.
- Strings used on the settings page no longer contain double quotes, so they can't break the page definition.

## [1.3.0] - 2026-12-12
### Changed
- Back to typed genres: **Genres (include)** and **Genres (exclude)** are comma-separated text fields again (the dropdown
  and switch variants of 1.1.0 and 1.2.0 are removed). The **Exclude genres** switch is gone; the exclude field is always
  applied when it has content.
- All genres in the library are shown as one comma-separated line (with track counts) above the fields.
### Added
- The genre line is also read from Volumio's own Browse -> Genres list when MPD's `list genre` doesn't answer.
- If this MPD rejects paged searches (`window`), the search is retried without paging.

## [1.2.0] - 2026-12-12
### Changed
- Genres are now chosen from dropdowns ("Genre 1", "Genre 2", ...), each listing every genre in the library with its
  track count, instead of one switch per genre. Exclusions use a second set of dropdowns.
### Fixed
- The genre list could come up empty (showing only previously saved genres) when the track-count query was not
  supported or returned nothing. Genres are now read with `list genre`, falling back to scanning the tracks, and counts
  are optional. Failures are logged and shown on the page instead of being hidden.
- "All genres" now falls back to fetching genre by genre if the broad query returns nothing.
### Added
- **Test library access** button: reports the MPD version and the result of a genre listing, a genre count and sample
  searches, as a notification and in the log.

## [1.1.0] - 2026-12-12
### Fixed
- Saving failed on devices with an older MPD with `Could not read the music library: ACK [2@0] {search} 'AND' expected`.
  Selecting several genres produced a filter with `OR`, which older MPD versions don't support. Each genre is now
  queried separately and the results are merged; excluded genres are applied by the plugin itself, so only plain
  filters are sent to MPD.
### Changed
- Genres are chosen from a list of switches built from your library, with the track count per genre, instead of typing
  names. Excluded genres use a second list that appears when **Exclude genres** is switched on.
- The playlist name is now a dropdown listing **New playlist** and all existing playlists, with a name field for new
  ones. An existing playlist is only replaced when picked from the list; a new name that already exists gets a number
  added. After generating, the dropdown selects the new playlist so **Generate again** refreshes it.
- The settings page is split into Genres, Era and limits, Playlist and Last result, each with its own save button.
- Genre lists are stored as JSON. Comma-separated text from 1.0.0 is still understood.

## [1.0.0] - 2026-12-12
### Added
- Initial release.
- Generate a playlist from the MPD library with rules for included/excluded genres, release year range (era),
  max tracks per artist, max tracks per album and max albums per artist.
- Options for playlist length, minimum track length, loose genre matching, preferring the original release year and
  avoiding the same artist back to back.
- Saves the result as a Volumio playlist and can start playback immediately.
- Settings page shows the genres found in the library and a summary of the last generated playlist, with
  **Generate again** and **Play playlist** buttons.
