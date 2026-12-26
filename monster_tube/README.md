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

- YouTube search uses YouTube's public web search; stream addresses come from [yt-dlp](https://github.com/yt-dlp/yt-dlp). `install.sh` installs a pinned version checked against its SHA-256. The plugin then looks for a newer release at start and once a day (it can be turned off, and there is a button to do it by hand): the checksum list must be signed with yt-dlp's own key, shipped in `keys/`, and the file must match it.
- YouTube is asked for one track at a time, when the player opens it. If it refuses requests, the plugin waits 15 minutes before asking again.
- Internet Archive uses the public `advancedsearch` and `metadata` APIs.
- Every track is handed to MPD, so pause, seek, queue and quality display are Volumio's own.

## Requirements

Volumio 4 (Debian Bookworm), on Raspberry Pi (armhf) or PC (amd64). `install.sh` installs yt-dlp with `python3`, and Node 22, which yt-dlp needs for YouTube.

## YouTube sign-in (optional)

When YouTube refuses a connection ("Sign in to confirm you're not a bot"), the plugin can use the cookies of a Google account. Use a secondary account: Google may block it. Export `cookies.txt` for youtube.com, copy it to the `Internal Storage` network folder, then press "Load the cookies" in the settings. The plugin keeps only the YouTube lines, in a file readable only by the `volumio` user, and deletes the copy in the shared folder. Cookies are worth a password: never post them.

## Author

ManuCW — https://github.com/ManuCW/Monster-tube-installer

## License

MIT
