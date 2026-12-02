# Example Plugin

A skeleton of a `music_service` plugin for Volumio 4 (Bookworm). It does nothing on its own: each method Volumio calls is here, empty, ready to fill in. Copy the folder, rename it, and set your own `name` and `volumio_info` in `package.json`.

## Files

| File | What it is |
| --- | --- |
| `index.js` | The plugin. The lifecycle methods (`onStart`, `onStop`), the settings page (`getUIConfig`, `setUIConfig`) and the music service methods Volumio calls to browse, play and search (`handleBrowseUri`, `explodeUri`, `clearAddPlayTrack`, `search`) |
| `UIConfig.json`, `i18n/` | The settings page and its strings |
| `config.json` | The plugin's settings, with their defaults |
| `install.sh` | Run by Volumio when the plugin is installed. It must print `plugininstallend` at the end |
| `uninstall.sh` | Run when the plugin is removed. It must print `pluginuninstallend` at the end |

To learn how to write and submit a plugin, see [developers.volumio.com/plugins](https://developers.volumio.com/plugins).
