# Randomizer for Volumio 4

**Randomizer** is a user interface plugin for Volumio 4 that lets you quickly queue random tracks, play a random album, or expand the currently playing song into its full album—with optional storage source and genre filters.

---

## Features

- **Random Tracks**: Picks a customizable number of unique tracks (default: `25`) across different albums in your local MPD library while avoiding recent repeats (tracks the last 500 played songs).
- **Random Album**: Selects a random album from your library and immediately queues and plays it.
- **Track to Album**: Takes the currently playing local MPD track, clears the queue, and loads the entire parent album so you can listen from start to finish.
- **Library Filters**:
  - **Storage Source**: Limit random picks to **All Sources**, **USB**, **NAS**, or **Internal** storage.
  - **Include Genres**: Restrict selection to specific genres or album keywords.
  - **Exclude Genres**: Block unwanted genres or keywords (such as holiday music, audiobooks, or spoken word) from ever being queued.
  - **Append to Queue**: Choose whether Randomizer replaces your current queue or appends new selections to the end and starts playing from there.

---

## Usage

Once installed and enabled, open **Browse → Randomizer** in the Volumio interface to access three one-tap actions:

1. **Random Tracks (`<count>`)**: Generates and plays a shuffled playlist of unique tracks from across your library.
2. **Random Album**: Picks one random album and starts playing it.
3. **Track to Album**: Loads the full album containing the track currently playing in MPD.

---

## Configuration

Go to **Settings → Plugins → Installed Plugins → Randomizer → Settings** to customize behavior:

| Setting | Description | Default |
| :--- | :--- | :--- |
| **Number of Tracks** | How many songs **Random Tracks** adds to the queue each time it runs. | `25` |
| **Enable Filters** | Turns storage source, genre filtering, and append mode on or off. | `Off` |
| **Source Filter** | Restricts random picks to `All`, `USB`, `NAS`, or `Internal` storage. | `All` |
| **Genre Picker & Action** | Select a genre from your MPD library and add it to the **Include** or **Exclude** list (or clear both lists with one click). | `None` |
| **Include Genres** | Comma-separated list of genres or keywords to include. | *(empty)* |
| **Exclude Genres** | Comma-separated list of genres or keywords to exclude. | *(empty)* |
| **Append to Queue** | When enabled, new random tracks or albums are added to the end of your existing queue instead of clearing it first. | `Off` |

---

## Requirements

- **Volumio 4** (`>= 4.0.0 < 5.0.0`)
- Local music indexed in Volumio's **MPD** library (`USB`, `NAS`, or `Internal` storage)

---

## License

MIT
