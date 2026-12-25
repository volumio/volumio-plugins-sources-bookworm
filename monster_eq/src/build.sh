#!/bin/sh
# Compiles the audio filter for the Raspberry Pi (armhf) and the PC (amd64).
# Needs: gcc, gcc-arm-linux-gnueabihf and ladspa-sdk (for ladspa.h).
# After it, put the two sha256 it prints into volumio-plugin.json (system.binaries).
set -eu
cd "$(dirname "$0")"
FLAGS="-std=c99 -D_POSIX_C_SOURCE=200809L -D_XOPEN_SOURCE=700 -O2 -Wall -Wextra -fPIC -shared -fvisibility=hidden -s"
cp "${LADSPA_H:-/usr/include/ladspa.h}" /tmp/ladspa.h
mkdir -p ../lib/amd64 ../lib/armhf
gcc $FLAGS -I/tmp monster_eq.c -o ../lib/amd64/monster_eq.so -lm
arm-linux-gnueabihf-gcc $FLAGS -march=armv7-a -mfpu=vfpv3-d16 -I/tmp monster_eq.c -o ../lib/armhf/monster_eq.so -lm
sha256sum ../lib/*/monster_eq.so
