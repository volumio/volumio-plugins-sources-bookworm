# Volumio Radio DJ

Turns Volumio playback into a radio-style station, with a configurable welcome
and periodic track-group recaps.

## Develop

```bash
npm install    # dependencies, for the tests
npm test       # runs the plugin against a fake Volumio
npx --package=@volumio/plugin-sdk volumio-plugin check .    # the checks the store runs on every submission
```

`volumio-plugin.json` describes the plugin: edit it, never `package.json`'s name or version. The package for Volumio is built from it.

## Announcement metadata

For MPD tracks, the plugin reads the current song's tags with `mpc` and checks
that MPD's file path matches Volumio's playback URI before using the extra
metadata. Group recaps combine tracks by artist and mention a shared album once;
publisher and mastering details are omitted from routine recaps.

Recognized recording details include LP and reel-to-reel transfers, 78 RPM and
45 RPM records, HDtracks releases, CD quality, and MP3. High-resolution files
are described simply as "high-definition audio"; sample rates and bit depths
are not read aloud. Distinctive transfer details such as reel-to-reel or 78 RPM
are eligible for occasional callouts, with a cooldown between mentions.

## Station format

The station name is announced as a welcome when playback is active. The plugin
then counts tracks and chooses a random group length from the configured
inclusive minimum and maximum (3–6 tracks by default). At the next track after
that group, it gives a concise recap and summarizes up to three real upcoming
entries from Volumio's queue by artist. If that queue does not reliably identify
upcoming tracks, it says, "Coming up, more music from the library" rather than
inventing a playlist.

At the next natural group break after the configured station-reminder interval,
it repeats the station identification and gives the device's local time
together. The interval can be disabled or set to 15, 30, 45, or 60 minutes.
Choose Google Chirp 3 HD or Piper for text-to-speech. Google uses Charon for
male announcements and Kore for female announcements; alternating mode switches
voices only after an announcement finishes playback successfully. Google
requires a user-provisioned service-account credential and can fall back to the
installed Piper/eSpeak voices when credentials are missing, authentication
fails, the local character limit is reached, or synthesis fails. The local
monthly limit defaults to 1,000,000 characters; enter 0 to remove the local
limit.
Recording-source callouts can also be disabled; when enabled, they remain
occasional and subject to the existing cooldown. If a selected voice model is
unavailable, the plugin uses an installed voice or falls back to eSpeak NG.

The settings page provides immediate Piper and Google voice tests. Voice tests
are disabled while music is playing, do not change regular DJ voice
alternation, and do not require Save. Google usage is tracked locally by UTC
calendar month and is an estimate, not Google Cloud billing usage.

## Secure Google setup

Google Chirp 3 HD is optional. Fresh installations use offline Piper and do
not require Google credentials. For Google setup, billing, credential rotation,
IAM, and troubleshooting, see
[Google TTS setup](../docs/GoogleTTSSetup.md). For local Piper status and
offline setup, see [Piper offline setup](../docs/PiperOfflineSetup.md).
