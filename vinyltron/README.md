# Vinyltron

Album art on a 64×64 HUB75E LED matrix. When the music stops, the panel shows screensavers, your photos,
the weather or a turning globe, with an optional clock and temperature.

## What you need

- A Raspberry Pi with Volumio 4
- A 64×64 HUB75E panel with its own 5 V supply
- An Adafruit RGB Matrix Bonnet, or direct wiring
- A USB or I2S DAC. The panel's timing uses the Pi's onboard audio hardware, so headphone and HDMI sound
  are turned off once another output is selected.

## Set it up

1. Select your USB or I2S output in Volumio.
2. Install the plugin and restart when asked.
3. In the plugin's settings, choose the panel mapping and what shows when idle.

The Photo Manager is at `http://<player>.local:3018/photos`. It has no login and is meant for a home network.

The installer adds boot settings that reserve the Pi's PWM hardware for the panel. Uninstalling removes them.

Wiring, every setting and help: <https://github.com/emuck/vinyltron>

License: MIT. The bundled LED library is GPL-2.0: see `vinyltron/THIRD-PARTY-NOTICES.md`.
