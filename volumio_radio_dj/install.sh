#!/bin/sh
# Volumio runs this with sh (dash) as root: POSIX sh only, no pipefail.
set -eu
apt-get install -y espeak-ng

install -d -m 700 -o volumio -g volumio /data/volumio-radio-dj
install -d -m 700 -o volumio -g volumio /data/volumio-radio-dj/cache

# Piper is a downloaded native voice engine with alternating Lessac and Bryce voices.
# Every downloaded artifact is verified with a pinned SHA-256 digest.
install -d /opt/volumio-radio-dj/piper/voices

case "$(uname -m)" in
  x86_64)
    curl -fL --retry 3 -o /tmp/volumio-radio-dj-piper.tar.gz \
      https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz
    printf '%s  %s\n' 'a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992' \
      /tmp/volumio-radio-dj-piper.tar.gz > /tmp/volumio-radio-dj-piper.sha256
    ;;
  aarch64)
    curl -fL --retry 3 -o /tmp/volumio-radio-dj-piper.tar.gz \
      https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_aarch64.tar.gz
    printf '%s  %s\n' 'fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb' \
      /tmp/volumio-radio-dj-piper.tar.gz > /tmp/volumio-radio-dj-piper.sha256
    ;;
  armv7l)
    curl -fL --retry 3 -o /tmp/volumio-radio-dj-piper.tar.gz \
      https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_armv7l.tar.gz
    printf '%s  %s\n' 'c6946fcd57c705ed1d4666ea880f80ba0bbbd14de62ecbdd13460baf3bac8e37' \
      /tmp/volumio-radio-dj-piper.tar.gz > /tmp/volumio-radio-dj-piper.sha256
    ;;
  *)
    echo "Unsupported architecture for Piper: $(uname -m)" >&2
    exit 1
    ;;
esac

sha256sum -c /tmp/volumio-radio-dj-piper.sha256
rm -rf /opt/volumio-radio-dj/piper/piper
tar -xzf /tmp/volumio-radio-dj-piper.tar.gz -C /opt/volumio-radio-dj/piper

voice_checksum=/tmp/volumio-radio-dj-voice.sha256
: > "$voice_checksum"

install_voice() {
  voice=$1
  voice_directory=$2
  revision=$3
  model_sha=$4
  config_sha=$5
  model_path="/opt/volumio-radio-dj/piper/voices/$voice.onnx"
  config_path="$model_path.json"
  voice_url="https://huggingface.co/rhasspy/piper-voices/resolve/$revision/en/en_US/$voice_directory/medium"

  if [ ! -f "$model_path" ]; then
    curl -fL --retry 3 -o "$model_path.tmp" "$voice_url/$voice.onnx"
    mv "$model_path.tmp" "$model_path"
  fi
  if [ ! -f "$config_path" ]; then
    curl -fL --retry 3 -o "$config_path.tmp" "$voice_url/$voice.onnx.json"
    mv "$config_path.tmp" "$config_path"
  fi

  printf '%s  %s\n' "$model_sha" "$model_path" >> "$voice_checksum"
  printf '%s  %s\n' "$config_sha" "$config_path" >> "$voice_checksum"
}

install_voice en_US-lessac-medium lessac main \
  5efe09e69902187827af646e1a6e9d269dee769f9877d17b16b1b46eeaaf019f \
  efe19c417bed055f2d69908248c6ba650fa135bc868b0e6abb3da181dab690a0
install_voice en_US-bryce-medium bryce v1.0.0 \
  dc9caa6c313199ffb5ac698b6e542fa6cba388aeaf2731e25262e33b9810aef1 \
  7ceb1bc4af6d4e41b6d1edbb86c67e91e01eaa71f66db4cd0ae92ac704d415be

sha256sum -c "$voice_checksum"
rm -f "$voice_checksum"

echo "plugininstallend"
