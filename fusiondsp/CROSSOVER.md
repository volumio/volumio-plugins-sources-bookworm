# Active crossover (2 to 4 stereo ways)

## Install (FusionDSP already installed, Volumio 4, SSH enabled)
    unzip -o fusiondsp-crossover.zip && cd fusiondsp
    volumio plugin refresh
    volumio vrestart

## Settings
Select the 8-channel DAC as Volumio's output device, choose "Active Crossover & Frequency Correction" as DSP type,
then "Open crossover page" (port 10017). CamillaDSP plays to Volumio's virtual device postDsp.
Outputs: 1-2 = way 1 (low) L/R, 3-4 = way 2, 5-6 = way 3, 7-8 = way 4.
Parametric EQ (PK, LS, HS) and FIR are applied BEFORE the frequency split.
FIR files go in INTERNAL/FusionDsp/filters (wav, txt, pcm/raw float32, dbl).

## Page
Way names: 2 = low/high, 3 = low/mid/high, 4 = low/low-mid/high-mid/high.
"Show response" plots the values on screen (electrical response, FIR not included).
Presets store ways, parametric EQ and FIR choice; loading one applies it immediately.
A preset saves the ways shown on screen with the parametric EQ and FIR already applied.

## Volume
Set Volumio's mixer type to "Software": it applies to all output channels. With mixer "None",
the output is at full level.

## Safety
- First test without speakers, or with amplifiers at minimum.
- Polarity is manual (LinkwitzRiley 12 dB/oct usually needs every other way inverted).
- Any other DSP mode, or the plugin disabled, sends full range: protect tweeters with a series capacitor.
- A plugin update from the store overwrites these changes.
- The web pages have no password.

## Auto preamp

Enabled by default (section "Frequency Correction"). The input level is lowered
by the highest gain of any output plus 2 dB of headroom. FIR filters are not
included in the calculation.

## Tests

`CAMILLADSP=/path/to/camilladsp npm test` (without the binary, the CamillaDSP
comparison tests are skipped).
