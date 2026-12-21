# NFC Music

Volumio 4 (Bookworm) plugin that plays music when you hold an NFC tag against a reader.

## Hardware
- A PC/SC compatible USB NFC reader, tested with the **ACR122U**
- NFC tags (NTAG213/215/216, MIFARE Classic, ...). Only the tag UID is read; nothing is written to the tag.

## Installation
Install from the Volumio plugin store (category *System Hardware*).
`install.sh` installs `pcscd`, `libccid` and `libacsccid1` (only when missing), enables `pcscd.socket`
and blacklists the kernel `pn533` NFC drivers, which otherwise claim the ACR122U.
`libacsccid1` is ACS's own driver: with only the generic `libccid` the ACR122U stops responding when
nothing talks to it in the first seconds after power-up, so it would need replugging after every reboot.
It is only used for ACS readers; other readers keep using `libccid`.
`uninstall.sh` undoes exactly these changes, using the state recorded in `/var/lib/nfc_music/install-state`.

If the log shows `reader found: ACS ACR122U PICC Interface`, the reader runs on the generic driver;
check that `libacsccid1` is installed (`dpkg -s libacsccid1`) and restart `pcscd`.

## Usage
1. Open *Settings → Plugins → NFC Music*.
2. Hold a new tag against the reader and click **Edit this tag**.
3. Give it a name, choose what it should play and save.

Supported actions:

| Type | Fields |
|---|---|
| Local album | artist, album |
| Local track | artist, title (album optional) |
| Control: play / pause | – |
| Control: next track | – |
| Control: restart track / previous track | – (scan again within 3 s for the previous track) |
| Control: volume up / down | step size (default 5) |
| Control: set volume | volume 0–100 (default 20) |

Matching ignores case, accents and punctuation.

## Where data is stored
Tags are stored in `/data/configuration/system_hardware/nfc_music/tags.json`
(format: see `config/tags.example.json`). The file is kept when the plugin is **updated**.
When the plugin is **uninstalled**, Volumio removes this folder (as for every plugin), so copy
`tags.json` first if you want to keep your tags.

## Troubleshooting
```bash
journalctl -u volumio -f | grep -i nfc     # plugin log
pcsc_scan                                  # (package pcsc-tools) is the reader seen by pcscd?
```

Right after booting, Volumio is busy for a few minutes (indexing, artwork); on a Raspberry Pi 3 this takes
longer than on a Pi 4. During that time a scan may not be picked up at all, may fail with
`reading UID failed: status bytes 6300` or `No smart card inserted`, or a tag is recognised but playback
does not start. Scan again once the system has settled; a hot or throttled Raspberry Pi
(`vcgencmd get_throttled`) makes this phase longer.

On a fresh install with the reader already plugged in, restart Volumio once after installing the plugin.
After that the reader keeps working across restarts without unplugging it.

## Languages
English (default) and Dutch. Translations live in `i18n/strings_<language>.json`; a new language only
needs a copy of `strings_en.json` with translated values.

## License
MIT
