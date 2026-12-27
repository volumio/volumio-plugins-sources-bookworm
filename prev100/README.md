# Prev100

**Prev100** is a Volumio 4 plugin that gives you a true **Previous Track** function using Volumio's built-in Last 100 playback history (`/data/laststates.json`), even when **Shuffle** is turned on.

## Features

- **True Previous Track in Shuffle Mode:** Steps backward through the songs you actually played rather than jumping backward in a shuffled queue.
- **Step-by-Step History Walk:** Repeated clicks step backward one track at a time (`1 back`, `2 back`, etc.) until reaching the oldest track in your Last 100 history, without clearing your active playback queue.
- **Browse Menu Integration:** Appears in Volumio's **Browse** screen with a custom white previous-track + `100` icon. Tapping it immediately plays the previous track.
- **Configurable Settings:**
  - **Name in Browse:** Customize the label shown in Volumio's Browse menu.
  - **Show Last 100 track list:** Choose whether tapping **Prev100** shows only the active previous track or the full Last 100 track list.
  - **Clear Last 100 History:** Erase `/data/laststates.json` directly from the plugin settings page.

## Triggering from GPIO Buttons or Remote Control

You can trigger **Prev100** directly from the **GPIO Buttons** plugin (or any WebSocket/REST remote script) without leaving the Now Playing screen:

1. Open **Settings → Plugins → Installed Plugins → GPIO Buttons → Settings**.
2. Set a button's **Action** to `emit`.
3. Configure the emit fields:
   - **Emit Command:** `callMethod`
   - **Emit Endpoint:** `music_service/prev100`
   - **Emit Method:** `previousTrack`
   - **Emit Data:** `{}`
