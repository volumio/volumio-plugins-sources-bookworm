# SerialAmpControl

Supports control of Amplifiers with Serial Interface from Volumio Interface. Details here: <u>https://community.volumio.org/t/plugin-serialampcontroller-control-amplifiers-with-serial-interface-from-volumio-e-g-rotel-a12-a11-a14/50928</u>

## Develop

```bash
npm install    # dependencies, for the tests
npm test       # runs the plugin against a fake Volumio
npx --package=@volumio/plugin-sdk volumio-plugin check .    # the checks the store runs on every submission
```

`volumio-plugin.json` describes the plugin: edit it, never `package.json`'s name or version. The package for Volumio is built from it.
