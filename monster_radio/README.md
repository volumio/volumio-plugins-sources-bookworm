# Monster Radio for Volumio 4

Web radios that broadcast in **FLAC**, lossless, inside Volumio.

## What it does

- Every station is **checked to really be FLAC**: when the plugin is built, each stream is opened and its first bytes are read, which also gives the true bit depth and sample rate. Candidates come from [Radio Browser](https://www.radio-browser.info), the free community directory of web radios, and from a list of well-known FLAC radios.
- **Recommended**: well-known FLAC radios such as Radio Paradise, Mother Earth Radio, Naim Radio and Czech Radio.
- **Most voted**, **Hi-Res (24 bit)**, **Genres** and **Countries** (Italy first).
- Volumio's search finds FLAC radios by name, genre or country.
- Stations play in Volumio's own web radio player, which shows the real format, sample rate and bit depth.

## Settings

| Setting | Default |
|---|---|
| Stations per list | 100 |
| Hi-Res stations only | off |

## How it works

The verified list is `stations.json`, rebuilt by `tools/verify-stations.js` in GitHub Actions. When a Radio Browser station starts, the plugin tells Radio Browser, as its rules ask, so the click is counted. The plugin itself talks only to Radio Browser: the station streams are opened by Volumio's player.

## Author

ManuCW — https://github.com/ManuCW

## License

MIT
