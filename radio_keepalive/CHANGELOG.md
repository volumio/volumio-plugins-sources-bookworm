# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [1.0.13] - 2026-12-18
### Fixed
- The settings page did not save and the Refresh button did nothing: they called the plugin as `miscellanea/radio_keepalive`,
  but since 1.0.11 its type is `system_controller`. They now use `system_controller/radio_keepalive`. A test checks this.
- Settings saved by an older version are in the old folder and are not carried over: enter them again.

## [1.0.12] - 2026-12-18
### Changed
- The plugin no longer replaces Volumio's stop, pause, toggle and queue methods, as the plugin SDK requires. A stop
  now counts as a network drop only when MPD reports a stream error or the connection check saw the network down in
  the last 60 seconds. A pause is never a drop.
- Resuming goes through `executeOnPlugin` (MPD `play`, then `clearAddPlayTrack` of the station's own plugin) instead
  of `volumioPlay` and `replaceAndPlay`; the Refresh button builds the settings page itself.
- Recovery is cancelled if you pause, or switch to another station, while it is waiting.
### Added
- Tests for the stop classification, and tests that fail if the code replaces a Volumio method or calls one the SDK
  does not allow.

## [1.0.11] - 2026-12-18
### Changed
- Brought the plugin in line with the Volumio plugin SDK: added `volumio-plugin.json`, a `LICENSE` file and real tests.
- `install.sh` and `uninstall.sh` now run with `sh` and stop on the first error.
- `kew` ships with the plugin; `v-conf` is taken from Volumio instead of being bundled.
- The plugin name and the units in the status rows ("min", "s") are now translated; the unused `console.log` fallback is gone.
- Plugin type is now `system_controller`.

## [1.0.10] - 2026-12-12
### Added
- Restarts triggered by the stall watchdog (frozen audio while Volumio still says "playing") are now counted and
  shown in a new status row "Frozen-audio restarts", and included in the Refresh notification. Previously they were
  only written to the log, so they never appeared on the status page.
- Counters now persist across Volumio restarts (`stats.json`).
- Persistent event history with timestamps (`events.log`, last 300 lines) in the plugin's configuration folder,
  independent of the system journal, which rotates quickly on Volumio.

## [1.0.9] - 2026-12-12
### Fixed
- Drop counter undercounted: a station that dropped again while a recovery was still running (or within 15 s of a
  resume) was never counted. Every unexpected stop is now counted.
### Added
- Status rows "Last drop detected" and "Stops ignored (user action)", so a stop that was deliberately not resumed
  is visible.
- The **Refresh** button now always shows the current numbers as a notification, even if the page itself cannot be
  redrawn by the Volumio UI.
- The log now names the command that made a stop count as a user action, and logs repeated drops during a recovery.

## [1.0.8] - 2026-12-11
### Added
- Status summary as plain text under the "Live Status" heading, as a fallback when the UI does not render values
  in the read-only boxes.
- Plugin version is written to the log on start (`Monitoring started v1.0.8`).

## [1.0.7] - 2026-12-11
### Added
- "Live Status" block at the top of the settings page: playback state, network reachability, connected time,
  estimated lag, drop / auto-resume counters and last auto-resume time, plus a **Refresh** button.
- Translations for the status block in all 20 languages.

## [1.0.6] - 2026-12-11
### Removed
- "Resync when behind live" and "Scheduled reconnect" options. Reconnecting a healthy stream caused a 10-15 second
  silent gap, which was not acceptable.
### Changed
- The estimated lag is now passive: it is only logged (every 10 minutes) and shown in the status block, and never
  interrupts playback.

## [1.0.5] - 2026-12-11
### Added
- Estimated lag behind live (wall-clock time minus audio actually played).
- Optional resync-to-live and scheduled reconnect (both removed again in 1.0.6).

## [1.0.4] - 2026-12-11
### Added
- Translations for the settings page and notifications in 20 languages: en, de, fr, it, es, pt, nl, ru, pl, ja,
  ko, zh, tr, cs, hr, sv, uk, hu, vi, sl. Other languages fall back to English.

## [1.0.3] - 2026-12-11
### Added
- Help text for every setting.

## [1.0.2] - 2026-12-11
### Changed
- The connectivity check now probes the radio station's own server by default (host and port taken from the stream
  URL) instead of 1.1.1.1. A custom host can still be configured.
- Existing installs with the old default (`1.1.1.1:443`) are migrated automatically.

## [1.0.1] - 2026-12-11
### Fixed
- Plugin failed to load with `Cannot find module 'kew'`. The plugin now falls back to the copies shipped with
  Volumio core in `/volumio/node_modules`, and declares `kew` and `v-conf` as dependencies.

## [1.0.0] - 2026-12-11
### Added
- Initial release: detects a web radio that stopped unexpectedly, waits for connectivity and resumes playback with
  exponential back-off.
- User stop/pause/clear-queue actions are recognised and never overridden.
- Optional stall watchdog (MPD elapsed time frozen while "playing").
- Settings page with enable switch, check host/port/interval, retry delay, attempt limit and watchdog options.
