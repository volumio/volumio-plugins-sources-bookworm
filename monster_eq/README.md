# Monster EQ for Volumio 4

A graphic equalizer with **15 bands**, from 25 Hz to 16 kHz.

## What it does

- A page with 15 sliders, ±12 dB each, for phone and computer. The sound changes while you move them: the music does not stop.
- Ready-made presets (Flat, More bass, Voice, Classical, Jazz, Night) and your own, with "Save as…".
- When a band is raised, the overall volume goes down by as much as the curve needs, so that the sound does not distort.
- It works at any sample rate and with every source that plays through Volumio's audio chain.

## Settings

Open the plugin's settings and press **Open the sliders**. The page is at `http://<address of Volumio>:10025`; like Volumio's own page, anyone on the home network can open it.

Flat, or switched off, the filter passes the samples as they are, up to 24 bits. The audio still goes through ALSA's format conversion: for a bit-perfect chain, or for DSD sent to the DAC without conversion, disable the plugin.

Use one equalizer at a time: FusionDsp and Monster EQ together would both change the sound.

## How it works

`asound/` adds a step to Volumio's audio chain (AAMPP) that loads `lib/<arch>/monster_eq.so`, a LADSPA filter: 15 peaking filters in double precision. The plugin writes the gains to `/dev/shm/monster_eq.state`, and the filter reads them while it plays, with a 50 ms ramp at each change.

The filter's source is `src/monster_eq.c`; `src/build.sh` compiles it.

## Author

ManuCW — https://github.com/ManuCW

## License

MIT
