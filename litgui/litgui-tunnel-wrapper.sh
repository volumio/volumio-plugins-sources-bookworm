#!/bin/bash
# LitGUI tunnel launcher -- runs as litgui-tunnel, NEVER root.
# Root-owned at /usr/local/sbin: pinned version+sha256 tamper-proof.
#
# LitGUI starts and stops this service with its switch in Volumio.
#
# Lifecycle: CLAIM GATE (idle-poll
# for a pairing code; zero network while idle; broker collapsed into
# this wrapper -- claim is signed HERE, in service context; volumio only
# drops the code file; a new code first re-registers the SAME
# install-time public key and gets a fresh server-minted deviceId) ->
# binary-ensure (nothing is downloaded before the player is linked) ->
# token loop -> supervised cloudflared -> (confirmed revoke) -> idle.
#
# Revoke semantics: 401 is the kill-switch ONLY after the
# first successful token fetch (has-fetched flag). Pre-first-fetch
# 401 = log + slow retry, never clears anything. 503 = retry always.
# The first revoke 401 kills the tunnel and KEEPS identity;
# after REVOKE_CONFIRM_DELAY a second 401 on a fresh challenge clears
# identity and returns to idle; 200 or 503 resumes; anything else
# retries and never clears.
# A token 402 {"lapsed":true,"code":...} (owner not entitled, or
# the device beyond the plan's limit) stops the tunnel and KEEPS
# identity; the wrapper polls at the server's Retry-After (clamped
# 60-3600 s) and resumes on the next 200. It is never a revoke.
# A token 200's AI fields are published, validated, for
# the LitGUI plugin as the TARGET TEXT of the symlink /run/litgui-ai/token
# (never as file content, see ai_write) and cleared on every path that
# ends their validity. Optional to the tunnel: any failure disables AI
# for the run and never touches TOKEN_RESULT, cloudflared or the status
# file.
#
# Structure: every phase is a function and main() runs them.
# main() only runs when this file is EXECUTED; sourcing it (the
# tests/plugin harness) defines the functions without running anything.
set -euo pipefail

STATE_DIR="/var/lib/litgui-tunnel"
PAIR_DIR="/var/lib/litgui-pair"
RUN_DIR="/run/litgui-tunnel"
BIN_DIR="$STATE_DIR/bin"
CF_BIN="$BIN_DIR/cloudflared"
# cloudflared pin: ONE release, a sha256 per architecture asset
# (cf_select_asset). Updating the pin = new version + every sha256 from
# the release's asset digests.
CF_VERSION="2026.6.1"
CF_ASSET=""
CF_SHA256=""
CF_URL=""
# Root-owned config dir (the state dir is service-writable, so a
# file there can't be root-trusted). Written only by install.sh.
API_BASE_FILE="/etc/litgui-tunnel/api-base"
DEVICE_ID_FILE="$STATE_DIR/device-id"
KEY_FILE="$STATE_DIR/device.key"
CLAIMED_FLAG="$STATE_DIR/claimed"
FETCHED_FLAG="$STATE_DIR/has-fetched"
# "<deviceId> <store>" -- the server data store the
# identity belongs to (store_load).
STORE_FILE="$STATE_DIR/store"
# The API origin the local identity and claim record were made
# against. A different api-base means a different environment: the old
# identity and any pending code are never used against it.
ORIGIN_FILE="$STATE_DIR/api-origin"
# Early versions kept the API base here (service-writable; root never
# reads it). Only the wrapper reads it, once, to decide whether an
# identity from before api-origin existed belongs to the current base.
LEGACY_API_BASE_FILE="$STATE_DIR/api-base"
# ONE claim record, replaced atomically, covering both a pending
# claim and an expired one (see claim_save). It holds the code ->
# deviceId mapping from registration until a TERMINAL claim result.
CLAIM_FILE="$STATE_DIR/claim"
BOOT_ID_FILE="/proc/sys/kernel/random/boot_id"
# The AI runtime dir (tmpfiles: 2750 litgui-tunnel:volumio,
# setgid so the link inherits group volumio) and the symlink whose target
# text the plugin reads: "<exp> <aiToken> <aiRouteKey> <aiRouteKeyNext>
# <aiOwner> <aiPairEpoch> <aiIat>".
AI_DIR="/run/litgui-ai"
AI_TOKEN_FILE="$AI_DIR/token"
# Recheck every 14 min so "remote sessions end within 15
# minutes" holds including HTTP + stop time; an inconclusive recheck
# retries after RECHECK_RETRY instead of a full interval.
RECHECK_INTERVAL=840
RECHECK_RETRY=60
# Earlier rechecks, so that a removal on the dashboard shows soon. They
# only ask: what an answer does is the same for every recheck, and none
# comes sooner than RECHECK_RETRY after the one before it.
#   LOST_STEPS   cloudflared has had no connection for LOST_FOR seconds,
#                as after a removal, or in an outage. Seconds from one to
#                the next; then the regular pace again. Up to LOST_SPREAD
#                later, so that not every player asks in the same second
#                when Cloudflare itself has a fault. Full only once in
#                RECHECK_INTERVAL; then one recheck for each of up to
#                LOST_AGAIN more losses.
#   ASKED_STEPS  the player's page led somebody to the dashboard to
#                remove the player (ASKED_FILE, made by the LitGUI
#                plugin). Anyone at home can press that, so it counts
#                once in ASKED_EVERY.
LOST_STEPS="0 60 60 120 240"
LOST_FOR=10
LOOK_EVERY=10
NO_ANSWER_MAX=3
LOST_SPREAD=15
LOST_AGAIN=3
ASKED_STEPS="60 60 60 60 60"
ASKED_EVERY=900
ASKED_FILE="$PAIR_DIR/recheck"
PROC=/proc
# The wall clock moved this far against the monotonic one since the
# last token fetch: it was set (a player without a battery clock, after
# its time sync). The AI token was placed by the old time, so a new one
# is fetched at once, not up to 14 minutes later.
CLOCK_JUMP=60
CLOCK_OFFSET=0   # wall - monotonic, at the last fetch
# Volumio's own answer about this player, asked here on the player.
VOLUMIO_INFO_URL="http://127.0.0.1:3000/api/v1/getSystemInfo"
# At most this long for it: the time between a recheck and the end of a
# revoked session (RECHECK_INTERVAL) has room for it.
VOLUMIO_INFO_MAX_TIME=3
# 50 characters, the server's limit, take at most 6 bytes each in JSON.
# A longer name stays here: it must not make a request too large.
OWN_NAME_MAX=300
# Every API call is bounded: a hung request must never stall the loop
# (two calls <= 40 s, well inside the 120 s challenge TTL).
HTTP_CONNECT_TIMEOUT=10
HTTP_MAX_TIME=20
# Upper bound on a server Retry-After (bound:true 503).
RETRY_AFTER_MAX=600
# Hard cap on a response body, enforced while receiving (api_post); the
# JSON decoder applies the same limit.
RESP_MAX=65536
# cloudflared drains in-flight requests for this long after SIGTERM
# (its default is 30 s); the wrapper SIGKILLs after CF_STOP_TIMEOUT.
CF_GRACE_PERIOD="5s"
CF_STOP_TIMEOUT=10
# Wait before re-checking a revoke 401 (a short server-side
# 401 blip must not wipe identities); inconclusive re-checks retry at
# the same pace.
REVOKE_CONFIRM_DELAY=60
# Pairing codes live 15 min server-side: a claim is retried at most this
# long after its code arrived (a local retry budget; the server decides
# whether the code is still valid), then the device returns to a
# pairable error.
PAIR_CODE_TTL=900
PUBLIC_KEY=""
# Set by acquire_token/supervise for main(): "claim" after a confirmed
# revoke cleared identity, "token" to re-enter the token loop.
LOOP_NEXT=""
IDLE_DETAIL=""
CONFIRM_RESULT=""
TOKEN_CARRY=""   # 1 = acquire_token handles the TOKEN_RESULT already fetched (no new fetch)
API_BASE=""
DEVICE_ID=""
# DEVICE_NAME holds the name as JSON string CONTENT (escapes kept, as
# validated by the strict decoder) -- written into status.json verbatim.
DEVICE_NAME=""
TUNNEL_TOKEN=""
CF_PID=""
# Last connEpoch seen in a token 200 (in memory only: a fresh process
# starts a fresh cloudflared, so its first 200 is the baseline).
CONN_EPOCH=""
NEW_EPOCH=""
TOKEN_RESULT=""
# 1 once an AI token write failed this run (AI off until restart);
# the failure is logged once.
AI_DISABLED=""
AI_LOGGED=""
# 1 once an aiTokenExp outside (now, now+3600] by this device's clock was logged.
AI_CLOCK_LOGGED=""
# 1 when a token 503 carries a top-level "bound": true (authenticated:
# key bound, tunnel not provisioned yet).
TOKEN_BOUND=""
# Token 402, lapsed: the server's reason (subscription_required |
# device_limit | suspended), the poll wait it asked for (Retry-After
# clamped to [LAPSED_WAIT_MIN, LAPSED_WAIT_MAX], RECHECK_INTERVAL when
# absent), the reason last logged ("" = not lapsed; one log line per
# transition), and a wait still owed before the next token fetch when
# supervise / confirm_revoke hand over to the token loop.
LAPSED_CODE=""
LAPSED_WAIT=0
LAPSED_STATE=""
LAPSED_PENDING=""
LAPSED_WAIT_MIN=60
LAPSED_WAIT_MAX=3600
# Claim record (CLAIM_FILE). CL_STATE "" = none, else pending|expired.
CL_STATE=""
CL_ID=""
CL_CODE=""
CL_BOOT=""
CL_DLU=0      # deadline, monotonic (uptime) seconds, valid for CL_BOOT
CL_DLW=0      # deadline, wall-clock seconds, fixed at creation
CL_AMBIG=0    # 1 once a claim was sent and its outcome is unknown
CL_INFLIGHT=0 # 1 while a claim request is out (persisted before send)
CL_STORE=""   # data store of the server the claim went to (memory only)
CLAIM_OUTCOME=""
BEGIN_FAIL=""
# Absolute monotonic deadline that caps every API call (0 = none).
HTTP_DEADLINE=0
HTTP_CODE=""
HTTP_BODY=""
HTTP_RETRY_AFTER=""
# Why api_post turned a received response into 000 ("" = it didn't):
# oversized | control-bytes.
HTTP_FAULT=""
WALL=0
BOOT=""
# TERM during a launch is deferred until CF_PID is captured.
LAUNCHING=0
STOP_REQUESTED=0
NOW=0
# Strict JSON decoder results (json_parse): type / raw / decoded-safe.
declare -A JT=() JR=() JD=()

log() { echo "[litgui-tunnel] $*"; }

# Monotonic seconds (/proc/uptime) into NOW -- never wall time or
# bash SECONDS, which follow clock steps. Builtin read: no fork.
mono_now() {
  local up rest
  read -r up rest < /proc/uptime
  NOW="${up%.*}"
}

# Sleep $1 s in <= 5 s steps (a TERM trap runs between steps, so a long
# server-requested wait never delays a stop).
sleep_for() { mono_now; sleep_until $(( NOW + $1 )); }

# Sleep until monotonic time $1 (re-checked every <= 5 s).
sleep_until() {
  local left
  while mono_now; [ "$NOW" -lt "$1" ]; do
    left=$(( $1 - NOW ))
    if [ "$left" -gt 5 ]; then left=5; fi
    sleep "$left"
  done
}

UUID_RE='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
# Bounded decimal: no sign, no leading zero (bash would read it as
# octal), at most 12 digits (no arithmetic overflow).
DEC_RE='^(0|[1-9][0-9]{0,11})$'

# Escape a raw shell string as JSON string content. C0
# controls other than tab/LF/CR are dropped; \ " LF CR TAB escaped.
json_escape() {
  local s
  s="$(printf '%s' "$1" | tr -d '\000-\010\013\014\016-\037')"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  s="${s//$'\n'/\\n}"
  s="${s//$'\r'/\\r}"
  s="${s//$'\t'/\\t}"
  printf '%s' "$s"
}

# Status for volumio's /api/cloud (world-readable tmpfs; reset on
# service stop -- correct runtime semantics). Never fatal.
# Every field is valid JSON (state/detail escaped, deviceId
# only if it is a UUID, name already JSON content), and the file is
# replaced atomically (tmp + mv) so /api/cloud never reads a partial.
# "origin" is the API origin this run has published
# (ACTIVE_ORIGIN, set by check_origin; "" before that). /api/pair accepts
# a code only when the SAME snapshot says idle/error AND names the
# origin root's api-base names, and tags the drop with it.
# "claimed": this player has an identity, whatever the tunnel does (an
# "error" can be a crashed tunnel): /api/pair takes no code then.
# "unlinked": "<boot id> <uptime>" of the last confirmed removal, until
# the player is linked again: link-window.js takes a code for a while.
# Kept in RUN_DIR/unlinked over a restart of this service.
UNLINKED_AT=""
ACTIVE_ORIGIN=""
status_write() {
  local id="" claimed=false tmp="$RUN_DIR/.status.json.$$"
  [[ "$DEVICE_ID" =~ $UUID_RE ]] && id="$DEVICE_ID"
  if [ -f "$CLAIMED_FLAG" ]; then
    claimed=true
    if [ -n "$UNLINKED_AT" ]; then UNLINKED_AT=""; rm -f -- "$RUN_DIR/unlinked" 2>/dev/null || true; fi
  fi
  {
    printf '{"state":"%s","detail":"%s","deviceId":"%s","name":"%s","origin":"%s","claimed":%s,"unlinked":"%s"}\n' \
      "$(json_escape "$1")" "$(json_escape "${2:-}")" "$id" "${DEVICE_NAME:-}" "$(json_escape "$ACTIVE_ORIGIN")" "$claimed" "$(json_escape "$UNLINKED_AT")" \
      > "$tmp" && mv -f "$tmp" "$RUN_DIR/status.json"
  } 2>/dev/null || rm -f "$tmp" 2>/dev/null || true
}

