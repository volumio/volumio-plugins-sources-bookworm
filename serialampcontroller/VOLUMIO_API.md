# Volumio plugin API 1

How Volumio 4 runs a plugin whose manifest says `"engines": { "api": "1" }`: what it calls, what it expects back, and the mistakes that break a plugin on the device. A plugin written for a later API comes with its own version of this file; `AGENTS.md` stays the same.

## The plugin

- `index.js` exports a class. Volumio creates one instance, `new Plugin(context)`, and keeps it while the device runs.
- `context.coreCommand` is Volumio's command router (`this.commandRouter` in the template), `context.logger` its log.
- Node 20.5, CommonJS (`require`). Code that needs a build step keeps the built `index.js` at the package root.
- The plugin lives in `/data/plugins/<type>/<id>/`, its saved settings in `/data/configuration/<type>/<id>/config.json`.
- `v-conf` comes from Volumio's own copy, `require('/volumio/node_modules/v-conf')`, as in the template: it is GPL-3.0, so the plugin does not ship one. Every other dependency, `kew` included, goes in `package.json` and ships inside the plugin.

## Promises: kew only

Every method Volumio calls returns a kew promise (`const libQ = require('kew')`): `libQ.resolve(value)`, `libQ.reject(error)`, or `libQ.defer()` and its `promise`.

- Volumio checks the type of what each lifecycle method returns. An `async` method or a native `Promise` fails that check: the log says "does not return adequate promise" and an `onStart` that fails it leaves the plugin FAILED. Write these methods as plain functions.
- Volumio chains `.then` and `.fail` on what other methods return; a native `Promise` has no `.fail` and throws there.
- kew promises have `.then`, `.fail` and `.fin`, no `.catch`.
- `async` functions are fine inside the plugin. Turn their result into a kew promise where Volumio calls in:

  ```js
  onStart() {
    const defer = libQ.defer();
    this.connect().then((value) => defer.resolve(value), (error) => defer.reject(error));
    return defer.promise;
  }
  ```

  Call `defer.resolve` and `defer.reject` on `defer`, as above: passed on their own, as `.then(defer.resolve)`, they lose it and the promise never settles.

- Wait on a promise or an event, not on a timer. A timer or child process the plugin starts, `onStop` stops.

## Lifecycle

| Method | Volumio calls it | Returns |
| --- | --- | --- |
| `constructor(context)` | When Volumio loads an enabled plugin: at boot, or when the user enables it | Keeps `context`; does no work |
| `getConfigurationFiles()` | Before `onVolumioStart` | `['config.json']`, not a promise: Volumio copies it to the configuration folder the first time |
| `onVolumioStart()` | Right after loading | kew promise; loads the configuration |
| `onStart()` | After `onVolumioStart` | kew promise; starts the plugin's work |
| `onStop()` | When the plugin is disabled | kew promise; undoes everything `onStart` did |
| `onVolumioShutdown()`, `onVolumioReboot()` | Optional, before power off and reboot | kew promise |
| `getUIConfig()` | When the settings page opens | kew promise of the page |
| The `method` of a section's `onSave` | When the user presses Save | kew promise; gets `{ <field id>: value }` for the ids in `saveButton.data` |

At boot Volumio waits at most 30 seconds for all plugins' `onVolumioStart`, then for all `onStart`, and then goes on without the slow ones. Resolve quickly and do long work afterwards.

## Settings

- `config.json` holds each setting with its type and default: `{ "greeting": { "type": "string", "value": "Hello" } }`.
- Load it with `v-conf` in `onVolumioStart`, from `this.commandRouter.pluginManager.getConfigurationFile(this.context, 'config.json')`. `this.config.get(key)` reads, `this.config.set(key, value)` writes and saves.
- `UIConfig.json` is the settings page: `sections`, each with `content` fields, an `onSave` of `{ "type": "controller", "endpoint": "<type>/<id>", "method": "<method>" }` and a `saveButton` with the field ids to send.
- Text is a key, `"TRANSLATE.GREETING"`, looked up in `i18n/strings_<language>.json`, English when a key is missing. `getUIConfig` builds the page with `this.commandRouter.i18nJson(<language file>, <English file>, <UIConfig.json>)` and fills in the saved values.

## Calling Volumio

Through `this.commandRouter`. The calls a plugin needs most often:

