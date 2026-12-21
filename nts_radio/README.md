# NTS Radio

Listen to NTS Radio on Volumio: the two live channels, NTS 1 and NTS 2, with the show on air now, and the NTS Infinite Mixtapes, each a non-stop stream around one style. Everything appears under NTS Radio in Browse, and search finds channels, shows on air and mixtapes.

The plugin reads the schedule and the mixtape list from the public NTS API (www.nts.live) and hands each stream to Volumio's player. It needs no account. The live channels play even when the NTS API cannot be reached.

The name in Browse can be changed in the plugin's settings.

## Develop

```bash
npm install    # dependencies, for the tests
npm test       # runs the plugin against a fake Volumio and a fake NTS
npx --package=@volumio/plugin-sdk volumio-plugin check .    # the checks the store runs on every submission
```

`volumio-plugin.json` describes the plugin: edit it, never `package.json`'s name or version. The package for Volumio is built from it.