verify() { echo "${CF_SHA256}  ${1}" | sha256sum -c --status; }

# Pick the cloudflared asset + sha256 for this machine (uname -m = the
# kernel's arch; cloudflared is a static Go binary, so a 64-bit kernel
# runs the arm64 build even under a 32-bit userland). Covers the
# declared armhf + amd64 and arm64; armv6 (Pi Zero/1, armhf userland)
# takes the GOARM=5 "arm" build because "armhf" is GOARM=7. Anything
# else returns 1: fail closed, never guess a binary.
cf_select_asset() {
  case "$(uname -m)" in
    aarch64|arm64)
      CF_ASSET="cloudflared-linux-arm64"
      CF_SHA256="59816ce9b16db71f5bc2a86d59b3632a96c8c3ee934bde2bc8641ee83a6070eb" ;;
    x86_64|amd64)
      CF_ASSET="cloudflared-linux-amd64"
      CF_SHA256="5861a10a438fe8ddcfebb3b830f83966cbf193edafce0fe2eeb198fbae1f7a22" ;;
    armv7l|armv8l)
      CF_ASSET="cloudflared-linux-armhf"
      CF_SHA256="c742494eb1f90f6d43bbb07ef660e565e0baae15e49e4041626ac4d413d39072" ;;
    armv6l)
      CF_ASSET="cloudflared-linux-arm"
      CF_SHA256="c07674eb6e13172d031e3ddc55c8817ed2a36ce00b0d42693e178c4317f9c1b8" ;;
    *)
      return 1 ;;
  esac
  CF_URL="https://github.com/cloudflare/cloudflared/releases/download/${CF_VERSION}/${CF_ASSET}"
}

b64url_decode() {
  local s="$1"
  case $(( ${#s} % 4 )) in
    2) s="${s}==" ;;
    3) s="${s}=" ;;
  esac
  printf '%s' "$s" | basenc -d --base64url
}

# -- Strict JSON ------------------------------------------------
# A bounded RFC 8259 decoder in POSIX awk (no gawk extensions). The whole
# body must be ONE object: malformed input, trailing commas, mismatched
# containers, trailing data, invalid UTF-8, raw control characters, a
# 0x01 byte, nesting deeper than 32 or a body over 64 KiB all reject it.
# Keys are compared after decoding escapes (\uXXXX incl. surrogate
# pairs), so "\u0065rror" and "error" are the same key, and a duplicate
# key at ANY level rejects the body. For each requested top-level key it
# prints: key US type US raw US decoded, where type is
# string|number|true|false|null|object|array, raw is a string's JSON
# content (escapes kept) or a scalar's text, and decoded is a string's
# value with every byte outside 0x20-0x7e shown as "?" (for exact ASCII
# comparisons only). US = 0x1f.
JSON_AWK='
function bad() { print "INVALID"; exit 2 }
function ws(   c) {
  while (p <= n) {
    c = substr(s, p, 1)
    if (c == " " || c == "\t" || c == "\n" || c == "\r") p++; else break
  }
}
function hexval(h,   i, v) {
  v = 0
  for (i = 1; i <= 4; i++) v = v * 16 + index("0123456789abcdef", tolower(substr(h, i, 1))) - 1
  return v
}
function ishex4(h) { return length(h) == 4 && h ~ /^[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]$/ }
function utf8(cp) {
  if (cp < 128) return sprintf("%c", cp)
  if (cp < 2048) return sprintf("%c%c", 192 + int(cp / 64), 128 + cp % 64)
  if (cp < 65536) return sprintf("%c%c%c", 224 + int(cp / 4096), 128 + int(cp / 64) % 64, 128 + cp % 64)
  return sprintf("%c%c%c%c", 240 + int(cp / 262144), 128 + int(cp / 4096) % 64, 128 + int(cp / 64) % 64, 128 + cp % 64)
}
function safe(d,   i, c, o, r) {
  r = ""
  for (i = 1; i <= length(d); i++) {
    c = substr(d, i, 1); o = ORD[c]
    r = r ((o >= 32 && o <= 126) ? c : "?")
  }
  return r
}
function pstr(   c, start, h, cp, lo, o, o1, need, j, k) {
  p++; start = p; SDEC = ""
  while (1) {
    if (p > n) bad()
    c = substr(s, p, 1)
    if (c == "\"") { SRAW = substr(s, start, p - start); p++; return }
    if (c == "\\") {
      c = substr(s, p + 1, 1)
      if (c == "u") {
        h = substr(s, p + 2, 4); if (!ishex4(h)) bad(); cp = hexval(h); p += 6
        if (cp >= 55296 && cp <= 56319) {
          if (substr(s, p, 2) != "\\u") bad()
          h = substr(s, p + 2, 4); if (!ishex4(h)) bad(); lo = hexval(h)
          if (lo < 56320 || lo > 57343) bad()
          cp = 65536 + (cp - 55296) * 1024 + (lo - 56320); p += 6
        } else if (cp >= 56320 && cp <= 57343) bad()
        SDEC = SDEC utf8(cp); continue
      }
      k = index("\"\\/bfnrt", c); if (!k) bad()
      SDEC = SDEC substr("\"\\/\b\f\n\r\t", k, 1); p += 2; continue
    }
    o = ORD[c]
    if (o < 32) bad()
    if (o >= 128) {
      if (o >= 194 && o <= 223) need = 1
      else if (o >= 224 && o <= 239) need = 2
      else if (o >= 240 && o <= 244) need = 3
      else bad()
      for (j = 1; j <= need; j++) {
        o1 = ORD[substr(s, p + j, 1)]
        if (o1 < 128 || o1 > 191) bad()
        if (j == 1 && o == 224 && o1 < 160) bad()
        if (j == 1 && o == 237 && o1 > 159) bad()
        if (j == 1 && o == 240 && o1 < 144) bad()
        if (j == 1 && o == 244 && o1 > 143) bad()
      }
      SDEC = SDEC substr(s, p, need + 1); p += need + 1; continue
    }
    SDEC = SDEC c; p++
  }
}
function pval(depth,   c, rest, q) {
  ws(); if (p > n) bad()
  c = substr(s, p, 1)
  if (c == "{") { pobj(depth + 1); return }
  if (c == "[") { parr(depth + 1); return }
  if (c == "\"") { pstr(); VT = "string"; VR = SRAW; VD = safe(SDEC); return }
  if (c == "t") { if (substr(s, p, 4) != "true") bad(); p += 4; VT = "true"; VR = "true"; VD = "true"; return }
  if (c == "f") { if (substr(s, p, 5) != "false") bad(); p += 5; VT = "false"; VR = "false"; VD = "false"; return }
  if (c == "n") { if (substr(s, p, 4) != "null") bad(); p += 4; VT = "null"; VR = "null"; VD = "null"; return }
  if (index("-0123456789", c)) {
    # The whole lexeme (up to its delimiter, any length within the body
    # limit) must be one JSON number; no numeric bound applies here.
    q = p
    while (q <= n && index("0123456789+-.eE", substr(s, q, 1))) q++
    rest = substr(s, p, q - p)
    if (!match(rest, /^-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?$/)) bad()
    VR = rest; p = q; VT = "number"; VD = VR; return
  }
  bad()
}
function pobj(depth,   oid, k, c) {
  if (depth > 32) bad()
  p++; oid = ++OBJN; ws()
  if (substr(s, p, 1) == "}") { p++; VT = "object"; VR = "-"; VD = ""; return }
  while (1) {
    ws(); if (substr(s, p, 1) != "\"") bad()
    pstr(); k = SDEC
    if ((oid SUBSEP k) in SEEN) bad()
    SEEN[oid SUBSEP k] = 1
    ws(); if (substr(s, p, 1) != ":") bad()
    p++
    pval(depth)
    if (depth == 1 && (k in ISWANT)) { FT[k] = VT; FR[k] = VR; FD[k] = VD }
    ws(); c = substr(s, p, 1)
    if (c == ",") { p++; continue }
    if (c == "}") { p++; VT = "object"; VR = "-"; VD = ""; return }
    bad()
  }
}
function parr(depth,   c) {
  if (depth > 32) bad()
  p++; ws()
  if (substr(s, p, 1) == "]") { p++; VT = "array"; VR = "-"; VD = ""; return }
  while (1) {
    pval(depth)
    ws(); c = substr(s, p, 1)
    if (c == ",") { p++; continue }
    if (c == "]") { p++; VT = "array"; VR = "-"; VD = ""; return }
    bad()
  }
}
BEGIN {
  RS = "\001"
  for (i = 1; i < 256; i++) ORD[sprintf("%c", i)] = i
  nw = split(wantlist, WANT, " ")
  for (i = 1; i <= nw; i++) ISWANT[WANT[i]] = 1
}
{ body = $0 }
END {
  if (NR != 1) bad()
  s = body; n = length(s)
  if (n == 0 || n > 65536) bad()
  p = 1; OBJN = 0
  ws(); if (substr(s, p, 1) != "{") bad()
  pobj(1)
  ws(); if (p <= n) bad()
  print "OK"
  for (i = 1; i <= nw; i++) {
    k = WANT[i]
    if (k in FT) printf "%s\037%s\037%s\037%s\n", k, FT[k], FR[k], FD[k]
  }
  exit 0
}'

# json_parse <body> <key>... : 0 if <body> is a strict-JSON object; the
# requested top-level keys that are present land in JT/JR/JD. 1 if not.
json_parse() {
  local body="$1" out k t r d first=1
  shift
  JT=(); JR=(); JD=()
  # 0x01 is the decoder's record separator: reject it anywhere up front
  # (awk alone cannot see one at the very end).
  case "$body" in *$'\001'*) return 1 ;; esac
  out="$(printf '%s' "$body" | LC_ALL=C awk -v wantlist="$*" "$JSON_AWK")" || return 1
  while IFS=$'\037' read -r k t r d; do
    if [ "$first" = 1 ]; then
      [ "$k" = OK ] || return 1
      first=0
      continue
    fi
    [ -n "$k" ] || continue
    JT[$k]="$t"; JR[$k]="$r"; JD[$k]="$d"
  done <<< "$out"
  [ "$first" = 0 ]
}

# Typed accessors (after json_parse); print nothing if absent/wrong type.
json_str_raw() { [ "${JT[$1]:-}" = string ] && printf '%s' "${JR[$1]}"; return 0; }
json_str_is() { [ "${JT[$1]:-}" = string ] && [ "${JD[$1]}" = "$2" ]; }

# -- Durable files -----------------------------------------------
# Every step is checked and a failure is returned to the caller -- a
# failed fsync is never treated as durable. (coreutils `sync FILE`
# fsyncs that file, `sync DIR` its directory entry.)
fsync_path() { sync -- "$1"; }

# Write <content> + newline to <path>: temp file, fsync, rename over the
# target (-T: never into a directory planted at that name), fsync dir.
write_file_durable() {
  local tmp="$1.tmp.$$"
  printf '%s\n' "$2" > "$tmp" || { rm -f "$tmp"; return 1; }
  fsync_path "$tmp" || { rm -f "$tmp"; return 1; }
  mv -fT -- "$tmp" "$1" || { rm -f "$tmp"; return 1; }
  fsync_path "$(dirname "$1")"
}

durable_touch() { write_file_durable "$1" ""; }

durable_rm() {
  rm -f -- "$1" || return 1
  fsync_path "$(dirname "$1")"
}

# -- AI token link -----------------------------------------
# Every command runs inside an if (set -e never fires here) and the
# functions always return 0: the tunnel, TOKEN_RESULT and status.json are
# never affected by the AI path.
ai_disable() {
  AI_DISABLED=1
  if [ -z "$AI_LOGGED" ]; then
    AI_LOGGED=1
    log "$1 -- AI playlists disabled until the service restarts (tunnel unaffected)"
  fi
  return 0
}

ai_clear() {
  if [ -e "$AI_TOKEN_FILE" ] || [ -L "$AI_TOKEN_FILE" ]; then
    if ! rm -f -- "$AI_TOKEN_FILE" 2>/dev/null; then
      ai_disable ai-dir-unusable
    fi
  fi
  return 0
}

# Volumio's web server runs as volumio and serves files to the home
# network. So the keys must not be the
# content of a file volumio can open. They are the target text of
# a dangling symlink instead: open and stat give ENOENT, only readlink
# returns the text, and only group volumio can reach the directory
# (2750). perl (Debian Essential: perl-base) makes the link because it
# takes the text on stdin; `ln -s` would show it in argv.
AI_LINK_PERL='my ($tmp, $dst) = @ARGV; local $/; my $text = <STDIN>;
symlink($text, $tmp) or exit 1;
rename($tmp, $dst) or do { unlink $tmp; exit 1 };'