| Call | Does |
| --- | --- |
| `pushToastMessage(type, title, message)` | Shows a notification: `success`, `info`, `warning` or `error` |
| `sharedVars.get('language_code')` | The user's language, as `en` |
| `sharedVars.get('system.name')`, `sharedVars.registerCallback('system.name', callback)` | The player name the user set in System settings, as they wrote it (`Motivo`, not the hostname `motivo`); the callback gets the new name each time the user changes it |
| `pluginManager.getConfigurationFile(context, name)` | Where a configuration file lives |
| `i18nJson(languageFile, englishFile, jsonFile)` | A kew promise of `jsonFile` with its `TRANSLATE.` keys translated |
| `executeOnPlugin(type, id, method, data)` | Calls a method of another plugin; `undefined` when it is not installed |
| `broadcastMessage(event, payload)` | Sends a message to every open Volumio UI |
| `volumioAddToBrowseSources(source)`, `volumioRemoveToBrowseSources(name)`, `volumioUpdateToBrowseSources(name, source)` | A `music_service`'s entry in Browse: add, remove, change in place |
| `servicePushState(state, id)` | A `music_service` that plays by itself tells Volumio what it plays |
| `addDSPSignalPathElement({ id, sub_type: 'dsp_plugin', preset, quality: 'enhanced' })`, `removeDSPSignalPathElement({ id })` | A plugin that changes the sound, such as an equalizer, reports itself in the signal path from `onStart` and removes itself in `onStop`. A second add with the same `id` does not replace the first: remove, then add |
| `registerThirdPartyUI({ uiPrettyName, uiName, uiPath })` | A `user_interface` plugin offers its own web UI, a folder inside the plugin, for users to pick. Volumio skips it when `uiPath` does not exist |
| `rebuildALSAConfiguration()` | A plugin with the `aampp` permission has Volumio rebuild the ALSA chain after it rewrites its snippet. A kew promise |
| `sharedVars.registerCallback('alsa.outputdevice', callback)` | Calls `callback` each time the user picks another output device |
| `volumioGetState()` | What the player plays now, returned at once (not a promise): `status` (`play`, `pause` or `stop`), `title`, `artist`, `album`, `albumart`, `uri`, `service`, `seek` in milliseconds, `duration` in seconds, `volume` |
| `volumiosetvolume(volume)` | Sets Volumio's volume, 0 to 100, or `'mute'`/`'unmute'`: what a plugin calls when its app changes the volume |
| `addCallback('volumioPushState', callback)` | Calls `callback` with the new state, as `volumioGetState()` returns it, each time it changes. A callback cannot be removed: register it once, in `onVolumioStart`, and ignore it while the plugin is stopped |

Never assign to a `commandRouter` method, and never `require` Volumio's own code (`/volumio/app/...`). The one module a plugin takes from Volumio is `v-conf`, by that literal path.

## Audio: AAMPP

A plugin that processes the audio, such as an equalizer, a DSP or a meter, adds a piece of ALSA configuration to Volumio's audio chain. Volumio builds `/etc/asound.conf` from these pieces: a plugin never writes that file.

- Declare `aampp` in `permissions`. The build then sets `has_alsa_contribution` in the `package.json` that ships; without it Volumio leaves the plugin's snippets out of the chain.
- A snippet is a file named `<in>.<out>.conf`. It defines `pcm.<in>` and sends the audio on to `"<out>"`; Volumio links the snippets by these names. Name both after the plugin, as `<id>_in` and `<id>_out`: a name another plugin also uses breaks the chain.

  ```
  pcm.<id>_in {
      type copy
      slave.pcm "<id>_out"
  }
  ```

- Take linear samples in and give linear samples out, at any rate, format and channel count: put a `plug` in front of a step that needs one in particular.
- An optional number orders the plugin in the chain: `<in>.<out>.<priority>.conf`. A higher number sits closer to the source, a lower one closer to the hardware; the default is 0.
- A snippet that never changes ships in the plugin's `asound/` folder.
- A snippet built from the settings is written to the folder `this.commandRouter.pluginManager.getConfigurationFile(this.context, 'asound')`, in `onVolumioStart` and again when a setting changes; then call `rebuildALSAConfiguration()`. When it depends on the output device, rewrite it from a `sharedVars.registerCallback('alsa.outputdevice', ...)` callback registered in `onVolumioStart`.
- Volumio rebuilds the chain when the plugin is enabled or disabled.

## music_service

### Browse

- `onStart` adds `{ name, uri, plugin_type: 'music_service', plugin_name: '<id>', albumart: '/albumart?sourceicon=music_service/<id>/icon.png' }` with `volumioAddToBrowseSources`; `onStop` removes it by `name`. `albumart` is the source's icon, a file of the plugin: a 512×512 PNG of the logo in white on a transparent background.
- Every URI the plugin hands out starts with `music_service/<id>`. Volumio sends a Browse request to the first source whose `uri` starts the requested URI, after its own: favourites, playlists, search, `artists://`, `albums://`, `genres://`, upnp, radio. A root that is only the id can lose its pages to them.
- `handleBrowseUri(uri)` resolves `{ navigation: { prev: { uri }, lists: [{ title, availableListViews: ['list', 'grid'], items }] } }`. An item: `{ service: '<id>', type, title, artist, album, albumart or icon, uri }`; `type` `folder` opens with another `handleBrowseUri`, `song` plays. An unknown URI rejects.

### Play

- `explodeUri(uri)` resolves a list of tracks, even for one track: the queue adds them all, Favourites reads the first.
- A track `{ service: 'mpd', type: 'track', uri: <stream URL>, name, title, artist, album, albumart }` hands playback to MPD, which then handles pause, stop and seek. Use it whenever the service gives a stream URL.
- A plugin that plays by itself sets `service: '<id>'` and implements `clearAddPlayTrack(track)`, `stop()`, `pause()`, `resume()` and `seek(milliseconds)`, each returning a kew promise, and reports every change of state with `servicePushState`.

### Search

- `search({ value })` resolves `null` when nothing matches, or one list `{ title, availableListViews, items }` with items as in Browse.
- Never reject and never throw: Volumio searches every source together, and one failure can lose the whole result. On an error, log it and resolve `null`.
- Searching every source, Volumio stops waiting for a plugin after 5 seconds. Searching only this plugin, from its own Browse page, it waits as long as the plugin takes: put a time limit on every request `search` makes.
