# Monster Tube for Volumio 4

Search YouTube and Internet Archive from Volumio's own search, and play the results through Volumio's player (MPD).

## What it does

- **YouTube**: tracks and YouTube Music albums appear directly under Volumio's search, next to your library.
- **Internet Archive**: free albums from archive.org, **FLAC first**. In the settings you can choose MP3 instead.
- **Audio quality**: YouTube in AAC 128 kbps (recommended) or Opus ~160 kbps. Volumio shows the real format, sample rate and bit depth while playing.
- **Fast buffer**: YouTube and archive.org limit the speed of each connection, which makes playback stutter. The plugin downloads each file in 1 MB pieces over several connections and plays it while it arrives. The buffer lives in the system temp folder, is capped at 700 MB and is emptied when the plugin stops.

## Settings

| Setting | Default |
|---|---|
| Results per source | 20 |
| YouTube audio quality | AAC 128 kbps |
| Search Internet Archive too | on |
| Internet Archive format | FLAC first |
| Fast buffer (YouTube and Internet Archive) | on |

## How it works

- YouTube search uses YouTube's public web search; stream addresses come from [yt-dlp](https://github.com/yt-dlp/yt-dlp), installed by `install.sh` at a pinned version checked against its SHA-256.
- Internet Archive uses the public `advancedsearch` and `metadata` APIs.
- Every track is handed to MPD, so pause, seek, queue and quality display are Volumio's own.

## Requirements

Volumio 4 (Debian Bookworm), on Raspberry Pi (armhf) or PC (amd64). `install.sh` installs `python3`, which yt-dlp needs.

## Author

ManuCW — https://github.com/ManuCW/Monster-tube-installer

## License

MIT
