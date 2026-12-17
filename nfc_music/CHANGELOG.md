# Changelog

## [Unreleased]

## [2.1.0] - first version in the Volumio plugin store
### Added
- Control tags: play/pause, next track, restart/previous track, volume up/down (step size per tag,
  default 5) and a fixed volume (default 20).
- Duplicate scans of the same tag within 1.2 s are ignored.
- The settings page, notifications and error messages are translated: English by default, Dutch
  included. Log messages are in English.

### Changed
- Tags are stored in `/data/configuration/system_hardware/nfc_music/tags.json` and survive plugin updates
  (automatic migration from the old location).
- `install.sh` installs `pcscd`, `libccid` and ACS's own driver `libacsccid1` (only when missing),
  enables `pcscd.socket` and blacklists the kernel `pn533` drivers. The install state is recorded
  root-owned in `/var/lib/nfc_music` (kept across updates, parsed as data, never executed), so
  `uninstall.sh` reverts exactly these changes.
- Editing a tag with an action the settings page does not support no longer silently turns it into an
  album tag; saving is refused and the tag stays unchanged.
- Removed unused dependencies (`fs-extra`, `v-conf`).

### Fixed
- ACR122U not working when it was plugged in before the plugin started (after a reboot): fixed by
  `libacsccid1`. On a fresh install with the reader already plugged in, restart Volumio once.
  The log warns when the ACR122U is still on the generic driver.
- Tracks and albums are matched safely: exact match on title + artist (+ album) first, whole-word
  partial match only as a fallback, and an error instead of a guess when several results remain.
  Works with accents and non-Latin scripts (Cyrillic, Greek, ...); album matching uses the artist.
- Tags with a stored track URI play that exact file again.
- Volumio API calls time out after 8 seconds.
- After restarting the plugin, an old instance could still receive scans ("Controls not available").
  Readers and listeners are now cleaned up on stop, and a stopped plugin ignores scans.
- The response to the UID command is checked: status bytes must be `90 00`, an empty UID is rejected,
  and a "wrong length" answer (`6C xx`) is retried with the requested length.
- The plugin reconnects to PC/SC only after a real PC/SC error; without a reader it logs one warning and
  keeps the connection open, so a reader that is plugged in later is detected immediately.
- Removed a leftover debug log line.

### Removed
- Playlists (never worked reliably); they will return in a later version. Existing playlist tags
  report an unsupported type.
- Spotify support (never functional): Volumio only acts as a Spotify Connect receiver and cannot start a
  Spotify URI itself. Existing Spotify tags show a clear "Spotify is not supported" message.
- `amd64` from the supported architectures: the plugin uses a native module (`pcsclite`) and is only
  built and tested on Raspberry Pi 3 and 4 (armhf).

## [2.0.0]
- Configuration page: last scanned tag, pick an existing tag, edit/delete a tag.
- Play local albums and tracks via the Volumio REST API.