# First thing at every start, paired or not: remove every AI token entry
# an earlier run left, and every pairing drop that is not a link (an
# older plugin wrote ordinary, web-readable files; a queued link is
# kept). Anything that cannot be removed disables AI for this run.
secrets_purge() {
  local p left=""
  for p in "$AI_TOKEN_FILE" "$AI_DIR"/.token.* "$PAIR_DIR/code" "$PAIR_DIR"/.code.*; do
    if [[ "$p" == "$PAIR_DIR"/* ]] && [ -L "$p" ]; then continue; fi
    rm -f -- "$p" 2>/dev/null || true
    if [ -e "$p" ] || [ -L "$p" ]; then left=1; fi
  done
  if [ -n "$left" ]; then ai_disable secret-files-not-removed; fi
  return 0
}

# After json_parse of a token 200 (the AI keys requested): publish the
# validated fields, else clear. aiToken: three base64url segments <= 2048
# bytes; aiTokenExp in (now, now+3600]; route keys 64 hex; aiOwner a
# UUID; aiPairEpoch / aiIat integers.
ai_write() {
  local tok exp key keyn owner pe iat
  if [ -n "$AI_DISABLED" ]; then ai_clear; return 0; fi
  tok="$(json_str_raw aiToken)"
  key="$(json_str_raw aiRouteKey)"
  keyn="$(json_str_raw aiRouteKeyNext)"
  owner="$(json_str_raw aiOwner)"
  exp=""; pe=""; iat=""
  if [ "${JT[aiTokenExp]:-}" = number ]; then exp="${JR[aiTokenExp]}"; fi
  if [ "${JT[aiPairEpoch]:-}" = number ]; then pe="${JR[aiPairEpoch]}"; fi
  if [ "${JT[aiIat]:-}" = number ]; then iat="${JR[aiIat]}"; fi
  wall_now
  if [[ "$exp" =~ ^[1-9][0-9]{0,11}$ ]] && { [ "$exp" -le "$WALL" ] || [ "$exp" -gt $(( WALL + 3600 )) ]; }; then
    # a well-formed expiry this device's clock can't place: say so once (the usual cause is a
    # wrong system clock), then clear like any invalid field
    if [ -z "$AI_CLOCK_LOGGED" ]; then
      AI_CLOCK_LOGGED=1
      log "ai-token-clock: aiTokenExp is outside (now, now+3600] by this device's clock -- AI token not written (check the system time)"
    fi
    ai_clear
    return 0
  fi
  if ! [[ "$tok" =~ ^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$ ]] || [ "${#tok}" -gt 2048 ] ||
     ! [[ "$exp" =~ ^[1-9][0-9]{0,11}$ ]] ||
     ! [[ "$key" =~ ^[0-9a-f]{64}$ ]] || ! [[ "$keyn" =~ ^[0-9a-f]{64}$ ]] ||
     ! [[ "$owner" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]] ||
     ! [[ "$pe" =~ ^(0|[1-9][0-9]{0,15})$ ]] || ! [[ "$iat" =~ ^(0|[1-9][0-9]{0,15})$ ]]; then
    ai_clear
    return 0
  fi
  if printf '%s %s %s %s %s %s %s' "$exp" "$tok" "$key" "$keyn" "$owner" "$pe" "$iat" 2>/dev/null |
     perl -e "$AI_LINK_PERL" -- "$AI_DIR/.token.$$" "$AI_TOKEN_FILE" 2>/dev/null; then
    return 0
  fi
  ai_disable ai-token-write-failed
  ai_clear
  return 0
}

# Wall-clock seconds into WALL; boot id into BOOT ("" if unknown).
wall_now() { WALL="$(date +%s)"; }
boot_id() { BOOT=""; read -r BOOT < "$BOOT_ID_FILE" 2>/dev/null || BOOT=""; }

# Direct-call POST helper (NOT via $() -- subshell strands globals).
# Sets HTTP_CODE + HTTP_BODY + HTTP_RETRY_AFTER (a bounded decimal or
# ""); 000 = network failure, timeout, or an unusable response
# (HTTP_FAULT says which).
# The body (pairing code, challenge, signature) goes through stdin,
# never argv -- /proc/<pid>/cmdline is world-readable. printf is a
# builtin, so the body never appears in any process's argv.
# HTTP_DEADLINE (absolute monotonic, 0 = none) caps --max-time, so a
# call never runs past the pending claim's deadline.
# The response is received into a private (0700) temp dir, never
# through $(): the body is capped at RESP_MAX bytes WHILE receiving
# (--max-filesize for a declared length, head -c for a length-less
# stream); the status goes to stderr and the headers to their own file.
# An oversized body or one with a raw control byte (NUL included --
# bash would silently drop it) is never parsed: the response counts as
# inconclusive (000), like a network failure.
api_post() {
  local max="$HTTP_MAX_TIME" tdir rc=0 size clean code line name val ra=""
  HTTP_RETRY_AFTER=""; HTTP_FAULT=""; HTTP_BODY=""
  if [ "$HTTP_DEADLINE" -gt 0 ]; then
    mono_now
    if [ $(( HTTP_DEADLINE - NOW )) -lt "$max" ]; then max=$(( HTTP_DEADLINE - NOW )); fi
    if [ "$max" -lt 1 ]; then HTTP_CODE=000; return 0; fi
  fi
  if ! tdir="$(mktemp -d "$RUN_DIR/.http.XXXXXX")"; then HTTP_CODE=000; return 0; fi
  printf '%s' "$2" | curl -s --connect-timeout "$HTTP_CONNECT_TIMEOUT" --max-time "$max" \
    --max-filesize "$RESP_MAX" -D "$tdir/h" -w '%{stderr}%{http_code}' -X POST "$API_BASE$1" \
    -H 'Content-Type: application/json' --data-binary @- 2> "$tdir/c" \
    | head -c $(( RESP_MAX + 1 )) > "$tdir/b" || rc=$?
  size="$(wc -c < "$tdir/b")" || size=$(( RESP_MAX + 1 ))
  code="$(head -c 3 "$tdir/c" 2>/dev/null)" || code=""
  if [ "$size" -gt "$RESP_MAX" ] || [ "$rc" = 63 ]; then
    HTTP_CODE=000; HTTP_FAULT=oversized
  elif [ "$rc" != 0 ] || ! [[ "$code" =~ ^[1-5][0-9][0-9]$ ]]; then
    HTTP_CODE=000
  else
    clean="$(LC_ALL=C tr -d '\000-\010\013\014\016-\037' < "$tdir/b" | wc -c)" || clean=-1
    if [ "$clean" != "$size" ]; then
      HTTP_CODE=000; HTTP_FAULT=control-bytes
    else
      HTTP_CODE="$code"
      IFS= read -r -d '' HTTP_BODY < "$tdir/b" || true
      # Retry-After from the LAST header block (bounded read).
      while IFS= read -r line; do
        line="${line%$'\r'}"
        case "$line" in
          HTTP/*) ra="" ;;
          *:*)
            name="${line%%:*}"; val="${line#*:}"; val="${val# }"; val="${val% }"
            if [ "${name,,}" = retry-after ]; then ra="$val"; fi ;;
        esac
      done < <(head -c 16384 "$tdir/h")
      if [[ "$ra" =~ ^(0|[1-9][0-9]{0,5})$ ]]; then HTTP_RETRY_AFTER="$ra"; fi
    fi
  fi
  rm -rf -- "$tdir"
  return 0
}

# The name this player has in Volumio, for the website to show next to
# the name typed at linking. OWN_NAME becomes the JSON member for the
# claim and token bodies, or "" when Volumio gives no usable name: the
# request then goes out as it always did. Only a label: the signature
# doesn't cover it, and a server that doesn't know it ignores it. Asked
# before the challenge, whose time is limited.
OWN_NAME=""
OWN_NAME_OFF=""  # 1 once requests with the name failed (own_name_failed)
OWN_NAME_FAILS=0 # such failures in a row
own_name_read() {
  local LC_ALL=C body raw # (C: the length below is in bytes)
  OWN_NAME=""
  [ -z "$OWN_NAME_OFF" ] || return 0
  body="$(curl -sf --noproxy '*' --connect-timeout "$VOLUMIO_INFO_MAX_TIME" --max-time "$VOLUMIO_INFO_MAX_TIME" \
    "$VOLUMIO_INFO_URL" 2>/dev/null | head -c $(( RESP_MAX + 1 )))" || return 0
  json_parse "$body" name || return 0
  raw="$(json_str_raw name)"
  if [ -n "$raw" ] && [ "${#raw}" -le "$OWN_NAME_MAX" ]; then OWN_NAME=",\"playerName\":\"$raw\""; fi
}

# A name must never keep a player from linking or connecting: something
# on the way (a firewall) may take it for an attack and answer anything,
# or nothing. Called when a claim or token request had no answer of the
# site's own; 0 = it carried the name, so that proves nothing and the
# caller makes its next regular attempt. After a refusal (4xx but 429),
# or the second failure in a row of any other kind, the name stays out
# for the rest of this run.
own_name_failed() {
  [ -n "$OWN_NAME" ] || return 1
  OWN_NAME_FAILS=$(( OWN_NAME_FAILS + 1 ))
  case "$HTTP_CODE" in 429) ;; 4??) OWN_NAME_FAILS=2 ;; esac
  if [ "$OWN_NAME_FAILS" -ge 2 ]; then
    OWN_NAME_OFF=1
    log "Requests with the player's name fail (HTTP $HTTP_CODE) -- leaving the name out until the service restarts"
  fi
  return 0
}

# Capped server Retry-After for a bound 503 into RA_WAIT:
# $1 when the response was not a bound 503 or carried none.
RA_WAIT=0
bound_retry_wait() {
  RA_WAIT="$1"
  if [ "$TOKEN_BOUND" = 1 ] && [ -n "$HTTP_RETRY_AFTER" ]; then
    RA_WAIT="$HTTP_RETRY_AFTER"
    if [ "$RA_WAIT" -gt "$RETRY_AFTER_MAX" ]; then RA_WAIT="$RETRY_AFTER_MAX"; fi
    if [ "$RA_WAIT" -lt 1 ]; then RA_WAIT=1; fi
  fi
}

# Hostname part of an origin for logs ("?" if it isn't a plain host).
url_host() {
  local h="${1#*://}"
  h="${h%%[/:]*}"
  if [[ "$h" =~ ^[A-Za-z0-9.-]+$ ]] && [ "${#h}" -le 253 ]; then printf '%s' "$h"; else printf '?'; fi
}

# Fresh single-use challenge (120s TTL) for DEVICE_ID, signed for
# <purpose> (sign_transcript). Sets CHALLENGE + SIGNATURE, and
# CHALLENGE_STORE (the server's data-store id).
# Origin handshake: the challenge 200 carries the
# server's configured signing origin ("origin"); nothing is signed or
# sent unless it equals API_BASE byte for byte. Absent, not a string or
# different ->
# SERVER_MISMATCH=origin.
# Store identity: it also carries
# "store", the id of the server's database. Absent or malformed
# -> SERVER_MISMATCH=store for every purpose. A token
# proof for an identity that recorded its store (STORE_ID) is signed
# only when the challenge names that same store; a claim accepts any
# well-formed store (claim_attempt records it). Either mismatch returns
# 1 with nothing signed: callers treat it as "server mismatch", never as
# a 401, never clear anything -- so a wrong database behind the right
# origin cannot answer the two 401s that clear a healthy identity.
SERVER_MISMATCH=""
SERVER_ORIGIN_HOST=""
SERVER_STORE_TAG=""
CHALLENGE_STORE=""
STORE_RE='^[A-Za-z0-9_-]{16,128}$'
get_signed_challenge() {
  CHALLENGE=""; SIGNATURE=""; SERVER_MISMATCH=""; CHALLENGE_STORE=""
  api_post /api/devices/challenge "{\"deviceId\":\"$DEVICE_ID\"}"
  [ "$HTTP_CODE" = "200" ] || return 1
  json_parse "$HTTP_BODY" challenge origin store || return 1
  if ! json_str_is origin "$API_BASE"; then
    SERVER_MISMATCH=origin
    if [ "${JT[origin]:-}" = string ]; then SERVER_ORIGIN_HOST="$(url_host "${JD[origin]}")"; else SERVER_ORIGIN_HOST="(none)"; fi
    return 1
  fi
  if [ "${JT[store]:-}" = string ] && [[ "${JR[store]}" =~ $STORE_RE ]]; then CHALLENGE_STORE="${JR[store]}"; fi
  if [ -z "$CHALLENGE_STORE" ] || { [ "$1" = token ] && [ -n "$STORE_ID" ] && [ "$CHALLENGE_STORE" != "$STORE_ID" ]; }; then
    SERVER_MISMATCH=store
    if [ -n "$CHALLENGE_STORE" ]; then SERVER_STORE_TAG="${CHALLENGE_STORE:0:8}"; else SERVER_STORE_TAG="(none)"; fi
    return 1
  fi
  CHALLENGE="$(json_str_raw challenge)"
  # (no {16,256}: interval counts above RE_DUP_MAX=255 make the ERE invalid)
  [[ "$CHALLENGE" =~ ^[A-Za-z0-9_-]+$ ]] && [ "${#CHALLENGE}" -ge 16 ] && [ "${#CHALLENGE}" -le 256 ] || return 1
  sign_transcript "$1"
}

# Signed transcript v1.
# Ed25519 over
#   "litgui-device-auth-v1" 0x00 origin 0x00 purpose 0x00 deviceId 0x00
#   challenge-bytes
# origin = API_BASE byte for byte (the api-origin value), purpose =
# claim|token, deviceId = DEVICE_ID as sent in the body, challenge-bytes
# = the decoded CHALLENGE. A proof names the origin it was made for, so
# a server at another origin rejects it. The
# message is built straight into a private temp file -- NUL bytes never
# pass through a shell variable -- with the same install-time key.
# Requests carry "sig":"v1"; there is no v0 fallback. SIGNATURE is b64url
# no-pad; 1 (and SIGNATURE "") on any failure.
sign_transcript() {
  SIGNATURE=""
  case "$1" in claim|token) ;; *) return 1 ;; esac
  local tdir rc=0
  tdir="$(mktemp -d "$RUN_DIR/.sig.XXXXXX")" || return 1
  {
    printf 'litgui-device-auth-v1\000%s\000%s\000%s\000' "$API_BASE" "$1" "$DEVICE_ID" &&
      b64url_decode "$CHALLENGE"
  } > "$tdir/m" &&
    openssl pkeyutl -sign -inkey "$KEY_FILE" -rawin -in "$tdir/m" -out "$tdir/s" 2>/dev/null &&
    [ "$(wc -c < "$tdir/s")" -eq 64 ] &&
    SIGNATURE="$(basenc --base64url < "$tdir/s" | tr -d '=\n')" || rc=1
  rm -rf -- "$tdir"
  if [ "$rc" != 0 ] || [ "${#SIGNATURE}" != 86 ]; then SIGNATURE=""; return 1; fi
  return 0
}

# Log + publish a server mismatch: report_mismatch <retry-s> [revoked].
# State server_mismatch (non-pairable); during a revoke confirmation the
# state stays "revoked" (the tunnel is down) and the mismatch goes in
# the detail. Logs carry hostnames and an 8-character store prefix only.
report_mismatch() {
  local detail
  if [ "$SERVER_MISMATCH" = store ]; then
    local mine="${STORE_ID:0:8}"
    log "Server data store ($SERVER_STORE_TAG) does not match this device's pairing (${mine:-none recorded}) -- nothing signed or sent; retrying in ${1}s"
    detail="server data store does not match this device's pairing"
  else
    log "Server signing origin ($SERVER_ORIGIN_HOST) does not match this device's API base ($(url_host "$API_BASE")) -- nothing signed or sent; retrying in ${1}s"
    detail="server origin does not match this device's API base"
  fi
  if [ "${2:-}" = revoked ]; then
    status_write revoked "verifying with server -- $detail"
  else
    status_write server_mismatch "$detail"
  fi
}

# -- Store identity ---------------------------------------
# STORE_FILE holds "<deviceId> <store>": the server data store the
# identity was claimed in (or adopted on its first token 200). It counts
# only for the device id it names, so a record left by another identity
# is ignored.
STORE_ID=""
store_load() {
  local id="" st="" rest=""
  STORE_ID=""
  if [ -f "$STORE_FILE" ]; then read -r id st rest < "$STORE_FILE" 2>/dev/null || true; fi
  if [ -n "$DEVICE_ID" ] && [ "$id" = "$DEVICE_ID" ] && [[ "$st" =~ $STORE_RE ]] && [ -z "$rest" ]; then STORE_ID="$st"; fi
}

store_save() {  # store_save <deviceId> <store>
  write_file_durable "$STORE_FILE" "$1 $2" || return 1
  STORE_ID="$2"
}

# Signing needs basenc (coreutils 8.31) and Ed25519 on raw input (OpenSSL
# 3): Volumio 4 has both, Volumio 3 neither.
signing_tools() {
  local help
  command -v basenc > /dev/null || return 1
  help="$(openssl pkeyutl -help 2>&1)" || true
  [[ "$help" == *-rawin* ]]
}

# -- 1. Ensure pinned cloudflared --------------------------------
need_known_arch() {
  if ! cf_select_asset; then
    log "ERROR: no pinned cloudflared for architecture '$(uname -m)' -- refusing to run"
    # Distinct, NON-pairable state: /api/pair accepts only idle/error.
    status_write unsupported "no pinned cloudflared for architecture $(uname -m)"
    exit 0   # fail closed; a restart loop cannot fix the architecture
  fi
}

ensure_cloudflared() {
  need_known_arch
  mkdir -p "$BIN_DIR"
  if [ -x "$CF_BIN" ] && verify "$CF_BIN"; then
    return 0
  fi
  if [ -e "$CF_BIN" ]; then
    log "cloudflared present but FAILS pin verification -- replacing"
    rm -f "$CF_BIN"
  fi
  # Partial files from downloads killed mid-transfer (TERM, power loss).
  rm -f "$BIN_DIR"/.cf-download.*
  log "Downloading cloudflared ${CF_VERSION} (${CF_ASSET})..."
  local tmp="$BIN_DIR/.cf-download.$$"
  if ! curl -fsSL --connect-timeout "$HTTP_CONNECT_TIMEOUT" --max-time 600 "$CF_URL" -o "$tmp"; then
    rm -f "$tmp"
    log "ERROR: cloudflared download failed"
    # shown on LitGUI's page until systemd's next start, 10 s later
    status_write error "no internet connection, or the download server can't be reached; the player keeps trying"
    exit 1
  fi
  if ! verify "$tmp"; then
    rm -f "$tmp"
    log "ERROR: downloaded binary fails sha256 pin -- refusing to run"
    exit 1
  fi
  chmod 0755 "$tmp"
  mv -f "$tmp" "$CF_BIN"
  log "cloudflared ${CF_VERSION} installed (pin verified)"
}

load_api_base() {
  [ -f "$API_BASE_FILE" ] || { log "ERROR: api-base missing -- reinstall plugin"; exit 1; }
  API_BASE="$(head -n1 "$API_BASE_FILE" | tr -d '[:space:]')"
  [ -n "$API_BASE" ] || { log "ERROR: api-base empty -- reinstall plugin"; exit 1; }
}

# -- 2. Local identity ---------------------------------------------
# Identity = device-id + claimed (+ has-fetched). claimed CONTAINS the
# device id it was published for (claim_succeeded), so the pair is one
# verifiable unit (load_identity). Order of removal is claimed ->
# has-fetched -> claim record -> device-id, so a crash part-way always
# leaves "unclaimed" (which re-registers anyway). Local state only:
# never called on an ambiguous server signal.
clear_identity() {
  ai_clear
  # (a directory planted at one of these names must not abort the reset)
  rm -f -- "$CLAIMED_FLAG" "$FETCHED_FLAG" "$CLAIM_FILE" "$DEVICE_ID_FILE" "$STORE_FILE" 2>/dev/null ||
    log "WARNING: could not remove every identity file"
  STORE_ID=""
  fsync_path "$STATE_DIR" || log "WARNING: could not fsync $STATE_DIR after clearing identity"
  DEVICE_ID=""
  DEVICE_NAME=""
  TUNNEL_TOKEN=""
  CONN_EPOCH=""
  claim_vars_clear
}

# Start unpaired for a new origin: identity, claim record AND any code
# queued in the drop file (accepted by /api/pair for the old origin) are
# discarded, durably, BEFORE the new origin is published -- a crash in
# between redoes the reset on the next start.
origin_reset() {
  clear_identity
  if [ -e "$PAIR_DIR/code" ] || [ -L "$PAIR_DIR/code" ]; then
    if ! durable_rm "$PAIR_DIR/code"; then
      log "ERROR: could not discard the queued pairing code for the old API origin"
      exit 1
    fi
    log "Discarded a queued pairing code from the old API origin"
  fi
}

identity_present() {
  [ -e "$DEVICE_ID_FILE" ] || [ -e "$CLAIMED_FLAG" ] || [ -e "$FETCHED_FLAG" ] || [ -e "$CLAIM_FILE" ]
}

# Identity, claim record and queued code belong to the API origin
# they were made against. A changed api-base
# starts unpaired: the old deviceId is never reconciled and no old code
# is sent to the new origin. Upgrade (no api-origin yet, identity
# present): the identity is kept only if the old state-dir api-base
# names the current base; otherwise (absent, symlink, different) the
# device starts unpaired. The decision is published (api-origin,
# durable) BEFORE the legacy file is removed, and a later start finishes
# a removal a stop interrupted -- so no stop in between can leave an
# identity without either record (which would read as untrusted).
check_origin() {
  local prev=""
  if [ -f "$ORIGIN_FILE" ]; then read -r prev < "$ORIGIN_FILE" || prev=""; fi
  if [ "$prev" != "$API_BASE" ]; then
    ai_clear
    origin_decide "$prev"
    if ! write_file_durable "$ORIGIN_FILE" "$API_BASE"; then
      log "ERROR: could not persist the API origin"
      exit 1
    fi
  fi
  if [ -e "$LEGACY_API_BASE_FILE" ] || [ -L "$LEGACY_API_BASE_FILE" ]; then
    durable_rm "$LEGACY_API_BASE_FILE" 2>/dev/null ||
      log "WARNING: could not remove the legacy api-base record (retried at next start)"
  fi
  ACTIVE_ORIGIN="$API_BASE"
}

# check_origin, no published origin for API_BASE yet: decide whether the
# local identity, claim record and queued code may stay.
origin_decide() {
  local prev="$1" legacy=""
  if [ -n "$prev" ]; then
    log "API base changed ($prev -> $API_BASE): local identity, pending claim and queued code belong to the old origin -- starting unpaired"
    origin_reset
  elif identity_present; then
    if [ -f "$LEGACY_API_BASE_FILE" ] && [ ! -L "$LEGACY_API_BASE_FILE" ]; then
      legacy="$(head -c 512 "$LEGACY_API_BASE_FILE" | head -n1 | tr -d '[:space:]')" || legacy=""
    fi
    if [ -n "$legacy" ] && [ "$legacy" = "$API_BASE" ]; then
      log "No recorded API origin; the legacy record names $API_BASE -- keeping the existing identity"
    else
      log "No recorded API origin and no matching legacy record for the existing identity -- starting unpaired"
      origin_reset
    fi
  fi
}

# Read identity at the top of every main-loop pass.
#  * has-fetched without claimed: leftover of an interrupted clear, must
#    not arm the kill-switch for the next identity -> removed.
#  * claimed while a claim record exists: if the marker names the
#    record's id, an interrupted finalisation (claim_succeeded) is
#    completed; otherwise the marker is stale (e.g. left visible by a
#    failed directory fsync before a newer code was taken) -> removed
#    with has-fetched, and the record is resumed by the claim gate.
#  * claimed without a record: the marker must name the loaded
#    device-id. An empty marker is from an early version: it is rewritten
#    with the device-id. Anything else cannot authenticate the right
#    identity -> reset to unclaimed.
load_identity() {
  local marker=""
  DEVICE_ID=""
  if [ -f "$DEVICE_ID_FILE" ] && [ -s "$DEVICE_ID_FILE" ]; then
    DEVICE_ID="$(head -n1 "$DEVICE_ID_FILE" | tr -d '[:space:]')" || DEVICE_ID=""
  fi
  if [ ! -f "$CLAIMED_FLAG" ]; then
    rm -f "$FETCHED_FLAG"
    return 0
  fi
  marker="$(head -c 64 "$CLAIMED_FLAG" | tr -d '[:space:]')" || marker=""
  if claim_load; then
    if [ -n "$marker" ] && [ "$marker" = "$CL_ID" ]; then
      log "Pairing for $CL_ID was confirmed -- finishing it"
      DEVICE_ID="$CL_ID"
      if claim_succeeded; then
        log "Device identity: $DEVICE_ID"
        return 0
      fi
      log "ERROR: could not finish publishing the pairing -- retrying after restart"
      exit 1
    fi
    log "claimed marker does not belong to the claim for $CL_ID -- resuming that claim"
    if ! durable_rm "$CLAIMED_FLAG" || ! durable_rm "$FETCHED_FLAG"; then
      log "ERROR: could not remove the stale claimed marker"
      exit 1
    fi
    DEVICE_ID="$CL_ID"
    return 0
  fi
  if ! [[ "$DEVICE_ID" =~ $UUID_RE ]]; then
    log "claimed flag without a valid device-id -- resetting to unclaimed"
    clear_identity
    return 0
  fi
  if [ -z "$marker" ]; then
    log "Empty claimed marker of an early version -- binding it to $DEVICE_ID"
    write_file_durable "$CLAIMED_FLAG" "$DEVICE_ID" || log "WARNING: could not rewrite the claimed marker"
  elif [ "$marker" != "$DEVICE_ID" ]; then
    log "claimed marker belongs to another device id -- resetting to unclaimed"
    clear_identity
    return 0
  fi
  # A claimed marker naming this id is
  # proof of a claim success, so has-fetched is armed -- a device paired
  # by an early version that never fetched a token goes through the revoke
  # confirmation to idle when its row is deleted, instead of looping on
  # "401 pre-first-fetch".
  if [ ! -e "$FETCHED_FLAG" ] && ! durable_touch "$FETCHED_FLAG"; then
    log "ERROR: could not persist has-fetched -- retrying after restart"
    exit 1
  fi
  log "Device identity: $DEVICE_ID"
}

# Install-time Ed25519 public key, raw 32 bytes, base64url no pad.
public_key_b64url() {
  if [ -z "$PUBLIC_KEY" ]; then
    PUBLIC_KEY="$(openssl pkey -in "$KEY_FILE" -pubout -outform DER | tail -c 32 | basenc --base64url | tr -d '=')"
  fi
  printf '%s' "$PUBLIC_KEY"
}

# -- 3. Claim gate (pre-pair idle; no token polling) --------------
# Unclaimed devices get uniform 401 from token (anti-enumeration, by
# design) -- so we NEVER poll token pre-claim. Idle on the code file
# volumio drops (local stat only, zero network). Retries back off
# (doubling, 60s cap) so a code-spamming volumio can't make this
# wrapper hammer the API.
#
# A NEW code re-registers the SAME install-time public key
# (register is mint-only: the server mints a fresh deviceId; the
# key is the identity). A staged key the sweep aged out (7 days) can no
# longer strand a device. Abandoned staged rows age out via the sweep.
#
# Claim reconciliation: the server commits
# (burns the code, binds the key) before it provisions the tunnel, so a
# timeout or 5xx can hide a committed claim. The claim is therefore
# RETRIED for the same deviceId + code, with a fresh challenge, until a
# terminal result: 200 (paired -- the server answers a replay of a claim
# this device already won with the same 200) or a terminal 400
# (claim_attempt). Only a terminal result releases the deviceId.

# -- claim record (CLAIM_FILE) -----------------------------------------
# One line, replaced atomically + fsynced (write_file_durable):
#   v3 <state> <origin> <deviceId> <code> <bootId> <deadlineUptime>
#      <deadlineWall> <ambiguous> <inflight> <store>
# <store> is the data store of the server the last claim
# was signed for ("-" before any), persisted with inflight=1 BEFORE the
# claim is sent, so a finalisation finished after a restart still pins
# the identity to it. A v2 record (an older version's; no store) still loads.
# state pending|expired|final ("final": the server confirmed the claim,
# publishing it locally is not finished -- no more network, no expiry,
# no new code until it is). "inflight" is persisted as 1 BEFORE each
# claim is dispatched and back to 0 once its response is classified, so
# a restart mid-request counts as "sent, outcome unknown" while a known
# non-commit (a 429, a failed challenge) stays unambiguous.
claim_vars_clear() {
  CL_STATE=""; CL_ID=""; CL_CODE=""; CL_BOOT=""; CL_DLU=0; CL_DLW=0; CL_AMBIG=0; CL_INFLIGHT=0; CL_STORE=""
}

claim_save() {
  write_file_durable "$CLAIM_FILE" \
    "v3 $CL_STATE $API_BASE $CL_ID $CL_CODE ${CL_BOOT:--} $CL_DLU $CL_DLW $CL_AMBIG $CL_INFLIGHT ${CL_STORE:--}"
}

claim_remove() {
  claim_vars_clear
  durable_rm "$CLAIM_FILE"
}

# Load the claim record. 0 = a record is loaded (CL_STATE set), 1 = none.
# Unreadable, out-of-range, or another origin's records are discarded.
# Same boot: the uptime deadline stands (bounded by now + TTL), so a
# restart never extends it. Different or unknown boot: uptime restarted,
# so the remaining time comes from the ORIGINAL wall-clock deadline,
# clamped to [0, PAIR_CODE_TTL] (a Pi without an RTC can boot with a
# wrong clock); only the boot id and uptime deadline are rebased, the
# wall deadline is kept. A record left "inflight" means a claim was sent
# and its outcome never seen: it becomes ambiguous.
claim_load() {
  local v st origin id code boot dlu dlw amb infl store rest remaining
  claim_vars_clear
  [ -e "$CLAIM_FILE" ] || return 1
  read -r v st origin id code boot dlu dlw amb infl store rest < "$CLAIM_FILE" || true
  if ! { { [ "${v:-}" = v2 ] && [ -z "${store:-}" ]; } ||
         { [ "${v:-}" = v3 ] && { [ "${store:-}" = - ] || [[ "${store:-}" =~ $STORE_RE ]]; }; }; } ||
     ! [[ "${st:-}" =~ ^(pending|expired|final)$ ]] ||
     ! [[ "${id:-}" =~ $UUID_RE ]] || ! [[ "${code:-}" =~ ^[A-Z0-9]{1,32}$ ]] ||
     ! [[ "${dlu:-}" =~ $DEC_RE ]] || ! [[ "${dlw:-}" =~ $DEC_RE ]] ||
     ! [[ "${amb:-}" =~ ^[01]$ ]] || ! [[ "${infl:-}" =~ ^[01]$ ]] || [ -n "${rest:-}" ]; then
    log "Unreadable claim record -- discarding it"
    durable_rm "$CLAIM_FILE" || log "WARNING: could not durably discard the claim record"
    return 1
  fi
  if [ "${origin:-}" != "$API_BASE" ]; then
    log "Claim record belongs to another API origin (${origin:-?}) -- discarding it"
    durable_rm "$CLAIM_FILE" || log "WARNING: could not durably discard the claim record"
    return 1
  fi
  CL_STATE="$st"; CL_ID="$id"; CL_CODE="$code"; CL_BOOT="$boot"
  CL_DLU="$dlu"; CL_DLW="$dlw"; CL_AMBIG="$amb"; CL_INFLIGHT="$infl"
  if [ "${store:-}" = - ]; then CL_STORE=""; else CL_STORE="${store:-}"; fi
  local dirty=0
  if [ "$CL_INFLIGHT" = 1 ]; then CL_AMBIG=1; CL_INFLIGHT=0; dirty=1; fi
  if [ "$CL_STATE" = pending ]; then
    mono_now; boot_id
    if [ -n "$BOOT" ] && [ "$CL_BOOT" = "$BOOT" ]; then
      if [ "$CL_DLU" -gt $(( NOW + PAIR_CODE_TTL )) ]; then
        CL_DLU=$(( NOW + PAIR_CODE_TTL )); dirty=1
      fi
    else
      wall_now
      remaining=$(( CL_DLW - WALL ))
      if [ "$remaining" -lt 0 ]; then remaining=0; fi
      if [ "$remaining" -gt "$PAIR_CODE_TTL" ]; then remaining="$PAIR_CODE_TTL"; fi
      CL_DLU=$(( NOW + remaining )); CL_BOOT="${BOOT:--}"; dirty=1
    fi
  fi
  if [ "$dirty" = 1 ] && ! claim_save; then
    log "WARNING: could not persist the reloaded claim record"
  fi
  return 0
}

# Start (or restart) a pending claim for a newly received code. The same
# code as an expired record reuses that deviceId and keeps its
# ambiguity; otherwise a fresh register. Every persistence step is
# checked (this runs under `if`, where errexit is off): device-id first,
# fsynced, then the record that references it, fsynced. On any failure
# the caller keeps the code and sends NO claim. BEGIN_FAIL says why
# (register|storage); the previous record stays on disk.
pending_begin() {
  local code="$1" code_at="$2" id
  BEGIN_FAIL=""
  mono_now; wall_now; boot_id
  if [ "$CL_STATE" = expired ] && [ "$CL_CODE" = "$code" ]; then
    log "Same code as an unconfirmed claim -- retrying it for $CL_ID"
    id="$CL_ID"
  else
    api_post /api/devices/register "{\"publicKey\":\"$(public_key_b64url)\"}"
    if [ "$HTTP_CODE" != "200" ]; then BEGIN_FAIL=register; return 1; fi
    id=""
    if json_parse "$HTTP_BODY" deviceId; then id="$(json_str_raw deviceId)"; fi
    if ! [[ "$id" =~ $UUID_RE ]]; then
      log "register returned no usable deviceId"
      HTTP_CODE=000; BEGIN_FAIL=register; return 1
    fi
    log "Registered for this code: $id"
  fi
  if ! write_file_durable "$DEVICE_ID_FILE" "$id"; then
    BEGIN_FAIL=storage; claim_load || true; return 1
  fi
  local prev_state="$CL_STATE" prev_code="$CL_CODE" prev_ambig="$CL_AMBIG"
  CL_STATE=pending; CL_ID="$id"; CL_CODE="$code"; CL_BOOT="${BOOT:--}"
  CL_DLU=$(( code_at + PAIR_CODE_TTL ))
  CL_DLW=$(( WALL + CL_DLU - NOW ))
  CL_INFLIGHT=0
  if [ "$prev_state" = expired ] && [ "$prev_code" = "$code" ]; then CL_AMBIG="$prev_ambig"; else CL_AMBIG=0; CL_STORE=""; fi
  if ! claim_save; then
    BEGIN_FAIL=storage; claim_load || true; return 1
  fi
  DEVICE_ID="$id"
  return 0
}

# One claim attempt for the pending (deviceId, code), fresh challenge.
# Classifies into CLAIM_OUTCOME:
#   paired    200
#   rejected  terminal -- the server says this (deviceId, code) is not
#             committed and can never commit:
#               * HTTP 400 + top-level error "code_invalid" (always);
#               * before any outcome was unknown, any 4xx other than
#                 429 and other than 400 "auth_failed" (that request did
#                 not commit and no earlier one can have), unless the
#                 player's name may be why (own_name_failed): retry
#   retry     everything else: 429/5xx/network, a failed challenge,
#             400 "auth_failed" (retryable), or -- once an outcome
#             was unknown -- any other 4xx (today's server answers a
#             replay of a committed claim with its uniform 400)
#   storage   the in-flight marker could not be persisted: nothing sent
# A network failure or 5xx after the claim was sent marks it ambiguous.
claim_attempt() {
  DEVICE_ID="$CL_ID"
  own_name_read
  CLAIM_STAGE=challenge
  if ! get_signed_challenge claim; then
    # Nothing was sent: a known non-commit (ambiguity unchanged).
    if [ -n "$SERVER_MISMATCH" ]; then CLAIM_OUTCOME=mismatch; else CLAIM_OUTCOME=retry; fi
    return 0
  fi
  # The store of the server this claim goes to: persisted in the record
  # with inflight=1, before the claim is sent; recorded on success.
  CL_STORE="$CHALLENGE_STORE"
  CL_INFLIGHT=1
  if ! claim_save; then
    CL_INFLIGHT=0
    CLAIM_OUTCOME=storage
    return 0
  fi
  CLAIM_STAGE=claim
  api_post /api/devices/claim \
    "{\"code\":\"$CL_CODE\",\"deviceId\":\"$CL_ID\",\"challenge\":\"$CHALLENGE\",\"signature\":\"$SIGNATURE\",\"sig\":\"v1\",\"store\":\"$CHALLENGE_STORE\"$OWN_NAME}"
  local err=""
  if [ "$HTTP_CODE" != 200 ] && json_parse "$HTTP_BODY" error; then
    if json_str_is error code_invalid; then err=code_invalid
    elif json_str_is error auth_failed; then err=auth_failed
    fi
  fi
  case "$HTTP_CODE" in
    200)
      # Only the agreed object for THIS claim counts: strict JSON,
      # deviceId = the pending id, name a string, hostname a string or
      # null. Any other 200 (a gateway page, a wrong id) proves nothing:
      # outcome unknown, the record is kept and the claim retried.
      if json_parse "$HTTP_BODY" deviceId name hostname && json_str_is deviceId "$CL_ID" &&
         [ "${JT[name]:-}" = string ] &&
         { [ "${JT[hostname]:-}" = string ] || [ "${JT[hostname]:-}" = null ]; }; then
        CLAIM_OUTCOME=paired
        OWN_NAME_FAILS=0
      else
        CLAIM_STAGE="claim (unexpected 200 body)"
        CLAIM_OUTCOME=retry; CL_AMBIG=1
        own_name_failed || true
      fi
      ;;
    429) CLAIM_OUTCOME=retry; own_name_failed || true ;;
    000|5??) CLAIM_OUTCOME=retry; CL_AMBIG=1; own_name_failed || true ;;
    4??)
      if [ "$HTTP_CODE" = 400 ] && [ "$err" = code_invalid ]; then
        CLAIM_OUTCOME=rejected
      elif [ "$HTTP_CODE" = 400 ] && [ "$err" = auth_failed ]; then
        CLAIM_OUTCOME=retry
      elif own_name_failed; then
        CLAIM_OUTCOME=retry
      elif [ "$CL_AMBIG" != 1 ]; then
        CLAIM_OUTCOME=rejected
      else
        CLAIM_OUTCOME=retry
      fi
      ;;
    *) CLAIM_OUTCOME=retry ;;
  esac
  CL_INFLIGHT=0
  if [ "$CLAIM_OUTCOME" = retry ] && ! claim_save; then
    log "WARNING: could not persist the claim record after the attempt (a restart will treat it as ambiguous)"
  fi
}

# Paired: publish the id and the claimed state as one unit -- device-id
# (normally already this id, pending_begin) then the claimed marker
# CONTAINING the id, then has-fetched, each durable -- and only then
# retire the record. 1 = not durable yet (the caller keeps the record,
# see claim_finalise; load_identity resolves a marker left visible by a
# failed dir fsync).
# A claim 200 is a server-
# confirmed success, so has-fetched is armed here: from now on a token
# 401 goes through the two-401 confirmation and back to idle (a device
# deleted before its first token 200 no longer loops on "401
# pre-first-fetch" forever).
# The store the claim succeeded in is recorded before
# the marker. It is known only in the process that saw the 200 (a
# finalisation finished after a restart has none): such an identity
# adopts the store on its first token 200 (fetch_token).
claim_succeeded() {
  write_file_durable "$DEVICE_ID_FILE" "$CL_ID" || return 1
  if [ -n "${CL_STORE:-}" ]; then store_save "$CL_ID" "$CL_STORE" || return 1; fi
  write_file_durable "$CLAIMED_FLAG" "$CL_ID" || return 1
  durable_touch "$FETCHED_FLAG" || return 1
  if ! claim_remove; then
    log "WARNING: could not remove the claim record (claimed marker is durable)"
  fi
  return 0
}

# The server confirmed the claim but it is not durable locally: record
# state "final" (best effort) and retry the LOCAL publish only -- no
# network, no expiry, no new code -- until it is.
claim_finalise() {
  local backoff=5
  CL_STATE=final; CL_INFLIGHT=0
  claim_save || log "WARNING: could not persist the final claim record"
  until claim_succeeded; do
    log "Pairing confirmed but not yet stored -- retrying in ${backoff}s (no new code accepted)"
    status_write claiming "local storage error -- finishing pairing"
    sleep "$backoff"
    backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
  done
  log "Claim succeeded -- device paired"
}

# Sleep up to $1 s, but never past the pending deadline.
sleep_capped() {
  local s="$1"
  mono_now
  if [ "$CL_STATE" = pending ] && [ $(( CL_DLU - NOW )) -lt "$s" ]; then
    s=$(( CL_DLU - NOW ))
  fi
  if [ "$s" -gt 0 ]; then sleep "$s"; fi
}

# Read and consume the pairing-code drop. It is the target text of a
# symlink: Volumio's web server serves files to the home network, and a
# code belongs to whoever claims it first. The link is read with readlink,
# never followed. Anything else there (an older plugin's file) is deleted
# unread and counts as untagged.
# The drop is "origin <api-base>\n<code>" (litgui.js tags it with
# the API base it was entered for). A tag other than API_BASE byte for
# byte (CODE_DROP=origin) or no tag at all (CODE_DROP=untagged: a
# older plugin, whose origin can't be established -- including a
# publisher that renames its file in after an origin change) is
# discarded, never sent. The file is read once.
# Code normalisation (the same in litgui.js and on the server):
# delete every character outside
# ASCII [A-Za-z0-9], then ASCII-uppercase; valid iff 1-32 characters.
# A drop over 512 bytes is invalid (CODE_IN="", CODE_DROP=invalid).
take_code() {
  local content="" first
  CODE_IN=""; CODE_DROP=""
  if [ -L "$PAIR_DIR/code" ]; then
    # (readlink fails, and reads nothing, if the link was just replaced by a file)
    content="$(readlink -- "$PAIR_DIR/code")" || content=""
  elif [ ! -e "$PAIR_DIR/code" ]; then
    return 1
  fi
  rm -f -- "$PAIR_DIR/code" 2>/dev/null || return 1
  if [ "${#content}" -gt 512 ]; then CODE_DROP=invalid; return 0; fi
  first="${content%%$'\n'*}"
  if [ "$first" = "$content" ] || [[ "$first" != "origin "* ]]; then CODE_DROP=untagged; return 0; fi
  if [ "${first#origin }" != "$API_BASE" ]; then CODE_DROP=origin; return 0; fi
  CODE_IN="$(printf '%s' "${content#*$'\n'}" | LC_ALL=C tr -cd 'A-Za-z0-9' | LC_ALL=C tr 'a-z' 'A-Z')" || CODE_IN=""
  if [ "${#CODE_IN}" -gt 32 ]; then CODE_IN=""; fi
  [ -n "$CODE_IN" ] || CODE_DROP=invalid
  return 0
}

claim_gate() {
  local backoff=5 code="" code_at=0
  # No AI token while unpaired (idle)
  ai_clear
  # A claim record left by an earlier run is resumed BEFORE any
  # pairable status is published.
  if claim_load; then
    DEVICE_ID="$CL_ID"
    if [ "$CL_STATE" = final ]; then
      log "Pairing for $CL_ID was confirmed -- finishing it"
      status_write claiming "finishing pairing"
      claim_finalise
      return 0
    elif [ "$CL_STATE" = pending ]; then
      log "Resuming the pending claim for $CL_ID"
      status_write claiming "confirming pairing with server"
    else
      status_write error "pairing not confirmed -- enter the code again or a new one"
    fi
  else
    log "Not claimed -- waiting for pairing code at $PAIR_DIR/code"
    status_write idle "${1:-waiting for pairing code}"
  fi
  while :; do
    if [ "$CL_STATE" = pending ]; then
      mono_now
      if [ "$NOW" -ge "$CL_DLU" ]; then
        log "Claim for $CL_ID not confirmed before its deadline -- giving up for now"
        CL_STATE=expired
        claim_save || log "WARNING: could not persist the expired claim record"
        status_write error "pairing not confirmed -- enter the code again or a new one"
        backoff=5
        continue
      fi
      if [ "$CL_AMBIG" = 1 ]; then
        status_write claiming "confirming pairing with server"
      else
        status_write claiming "code received"
      fi
      HTTP_DEADLINE="$CL_DLU"
      claim_attempt
      HTTP_DEADLINE=0
      case "$CLAIM_OUTCOME" in
        paired)
          if claim_succeeded; then
            log "Claim succeeded -- device paired"
            return 0
          fi
          claim_finalise
          return 0
          ;;
        rejected)
          log "Claim rejected (HTTP $HTTP_CODE)"
          claim_remove || log "WARNING: could not remove the rejected claim record"
          status_write error "claim failed HTTP $HTTP_CODE"
          ;;
        storage)
          log "Could not persist the claim before sending it -- not sent, retrying in ${backoff}s"
          status_write claiming "local storage error -- retrying"
          ;;
        mismatch) report_mismatch "$backoff" ;;
        retry)
          log "Claim not confirmed ($CLAIM_STAGE HTTP $HTTP_CODE${HTTP_FAULT:+, $HTTP_FAULT response}) -- retrying for $CL_ID in ${backoff}s"
          ;;
      esac
      sleep_capped "$backoff"
      backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
      continue
    fi
    if take_code; then
      code="$CODE_IN"
      mono_now
      code_at=$NOW
      case "$CODE_DROP" in
        origin)
          log "Discarded a pairing code queued for another API origin"
          status_write error "pairing code was for another server -- enter it again"
          continue ;;
        untagged)
          log "Discarded an untagged pairing code (queued by an older plugin)"
          status_write error "enter the pairing code again"
          continue ;;
        invalid)
          status_write error "claim prep failed (invalid code)"
          continue ;;
      esac
    elif [ -z "$code" ]; then
      sleep 5
      continue
    fi
    mono_now
    if [ $(( NOW - code_at )) -ge "$PAIR_CODE_TTL" ]; then
      log "Pairing code expired before it could be registered -- dropping it"
      status_write error "pairing code expired -- enter a new one"
      code=""
      continue
    fi
    status_write claiming "code received"
    if pending_begin "$code" "$code_at"; then
      code=""
      backoff=5
      continue
    fi
    if [ "$BEGIN_FAIL" = storage ]; then
      log "Could not persist the claim identity -- keeping the code, nothing sent, retry in ${backoff}s"
      status_write claiming "local storage error -- retrying"
    else
      log "Register failed (HTTP $HTTP_CODE) -- keeping the code, retry in ${backoff}s"
      status_write claiming "server busy -- retrying"
    fi
    sleep "$backoff"
    backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
  done
}

# -- 4. Token fetch (challenge-response) --------------------------
# ONE handler classifies every token response -- the initial fetch,
# every recheck and the revoke confirmation -- into
# TOKEN_RESULT; callers act on the word:
#   ok          200 with a valid tunnelToken: TUNNEL_TOKEN, DEVICE_NAME
#               and NEW_EPOCH (connEpoch, "" if absent) are set
#   malformed   200 that is not strict JSON or lacks a valid tunnelToken
#   revoked     401 once has-fetched is armed: by a claim 200 or a valid
#               claimed marker at load (kill-switch)
#   unauth      401 while has-fetched is not armed -- no claim success
#               is known (never a kill-switch)
#   retry       503: authed but tunnel not provisioned (TOKEN_BOUND=1),
#               or the API's fail-closed limiter -- always retry
#   nochallenge challenge request failed (network/limiter/5xx)
#   mismatch    the challenge 200 named no / another signing origin:
#               nothing was signed or sent (never a 401, never clears)
#   lapsed      402 with a top-level "lapsed": true and a string
#               "code": authenticated, remote access suspended (account
#               not entitled, or the device beyond the plan's limit).
#               LAPSED_CODE / LAPSED_WAIT are set. Callers stop the
#               tunnel, KEEP identity, poll at LAPSED_WAIT and resume on
#               the next ok. Never "revoked": only the confirmed revoke
#               401 may clear identity.
#   other       anything else (network 000, other 4xx/5xx, a 402
#               without the flag)
#   named       "other" or "malformed", but the player's name in the
#               request may be why (own_name_failed; set by
#               token_request): inconclusive, tried again
handle_token_response() {
  NEW_EPOCH=""
  TOKEN_BOUND=""
  case "$HTTP_CODE" in
    200)
      local tok
      if ! json_parse "$HTTP_BODY" tunnelToken name connEpoch \
          aiToken aiTokenExp aiRouteKey aiRouteKeyNext aiOwner aiPairEpoch aiIat; then
        TOKEN_RESULT=malformed
        ai_clear
        return 0
      fi
      tok="$(json_str_raw tunnelToken)"
      if ! [[ "$tok" =~ ^[A-Za-z0-9+/=_.-]+$ ]] || [ "${#tok}" -gt 8192 ]; then
        TOKEN_RESULT=malformed
        ai_clear
        return 0
      fi
      # The AI fields (fail-soft: never changes TOKEN_RESULT)
      ai_write
      TUNNEL_TOKEN="$tok"
      DEVICE_NAME="$(json_str_raw name)"
      if [ "${JT[connEpoch]:-}" = number ] && [[ "${JR[connEpoch]}" =~ ^(0|[1-9][0-9]{0,17})$ ]]; then
        NEW_EPOCH="${JR[connEpoch]}"
      fi
      TOKEN_RESULT=ok
      ;;
    401)
      if [ -f "$FETCHED_FLAG" ]; then TOKEN_RESULT=revoked; else TOKEN_RESULT=unauth; fi
      ai_clear
      ;;
    503)
      TOKEN_RESULT=retry
      # The server's authenticated "bound, tunnel not
      # provisioned yet" 503 carries a top-level boolean "bound": true;
      # the limiter/middleware 503s never do.
      if json_parse "$HTTP_BODY" bound && [ "${JT[bound]:-}" = true ]; then
        TOKEN_BOUND=1
      fi
      ;;
    402)
      TOKEN_RESULT=other
      ai_clear
      if json_parse "$HTTP_BODY" lapsed code && [ "${JT[lapsed]:-}" = true ] && [ "${JT[code]:-}" = string ]; then
        TOKEN_RESULT=lapsed
        if json_str_is code subscription_required; then LAPSED_CODE=subscription_required
        elif json_str_is code device_limit; then LAPSED_CODE=device_limit
        else LAPSED_CODE=suspended; fi
        LAPSED_WAIT="$RECHECK_INTERVAL"
        if [ -n "$HTTP_RETRY_AFTER" ]; then
          LAPSED_WAIT="$HTTP_RETRY_AFTER"
          if [ "$LAPSED_WAIT" -lt "$LAPSED_WAIT_MIN" ]; then LAPSED_WAIT="$LAPSED_WAIT_MIN"; fi
          if [ "$LAPSED_WAIT" -gt "$LAPSED_WAIT_MAX" ]; then LAPSED_WAIT="$LAPSED_WAIT_MAX"; fi
        fi
      fi
      ;;
    *)   TOKEN_RESULT=other ;;
  esac
}

# Record a lapsed answer (tunnel already down): status
# "lapsed" with the reason as detail; one log line per transition.
lapsed_enter() {
  if [ "$LAPSED_STATE" != "$LAPSED_CODE" ]; then
    log "Remote access suspended by the server ($LAPSED_CODE) -- tunnel stopped, identity kept; checking again every ${LAPSED_WAIT}s"
    LAPSED_STATE="$LAPSED_CODE"
  fi
  status_write lapsed "$LAPSED_CODE"
}

# Fresh challenge -> signed token request -> handle_token_response.
# An identity without a recorded store (paired
# by an older version, or finalised after a restart) adopts the store of the
# challenge behind its first token 200; a failed write is retried on
# the next 200.
clock_jumped() {
  local moved
  mono_now; wall_now
  moved=$(( WALL - NOW - CLOCK_OFFSET ))
  [ "${moved#-}" -gt "$CLOCK_JUMP" ]
}

# A 401 to a request with the player's name counts for nothing: the same
# request without it decides, at once. Only that one can stop the tunnel
# or unlink the player.
fetch_token() {
  token_request
  case "$TOKEN_RESULT" in revoked|unauth) ;; *) return 0 ;; esac
  [ -n "$OWN_NAME" ] || return 0
  log "HTTP 401 to a request with the player's name -- asking again without it"
  OWN_NAME_OFF=1
  token_request
  # the same answer without it: the name isn't why, a new link may use it
  case "$TOKEN_RESULT" in revoked|unauth) OWN_NAME_OFF=""; OWN_NAME_FAILS=0 ;; esac
}

token_request() {
  mono_now; wall_now; CLOCK_OFFSET=$(( WALL - NOW ))
  own_name_read
  if ! get_signed_challenge token; then
    if [ -n "$SERVER_MISMATCH" ]; then TOKEN_RESULT=mismatch; else TOKEN_RESULT=nochallenge; fi
    return 0
  fi
  api_post /api/devices/token \
    "{\"deviceId\":\"$DEVICE_ID\",\"challenge\":\"$CHALLENGE\",\"signature\":\"$SIGNATURE\",\"sig\":\"v1\",\"store\":\"$CHALLENGE_STORE\"$OWN_NAME}"
  handle_token_response
  case "$TOKEN_RESULT" in
    ok|lapsed) OWN_NAME_FAILS=0 ;;
    retry) if [ "$TOKEN_BOUND" = 1 ]; then OWN_NAME_FAILS=0; else own_name_failed || true; fi ;;
    other|malformed) if own_name_failed; then TOKEN_RESULT=named; fi ;;
  esac
  if [ "$TOKEN_RESULT" = ok ] && [ -z "$STORE_ID" ] && [ -n "$CHALLENGE_STORE" ]; then
    if store_save "$DEVICE_ID" "$CHALLENGE_STORE"; then
      log "Recorded the server data store for this identity (${STORE_ID:0:8})"
    else
      log "WARNING: could not record the server data store (retried on the next token 200)"
    fi
  fi
}

# Record a token 200's connEpoch. Returns 0 only when the
# value CHANGED from a remembered one (restart due). Absent = no action;
# the first value seen is the baseline. Opaque: inequality only.
conn_epoch_changed() {
  local e="$1"
  [ -n "$e" ] || return 1
  if [ -z "$CONN_EPOCH" ]; then
    CONN_EPOCH="$e"
    return 1
  fi
  [ "$e" != "$CONN_EPOCH" ] || return 1
  CONN_EPOCH="$e"
  return 0
}

# Called after a revoke 401, with the tunnel already DOWN
# (the 401 is the kill-switch; fail closed). Identity is kept while
# confirming. After REVOKE_CONFIRM_DELAY, a fresh challenge + token
# fetch decides (CONFIRM_RESULT):
#   cleared  second 401: identity cleared, back to idle
#   ok       200: spurious 401; token/name/epoch set, resume
#   result   503 (back to the token loop): TOKEN_RESULT=retry is
#            handled by acquire_token's common arms (from
#            supervise via TOKEN_CARRY, without a new fetch), so a
#            bound 503 is paced by its Retry-After and ends "lapsed", a
#            generic 503 while lapsed keeps "lapsed" and LAPSED_WAIT
#   token    a 402 lapsed: authenticated, so the revoke is not
#            confirmed -- identity kept, the token loop waits LAPSED_WAIT
# Anything else is inconclusive: retry at the same pace, never clear.
confirm_revoke() {
  log "Device REVOKED by server (401) -- tunnel stopped; confirming in ${REVOKE_CONFIRM_DELAY}s"
  status_write revoked "verifying with server"
  while :; do
    mono_now
    sleep_until $(( NOW + REVOKE_CONFIRM_DELAY ))
    fetch_token
    case "$TOKEN_RESULT" in
      revoked)
        log "Revoke CONFIRMED (second 401) -- clearing identity; re-pair with a new code"
        # A code left from before was never meant for this moment.
        rm -f -- "$PAIR_DIR/code" 2>/dev/null || log "WARNING: could not discard a queued pairing code"
        clear_identity
        LAPSED_STATE=""
        IDLE_DETAIL="access revoked -- enter a new pairing code"
        boot_id; mono_now
        UNLINKED_AT="$BOOT $NOW"
        { echo "$UNLINKED_AT" > "$RUN_DIR/unlinked"; } 2>/dev/null || true
        CONFIRM_RESULT=cleared
        return 0
        ;;
      ok)
        log "Revoke NOT confirmed (200) -- resuming"
        CONFIRM_RESULT=ok
        return 0
        ;;
      retry)
        # A 503 resumes. Only a "bound": true 503 is
        # authenticated; any other 503 (limiter, middleware) proves
        # nothing either way.
        # Both 503 outcomes go through acquire_token's common
        # token-result handling (lapsed rules, LAPSED_STATE, pacing, status).
        if [ "$TOKEN_BOUND" = 1 ]; then
          log "Revoke NOT confirmed (503, bound: authenticated, tunnel not provisioned) -- identity kept"
        else
          log "Revoke NOT confirmed (503, not authenticated -- inconclusive) -- identity kept"
        fi
        CONFIRM_RESULT=result
        return 0
        ;;
      lapsed)
        log "Revoke NOT confirmed (402: authenticated, remote access suspended) -- identity kept"
        lapsed_enter
        LAPSED_PENDING="$LAPSED_WAIT"
        CONFIRM_RESULT=token
        return 0
        ;;
      mismatch) report_mismatch "$REVOKE_CONFIRM_DELAY" revoked ;;
      *)
        log "Revoke confirmation inconclusive ($TOKEN_RESULT, HTTP $HTTP_CODE) -- identity kept, retrying"
        ;;
    esac
  done
}

#   ok              -> tunnel token held, baseline epoch recorded
#   malformed/other -> exit 1 (systemd restarts)
#   revoked         -> confirm_revoke: cleared -> LOOP_NEXT=claim;
#                      ok -> token held; token(503) -> keep looping
#   unauth          -> log + slow retry (has-fetched vanished after
#                      load_identity armed it; never clears anything)
#   lapsed          -> status lapsed, wait LAPSED_WAIT, fetch again: no
#                      exit, no backoff growth, identity kept; a wait
#                      handed over by supervise/confirm_revoke
#                      (LAPSED_PENDING) is served before the first fetch
#   mismatch        -> server_mismatch (non-pairable), backoff
#   retry/nochallenge -> backoff (a bound 503's Retry-After, capped, wins)
#   named           -> backoff (the player's name may be why)
# has-fetched is already armed here: by claim_succeeded, or by
# load_identity for any valid claimed marker.
acquire_token() {
  store_load
  # (once per identity pass: the window in which a wrong database behind
  # the right origin could still answer the 401s that clear it)
  [ -n "$STORE_ID" ] || log "Server data store unknown for this identity -- will adopt it on the first token 200"
  # (a lapsed device keeps its "lapsed" status until another answer)
  [ -n "$LAPSED_PENDING" ] || status_write waiting-tunnel "claimed; fetching token"
  local backoff=5 wait
  while :; do
    if [ -n "$LAPSED_PENDING" ]; then
      wait="$LAPSED_PENDING"
      LAPSED_PENDING=""
      sleep_for "$wait"
    fi
    if [ -n "$TOKEN_CARRY" ]; then
      TOKEN_CARRY="" # a revoke confirmation's 503 from supervise: handle it, do not refetch
    else
      fetch_token
    fi
    if [ "$TOKEN_RESULT" = "revoked" ]; then
      confirm_revoke
      case "$CONFIRM_RESULT" in
        cleared) LOOP_NEXT=claim; return 0 ;;
        ok)      TOKEN_RESULT=ok ;;
        result)  ;; # the confirmation's 503 (TOKEN_RESULT=retry): handled below like any fetch
        token)
          [ -n "$LAPSED_PENDING" ] || status_write waiting-tunnel "tunnel not provisioned"
          continue
          ;;
      esac
    fi
    # Once a flagged 402 is known, every inconclusive answer (a 503 without
    # "bound", 429, timeout, network, a failed challenge, a malformed 200) keeps the state
    # "lapsed", the connector stopped and the clamped lapsed wait -- never exit 1, never the
    # 5 s retry. Authoritative answers stay distinct: 200 (recovery), a bound 503
    # (authenticated, access ok), 402 (still lapsed), 401 (revoke confirmation), mismatch.
    if [ -n "$LAPSED_STATE" ]; then
      case "$TOKEN_RESULT" in
        retry|nochallenge|other|named|malformed)
          if [ "$TOKEN_RESULT" != retry ] || [ "$TOKEN_BOUND" != 1 ]; then
            log "token fetch inconclusive while suspended ($TOKEN_RESULT, HTTP $HTTP_CODE) -- tunnel stays down, retry in ${LAPSED_WAIT}s"
            status_write lapsed "$LAPSED_STATE"
            sleep_for "$LAPSED_WAIT"
            continue
          fi
          # a bound 503 is authenticated: access is ok again, only the tunnel is pending
          log "Remote access restored by the server -- waiting for the tunnel"
          LAPSED_STATE=""
          ;;
      esac
    fi
    case "$TOKEN_RESULT" in
      ok)
        conn_epoch_changed "$NEW_EPOCH" || true
        if [ -n "$LAPSED_STATE" ]; then
          log "Remote access restored by the server -- starting the tunnel"
          LAPSED_STATE=""
        fi
        return 0
        ;;
      lapsed)
        lapsed_enter
        sleep_for "$LAPSED_WAIT"
        ;;
      unauth)
        log "401 before first fetch (unexpected under claim gate) -- slow retry"
        status_write error "401 pre-first-fetch"
        sleep 60
        ;;
      retry)
        # Bound, no tunnel yet: the server re-provisions; keep
        # polling, never time out, never clear identity. The server's
        # Retry-After paces a bound 503 (capped at RETRY_AFTER_MAX).
        bound_retry_wait "$backoff"
        wait="$RA_WAIT"
        if [ "$TOKEN_BOUND" = 1 ]; then
          log "Bound; tunnel not provisioned yet. Retrying in ${wait}s"
          status_write waiting-tunnel "tunnel not provisioned"
        else
          log "Token fetch unavailable (503). Retrying in ${wait}s"
          status_write waiting-tunnel "server busy -- retrying"
        fi
        sleep_for "$wait"
        backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
        ;;
      nochallenge)
        log "challenge unavailable (HTTP $HTTP_CODE), retrying in ${backoff}s"
        sleep "$backoff"
        backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
        ;;
      named)
        log "token fetch failed (HTTP $HTTP_CODE), retrying in ${backoff}s"
        sleep "$backoff"
        backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
        ;;
      mismatch)
        report_mismatch "$backoff"
        sleep "$backoff"
        backoff=$(( backoff * 2 )); if [ "$backoff" -gt 60 ]; then backoff=60; fi
        ;;
      *)
        log "ERROR: token fetch failed ($TOKEN_RESULT, HTTP $HTTP_CODE)"
        exit 1
        ;;
    esac
  done
}

# -- cloudflared child control -------------------------------------
# Token via env (TUNNEL_TOKEN), never argv -- /proc/<pid>/cmdline
# is world-readable; /proc/<pid>/environ is owner-only.
# NO_AUTOUPDATE: without it cloudflared replaces its own file 24 hours
# after each start and ends; the pin below then refuses that file, and
# remote access is gone until the pinned one is downloaded again.
# The binary lives in a service-writable dir, so its sha256 is
# re-verified immediately before EVERY launch (boot, spurious-401
# resume, epoch restart); a mismatch exits 1 and the next start
# re-downloads it. This NARROWS the swap window, it does not close it:
# the service UID can still replace the file between this check and
# the exec (closing it needs a root-owned copy). A TERM arriving
# while the child is being spawned is recorded (on_term) and honoured
# once CF_PID is known, so the new connector is never orphaned.
start_tunnel() {
  if ! verify "$CF_BIN"; then
    log "ERROR: cloudflared fails its sha256 pin before launch -- refusing to run it"
    status_write error "cloudflared failed pin verification"
    exit 1
  fi
  CF_READY=""; LOST_SINCE=""; LOST=""; NO_ANSWER=0
  LAUNCHING=1
  TUNNEL_TOKEN="$TUNNEL_TOKEN" TUNNEL_GRACE_PERIOD="$CF_GRACE_PERIOD" NO_AUTOUPDATE=true "$CF_BIN" tunnel run &
  CF_PID=$!
  LAUNCHING=0
  if [ "$STOP_REQUESTED" = 1 ]; then stop_service; fi
}

# TERM/INT handler (installed in main). Expands CF_PID at signal time,
# so it always stops the CURRENT child (or nothing when none runs).
on_term() {
  if [ "$LAUNCHING" = 1 ]; then
    STOP_REQUESTED=1
    return 0
  fi
  stop_service
}

# The status goes with the service: RUN_DIR stays, and a stopped tunnel must not say that it runs.
stop_service() {
  stop_tunnel
  rm -f -- "$RUN_DIR/status.json" || true
  exit 0
}

# SIGTERM (cloudflared drains for CF_GRACE_PERIOD), SIGKILL after
# CF_STOP_TIMEOUT, then reap. || true guards: under set -e a kill/wait
# on an already-exited child (wait returns e.g. 143) must not abort the
# caller before its status_write/exit.
stop_tunnel() {
  [ -n "$CF_PID" ] || return 0
  kill -TERM "$CF_PID" 2>/dev/null || true
  local i
  for (( i=0; i<CF_STOP_TIMEOUT; i++ )); do
    kill -0 "$CF_PID" 2>/dev/null || break
    sleep 1
  done
  kill -KILL "$CF_PID" 2>/dev/null || true
  wait "$CF_PID" 2>/dev/null || true
  CF_PID=""
}

# The old connector is fully stopped (its sockets severed)
# before the new one starts -- never two at once. CF_PID changes only
# after the old child is reaped; the liveness loop then tracks the new
# one. Single loop, no concurrency: no token fetch can be in flight.
restart_tunnel() {
  stop_tunnel
  start_tunnel
}

# -- Is cloudflared connected? -------------------------------------
# It tells how many connections it has on a port of its own on this
# player (http://localhost:<port>/ready, on by default). The port is the
# first free one of a few, so it is taken from the process's listening
# socket. Where any of this isn't as expected the answer is "not known",
# and nothing is concluded from it. One look can fail on a busy player:
# up to NO_ANSWER_MAX in a row leave a loss as it is.
CF_READY=""   # address:port, "" until found
CF_UP=""      # 1 | 0 | "" not known
LOST_SINCE="" # monotonic: no connection since then
LOST=""       # 1 once that has lasted LOST_FOR
NO_ANSWER=0   # looks in a row without an answer
cf_ready_find() {
  local own sl loc rem st q tr ret uid tout ino rest port
  CF_READY=""
  own=" $(find "$PROC/$CF_PID/fd" -lname 'socket:*' -printf '%l ' 2>/dev/null)" || return 0
  while read -r sl loc rem st q tr ret uid tout ino rest; do
    [ "$st" = 0A ] || continue
    [[ "$own" == *" socket:[$ino] "* ]] || continue
    port="${loc##*:}"
    [[ "$port" =~ ^[0-9A-F]{4}$ ]] || continue
    case "${loc%:*}" in
      0100007F) CF_READY="127.0.0.1:$(( 16#$port ))"; return 0 ;;
      00000000000000000000000001000000) CF_READY="[::1]:$(( 16#$port ))"; return 0 ;;
    esac
  done < <(cat "$PROC/net/tcp" "$PROC/net/tcp6" 2>/dev/null)
}

cf_ready_read() {
  local body
  CF_UP=""
  [ -n "$CF_READY" ] || cf_ready_find
  [ -n "$CF_READY" ] || return 0
  body="$(curl -s --noproxy '*' --max-time 2 "http://$CF_READY/ready" 2>/dev/null | head -c 1024)" || body=""
  if [[ "$body" =~ \"readyConnections\":([0-9]{1,4})[,}] ]]; then
    if [ "${BASH_REMATCH[1]}" = 0 ]; then CF_UP=0; else CF_UP=1; fi
  else
    CF_READY=""
  fi
}

# The page says "Connected" only while that is so.
tunnel_status() {
  if [ -n "$LOST" ]; then status_write waiting-tunnel "connection lost; checking"; else status_write running "tunnel healthy"; fi
}

# Follows CF_UP. 0 = the connection has just been found lost.
LOOKED_AT=""
tunnel_look() {
  mono_now
  if [ -n "$LOOKED_AT" ] && [ $(( NOW - LOOKED_AT )) -lt "$LOOK_EVERY" ]; then return 1; fi
  LOOKED_AT="$NOW"
  cf_ready_read
  if [ -n "$CF_UP" ]; then NO_ANSWER=0; else NO_ANSWER=$(( NO_ANSWER + 1 )); fi
  if [ -z "$CF_UP" ] && [ -n "$LOST_SINCE" ] && [ "$NO_ANSWER" -le "$NO_ANSWER_MAX" ]; then return 1; fi
  if [ "$CF_UP" = 0 ]; then
    [ -n "$LOST_SINCE" ] || LOST_SINCE="$NOW"
    if [ -z "$LOST" ] && [ $(( NOW - LOST_SINCE )) -ge "$LOST_FOR" ]; then
      LOST=1
      log "cloudflared has no connection -- asking the server earlier than usual"
      [ "$TOKEN_RESULT" = mismatch ] || tunnel_status
      return 0
    fi
    return 1
  fi
  LOST_SINCE=""
  if [ -n "$LOST" ]; then
    LOST=""
    if [ -n "$CF_UP" ]; then log "cloudflared is connected again"; else log "cloudflared can't be asked any more whether it is connected"; fi
    [ "$TOKEN_RESULT" = mismatch ] || tunnel_status
  fi
  return 1
}

# Was a recheck asked for (ASKED_FILE)? 0 = yes, and it counts.
ASKED_AT=""
recheck_asked() {
  if [ ! -e "$ASKED_FILE" ] && [ ! -L "$ASKED_FILE" ]; then return 1; fi
  rm -f -- "$ASKED_FILE" 2>/dev/null || true
  mono_now
  if [ -n "$ASKED_AT" ] && [ $(( NOW - ASKED_AT )) -lt "$ASKED_EVERY" ]; then return 1; fi
  ASKED_AT="$NOW"
  log "the player's page led to the dashboard to remove the player -- asking the server earlier than usual"
  return 0
}

# LOST_STEPS, or for a connection that comes and goes less, into STEPS.
LOST_AT=""
LOST_COUNT=0
lost_steps() {
  STEPS=""
  mono_now
  if [ -z "$LOST_AT" ] || [ $(( NOW - LOST_AT )) -ge "$RECHECK_INTERVAL" ]; then
    LOST_AT="$NOW"
    LOST_COUNT=0
    STEPS="$LOST_STEPS"
    return 0
  fi
  LOST_COUNT=$(( LOST_COUNT + 1 ))
  if [ "$LOST_COUNT" -le "$LOST_AGAIN" ]; then STEPS=0; fi
}

# -- 5. Run the tunnel (supervised) -------------------------------
# cloudflared runs as a CHILD, not exec'd -- the wrapper stays
# alive to re-verify with the cloud on a fixed deadline (each poll is
# scheduled RECHECK_INTERVAL after the previous poll STARTED, so HTTP
# time never drifts the cadence):
#   ok             -> still authorized; refresh name in status.json
#                     (renames propagate at this cadence); a changed
#                     connEpoch restarts cloudflared with
#                     THIS response's token, dropping sockets opened
#                     under a revoked/expired session
#   revoked        -> kill cloudflared NOW, then confirm_revoke:
#                     cleared -> back to idle (LOOP_NEXT=claim); ok ->
#                     restart with the new token; 503 -> token loop
#   lapsed         -> stop cloudflared, status lapsed, identity kept;
#                     the token loop takes over after LAPSED_WAIT (no
#                     extra fetch) and restarts the tunnel on its 200
#   anything else  -> cloud-side trouble; NEVER sever a healthy tunnel;
#                     next poll after RECHECK_RETRY, or after a bound
#                     503's Retry-After (capped) when that is later
# Rechecks between two regular ones (LOST_STEPS, ASKED_STEPS) are
# handled in the same way. One answered with 200, or inconclusive, leaves
# the regular one at its time: else all players that were cut off by the
# same outage would ask together from then on.
# If cloudflared exits on its own (e.g. tunnel deleted server-side),
# the wrapper exits 1 -> systemd restarts -> full re-auth loop, which
# lands in revoked/exit-0 if the device is gone (self-healing, no
# death-loop).
supervise() {
  log "Token acquired -- starting cloudflared (supervised)"
  status_write running "tunnel starting"
  start_tunnel
  rm -f -- "$ASKED_FILE" 2>/dev/null || true # (from before)
  # extra_at, STEPS: the next recheck out of turn ("" none), and those after it
  local extra_at="" regular="" STEPS="" new
  # earliest: a set clock never makes fetches follow each other faster than
  # a retry, nor ends a wait the server asked for
  local poll_start next earliest
  mono_now
  next=$(( NOW + RECHECK_INTERVAL ))
  earliest=$(( NOW + RECHECK_RETRY ))
  while :; do
    while mono_now; [ "$NOW" -lt "$next" ] && { [ -z "$extra_at" ] || [ "$NOW" -lt "$extra_at" ]; }; do
      sleep 5
      if ! kill -0 "$CF_PID" 2>/dev/null; then
        log "cloudflared exited -- restarting service for full re-auth"
        status_write error "tunnel process exited"
        exit 1
      fi
      new=""
      mono_now
      if recheck_asked; then new=1; STEPS="$ASKED_STEPS"; fi
      if tunnel_look; then
        local before="$STEPS"
        lost_steps
        if [ -z "$STEPS" ]; then STEPS="$before"; else
          new=$(( 1 + RANDOM % (LOST_SPREAD + 1) ))
          if [ "$STEPS" = 0 ] && [ -n "$before" ]; then STEPS="0 $before"; fi
        fi
      fi
      if [ -n "$new" ]; then
        extra_at=$(( NOW + ${STEPS%% *} + new - 1 ))
        if [ "$extra_at" -lt "$earliest" ]; then extra_at="$earliest"; fi
        if [[ "$STEPS" == *" "* ]]; then STEPS="${STEPS#* }"; else STEPS=""; fi
      fi
      if [ "$next" -gt "$earliest" ] && clock_jumped; then
        log "the system clock was set -- fetching the token now (tunnel stays up)"
        next="$earliest"
      fi
    done
    poll_start=$NOW
    regular=""
    if [ "$NOW" -lt "$next" ]; then regular="$next"; fi
    if [ -n "$extra_at" ] && [ "$NOW" -ge "$extra_at" ]; then
      extra_at=""
      if [ -n "$STEPS" ]; then
        extra_at=$(( poll_start + ${STEPS%% *} ))
        if [[ "$STEPS" == *" "* ]]; then STEPS="${STEPS#* }"; else STEPS=""; fi
      fi
    fi
    next=$(( poll_start + RECHECK_INTERVAL ))
    earliest=$(( poll_start + RECHECK_RETRY ))
    if [ -n "$extra_at" ] && [ "$extra_at" -lt "$earliest" ]; then extra_at="$earliest"; fi
    fetch_token
    case "$TOKEN_RESULT" in
      ok)
        if conn_epoch_changed "$NEW_EPOCH"; then
          log "connEpoch changed -> $CONN_EPOCH: restarting cloudflared (session revoked)"
          status_write running "restarting tunnel (session ended)"
          restart_tunnel
        fi
        tunnel_status
        if [ -n "$regular" ] && [ "$regular" -gt "$earliest" ]; then next="$regular"; fi
        ;;
      revoked)
        stop_tunnel
        confirm_revoke
        case "$CONFIRM_RESULT" in
          cleared) LOOP_NEXT=claim; return 0 ;;
          token)   LOOP_NEXT=token; return 0 ;;
          result)  TOKEN_CARRY=1; LOOP_NEXT=token; return 0 ;; # the confirmation's 503
        esac
        # Spurious 401: fresh tunnel with the token just fetched. A
        # supplied epoch becomes the baseline; an omitted one keeps the
        # remembered value (else the next change would read as a first
        # baseline and a revoked session's socket would survive).
        if [ -n "$NEW_EPOCH" ]; then CONN_EPOCH="$NEW_EPOCH"; fi
        start_tunnel
        status_write running "tunnel healthy"
        extra_at=""; STEPS=""
        mono_now
        next=$(( NOW + RECHECK_INTERVAL ))
        earliest=$(( NOW + RECHECK_RETRY ))
        ;;
      lapsed)
        stop_tunnel
        lapsed_enter
        LAPSED_PENDING="$LAPSED_WAIT"
        LOOP_NEXT=token
        return 0
        ;;
      *)
        bound_retry_wait "$RECHECK_RETRY"
        if [ "$RA_WAIT" -lt "$RECHECK_RETRY" ]; then RA_WAIT="$RECHECK_RETRY"; fi
        if [ "$TOKEN_RESULT" = mismatch ]; then
          report_mismatch "$RA_WAIT"
        else
          log "recheck inconclusive ($TOKEN_RESULT, HTTP $HTTP_CODE) -- tunnel stays up, retry in ${RA_WAIT}s${regular:+ or later}"
        fi
        earliest=$(( poll_start + RA_WAIT ))
        next="$earliest"
        if [ -n "$regular" ] && [ "$TOKEN_RESULT" != mismatch ] && [ "$regular" -gt "$next" ]; then next="$regular"; fi
        if [ -n "$extra_at" ] && [ "$extra_at" -lt "$earliest" ]; then extra_at="$earliest"; fi
        ;;
    esac
  done
}

main() {
  { read -r UNLINKED_AT < "$RUN_DIR/unlinked"; } 2>/dev/null || UNLINKED_AT=""
  trap on_term TERM INT
  secrets_purge
  # Non-pairable until this run has decided (status.json survives
  # restarts, so a stale idle/error must not let /api/pair accept a code
  # before a pending claim is resumed).
  status_write starting "service starting"
  # Response / signing temp dirs left by a run killed mid-request.
  rm -rf -- "$RUN_DIR"/.http.* "$RUN_DIR"/.sig.* 2>/dev/null || true
  # The AI token never outlives this process (before the first fetch).
  trap 'ai_clear || true' EXIT
  # Checked before anything is downloaded, and only while there is no
  # identity: a linked player has had these tools. NON-pairable state, as
  # for the architecture (ensure_cloudflared); Volumio 4 comes with a reboot.
  if ! identity_present && ! signing_tools; then
    log "basenc or openssl 3 is missing -- remote access needs Volumio 4"
    status_write unsupported "needs Volumio 4"
    exit 0
  fi
  need_known_arch
  load_api_base
  check_origin
  while :; do
    LOOP_NEXT=""
    load_identity
    if [ ! -f "$CLAIMED_FLAG" ]; then
      claim_gate "${IDLE_DETAIL:-}"
      IDLE_DETAIL=""
      DEVICE_NAME=""
      CONN_EPOCH=""
    fi
    if [ ! -x "$CF_BIN" ]; then status_write waiting-tunnel "downloading cloudflared"; fi
    ensure_cloudflared
    acquire_token
    [ "$LOOP_NEXT" = "claim" ] && continue
    supervise
  done
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
