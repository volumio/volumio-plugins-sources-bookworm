#!/usr/bin/env python3
import logging
import random
import re
import signal
import socket
import sys
import threading
import time
from io import BytesIO
from typing import Dict, Optional

import requests
import toml
from PIL import Image
from pwm_status import write_pwm_status

from ambient import AmbientInfo, Forecast, read_settings as read_ambient_settings
from display import Display
from scroller import IDLE_SECONDS, MODES as SCROLL_MODES, SPEEDS, Scroller, compose, fit_to_font
from screensavers import BriansBrain, ChaosGame, Globe, GravityBallet, GrayScott, LangtonsAnt, Lissajous, RadarGarden, RainOnGlass
from volumio_client import VolumioClient
from weather import MockWeatherRenderer

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s %(name)s %(levelname)s %(message)s',
    handlers=[logging.StreamHandler()]
)
logging.getLogger('socketio').setLevel(logging.WARNING)
logging.getLogger('engineio').setLevel(logging.WARNING)
log = logging.getLogger('vinyltron')

VERSION_PATH = 'VERSION'


FORMAT_COLORS = {
    'mp3': (0, 255, 255),
    'lossless': (255, 255, 255),
    'dsd': (220, 0, 220),
    'spotify': (0, 220, 80),
    'radio': (255, 140, 0),
}

# Volumio service name used by the rtlsdr-radio plugin (FM / HD / DAB).
RADIO_SERVICE = 'rtlsdr_radio'
# The drawings the radio plugin sends where it has no picture of its own. Only an address
# that asks for nothing else counts: Volumio's artwork lookups (?web=artist/album) name the
# same drawing as what to give if they find nothing.
RADIO_GENERIC_ART = re.compile(r'/albumart\?sourceicon=music_service/rtlsdr_radio/assets/(?:fm|dab|radio|antenna)\.svg\b')

TRACK_TYPE_CATEGORIES = {
    'mp3': 'mp3',
    'aac': 'mp3',
    'ogg': 'mp3',
    'opus': 'mp3',
    'wma': 'mp3',
    'mp4': 'mp3',
    'spotify': 'spotify',
    'spop': 'spotify',
    'webradio': 'mp3',
    'radio': 'mp3',
    'flac': 'lossless',
    'alac': 'lossless',
    'wav': 'lossless',
    'aiff': 'lossless',
    'ape': 'lossless',
    'dsd': 'dsd',
    'dsf': 'dsd',
    'dff': 'dsd',
}


FALLBACK_DELAY_SECONDS = 1.5
MPD_HOST = '127.0.0.1'
MPD_PORT = 6600
MPD_TIMEOUT_SECONDS = 0.75
SCREENSAVER_FPS_DEFAULT = 6
SCREENSAVER_FPS_MIN = 2
SCREENSAVER_FPS_MAX = 24
SCREENSAVER_RESET_SECONDS_DEFAULT = 300
GLOBE_OPTIONS = (
    'fps', 'spin_seconds', 'tilt_degrees', 'graticule_degrees', 'borders', 'show_back',
    'terminator', 'supersample', 'background', 'coast_brightness', 'borders_brightness',
    'graticule_brightness', 'limb_brightness', 'back_brightness',
    'zoom', 'spin_hold_seconds', 'hold_seconds', 'zoom_in_seconds', 'zoom_out_seconds',
    'city_radius', 'urban_brightness', 'states_brightness', 'rivers_brightness',
    'lakes_brightness', 'data_dir', 'pick_mode', 'show_place_dots', 'show_photos',
    'photo_seconds', 'max_photos', 'prefer_photos', 'home_country', 'home_share',
)
WEATHER_FPS_DEFAULT = 1
WEATHER_FPS_MIN = 1
WEATHER_FPS_MAX = 10
STARTUP_DELAY_SECONDS_DEFAULT = 5
VOLUMIO_READY_POLL_SECONDS = 10
VOLUMIO_READY_TIMEOUT_SECONDS = 3
VOLUMIO_READY_MAX_WAIT_SECONDS = 300


class Vinyltron:
    def __init__(self, config_path: str = 'config.toml'):
        self._config_path = config_path
        self._cfg = toml.load(config_path)
        self._version = self._load_version()
        self._display: Optional[Display] = None
        self._client = VolumioClient(
            host=self._cfg['volumio']['host'],
            port=self._cfg['volumio']['port'],
            on_state=self._on_state,
        )
        self._current_albumart: Optional[str] = None
        self._radar_art = None
        self._radar_art_url = None
        self._radar_default = None
        self._radar_default_path = None
        self._current_album_key: Optional[str] = None
        self._current_track_key: Optional[str] = None
        self._pending_track_key: Optional[str] = None
        self._state_seq = 0
        self._state_lock = threading.Lock()
        self._last_state: Dict = {}
        self._display_on: bool = self._effective_display_on()
        self._overlay_lock = threading.Lock()
        self._badge_timer: Optional[threading.Timer] = None
        self._badge_visible = False
        self._album_art_timer: Optional[threading.Timer] = None
        self._album_art_timer_id = 0
        self._album_art_timed_out = False
        self._fallback_visible = False
        self._mixed_timer = None
        self._mixed_timer_id = 0
        self._mixed_active = None
        self._mixed_queue = []
        self._mixed_last = None
        self._fallback_timer: Optional[threading.Timer] = None
        self._fallback_timer_id = 0
        self._idle_rotation_timer: Optional[threading.Timer] = None
        self._idle_rotation_timer_id = 0
        self._screensaver_timer: Optional[threading.Timer] = None
        self._screensaver_timer_id = 0
        self._idle_start_timer: Optional[threading.Timer] = None
        self._idle_start_timer_id = 0
        self._screensaver_reset_timer: Optional[threading.Timer] = None
        self._screensaver_reset_timer_id = 0
        self._screensaver: Optional[object] = None
        self._last_screensaver_engine: Optional[str] = None
        self._last_screensaver_palette: Optional[str] = None
        self._weather_timer: Optional[threading.Timer] = None
        self._weather_timer_id = 0
        self._weather_renderer: Optional[MockWeatherRenderer] = None
        self._volumio_ready = False
        self._volumio_ready_at: Optional[float] = None
        self._volumio_ready_timeout_logged = False
        self._scroller = Scroller()
        self._scroll_drawn = False
        self._scroll_wake = threading.Event()
        self._ambient_weather: Optional[MockWeatherRenderer] = None
        self._ambient = AmbientInfo(self._cfg.get('ambient'), self._ambient_forecast)
        self._ambient_drawn = None  # (moment, reserved rows) on the panel now
        self._ambient_seconds = 0.0  # spent on it in the last frame
        self._ambient_failed = False
        self._progress_timer: Optional[threading.Timer] = None
        self._progress_seek_ms = 0
        self._progress_duration_ms = 0
        self._progress_last_width: Optional[int] = None
        self._progress_playing = False
        self._progress_last_update = time.monotonic()
        self._service_started_at = time.monotonic()
        self._running = True
        write_pwm_status('waiting', 'Display not initialized yet (schedule off or waiting for Volumio)')
        log.info("Vinyltron version %s", self._version)
        self._log_runtime_config("startup")
        # The handlers only raise a flag. Taking locks here could wait for a lock that the
        # interrupted main thread itself holds, and never return.
        self._reload_requested = False
        signal.signal(signal.SIGTERM, self._request_shutdown)
        signal.signal(signal.SIGINT, self._request_shutdown)
        signal.signal(signal.SIGHUP, self._request_reload)

    def _ensure_display(self) -> Display:
        if self._display is None:
            log.info("Initializing matrix display")
            self._display = Display(self._cfg)
            self._display.set_ambient(self._draw_ambient)
        return self._display

    def _clear_display_if_initialized(self):
        if self._display is not None:
            self._display.clear()

    def _clear_badge_if_initialized(self):
        if self._display is not None:
            self._display.clear_badge()

    def _clear_progress_if_initialized(self):
        if self._display is not None:
            self._display.clear_progress()

    def _on_state(self, state: Dict):
        if not self._running:
            return
        if self._radio_info(state) and RADIO_GENERIC_ART.search(str(state.get('albumart') or '')):
            # no picture of the station or song: the display's own idle setting is shown
            state = dict(state, albumart='')
        self._last_state = dict(state)
        self._scroll_wake.set()
        effective_on = self._effective_display_on(state)
        if effective_on != self._display_on:
            self._display_on = effective_on
            if effective_on:
                self._clear_current_track_state()
                log.info("Display on by playback artwork")
            else:
                self._clear_display_for_power_off("Display off by schedule")
                return

        if not self._display_on:
            return

        status = state.get('status', 'stop')
        albumart = state.get('albumart', '')

        if self._mixed_enabled() and self._mixed_active == 'album_art' and (status != 'play' or not albumart):
            with self._overlay_lock:
                self._cancel_mixed_locked()
                self._start_mixed_slot_locked()

        if status not in ('play', 'pause'):
            with self._overlay_lock:
                self._cancel_album_art_timer_locked()
                self._album_art_timed_out = False
                if self._fallback_visible:
                    self._clear_playback_overlays_on_fallback_locked(status)
                    clear_track_state = True
                else:
                    self._schedule_fallback_locked(status)
                    clear_track_state = False
            if clear_track_state:
                self._clear_current_track_state()
            return

        if not self._volumio_artwork_enabled():
            self._on_idle_artwork_state(state, albumart, status)
            return

        if not albumart:
            if self._mixed_enabled() or self._radio_info(state):
                # mixing, or radio without a picture: the previous song's art must not stay up
                self._clear_current_track_state()
                with self._overlay_lock:
                    self._cancel_album_art_timer_locked()
                    self._album_art_timed_out = True
                    self._cancel_progress_locked(clear_visible=True)
                    self._ensure_fallback_background_locked(status)
            return

        track_key = self._track_key(state, albumart)
        album_key = self._album_key(state, albumart)

        with self._state_lock:
            is_current_track = track_key == self._current_track_key
            is_pending_track = track_key == self._pending_track_key
            album_changed = album_key != self._current_album_key

        if is_current_track:
            if self._album_art_timed_out:
                return
            self._sync_progress_from_state(state)
            return
        if is_pending_track:
            return

        log.info("New track: %s — %s", state.get('artist'), state.get('title'))
        self._log_format_state(state)

        with self._state_lock:
            self._state_seq += 1
            seq = self._state_seq
            self._current_track_key = track_key
            self._pending_track_key = track_key

        with self._overlay_lock:
            if album_changed:
                self._cancel_mixed_locked()
                self._cancel_fallback_locked()
                self._cancel_idle_rotation_locked()
                self._cancel_screensaver_locked()
                self._cancel_weather_locked()
                self._cancel_album_art_timer_locked()
                self._album_art_timed_out = False
            self._cancel_overlay_locked()
            self._cancel_progress_locked(clear_visible=album_changed)
            if self._badge_visible:  # its timer was just cancelled: take the text away too
                self._clear_badge_if_initialized()
            self._badge_visible = False

        worker = threading.Thread(
            target=self._load_track_image,
            args=(seq, dict(state), albumart, track_key, album_key, album_changed),
            daemon=True,
            name="albumart-fetch",
        )
        worker.start()

    def _on_idle_artwork_state(self, state: Dict, albumart: str, status: str):
        with self._overlay_lock:
            self._ensure_fallback_background_locked(status)

        track_key = self._track_key(state, albumart)
        album_key = self._album_key(state, albumart)

        with self._state_lock:
            is_current_track = track_key == self._current_track_key

        if is_current_track:
            if self._mixed_enabled():
                return
            self._sync_progress_from_state(state)
            return

        log.info("New track metadata over idle image: %s — %s", state.get('artist'), state.get('title'))
        if albumart and (self._mixed_enabled() or (self._screensaver_enabled() and self._screensaver_engine() in ('random', 'radar_garden'))):
            threading.Thread(target=self._cache_radar_art, args=(albumart,),
                             daemon=True, name='radar-art-fetch').start()
        self._log_format_state(state)

        with self._state_lock:
            album_changed = album_key != self._current_album_key
            self._current_albumart = albumart
            self._current_album_key = album_key
            self._current_track_key = track_key
            self._pending_track_key = None

        if not self._mixed_enabled():
            self._sync_progress_from_state(state)
            if album_changed:
                self._show_format_badge(state)

    def _load_track_image(self, seq: int, state: Dict, albumart: str, track_key: str, album_key: str, album_changed: bool):
        img = self._fetch_albumart(albumart)
        if not self._display_on or not self._running:
            return
        with self._state_lock:
            if seq != self._state_seq or track_key != self._pending_track_key:
                return

        if img:
            self._radar_art, self._radar_art_url = img, albumart
            with self._overlay_lock:
                if not self._may_draw() or seq != self._state_seq:
                    return  # stopped, switched off or overtaken while waiting for the lock
                if album_changed:
                    self._ensure_display().show_image(img)
                    self._fallback_visible = False
                    self._schedule_album_art_timeout_locked(state.get('status', 'play'))
            with self._state_lock:
                self._current_albumart = albumart
                self._current_album_key = album_key
                self._current_track_key = track_key
                self._pending_track_key = None
            if not self._album_art_timed_out:
                self._sync_progress_from_state(state)
            if album_changed:
                self._show_format_badge(state)
        else:
            with self._state_lock:
                if seq != self._state_seq or track_key != self._pending_track_key:
                    return
                self._current_albumart = albumart
                self._current_album_key = album_key
                self._current_track_key = track_key
                self._pending_track_key = None
            with self._overlay_lock:
                if not self._may_draw():
                    return
                self._cancel_overlay_locked()
                self._cancel_progress_locked(clear_visible=album_changed)
                if self._badge_visible:
                    self._clear_badge_if_initialized()
                self._badge_visible = False
                if self._mixed_enabled():
                    self._album_art_timed_out = True
                self._show_or_start_fallback_locked('albumart unavailable')
            log.info("Album art unavailable; showing fallback for current track")
            with self._state_lock:
                if seq != self._state_seq or track_key != self._current_track_key:
                    return
            if not self._mixed_enabled():
                self._sync_progress_from_state(state)
                if album_changed:
                    self._show_format_badge(state)

    def _may_draw(self) -> bool:
        """False once the panel was cleared for good or for the night. Ask with _overlay_lock held."""
        return self._running and self._display_on

    def _show_format_badge(self, state: Dict):
        if not self._cfg.get('overlays', {}).get('format_badge', False):
            return

        category = self._format_category(state)
        label = self._format_label(state, category)
        color_rgb = FORMAT_COLORS[category]
        duration = int(self._cfg.get('overlays', {}).get('badge_duration', 10))
        log.info("Format overlay: label=%r category=%s", label, category)

        with self._overlay_lock:
            if not self._may_draw():
                return
            self._cancel_overlay_locked()
            self._ensure_display().show_text(label, color_rgb)
            self._badge_visible = True
            self._badge_timer = threading.Timer(duration, self._clear_badge_from_timer)
            self._badge_timer.daemon = True
            self._badge_timer.start()

    def _radio_info(self, state: Dict) -> Optional[Dict]:
        """Describe a radio-plugin state, or None for anything else.

        Uses only what the plugin sends: the service name, the rtlsdr:// URI kind and the
        `trackType` text ("FM ST ●●●◦◦", "FM MONO ●●◦◦◦", "HD2 ●●●●◦"). Volumio rebuilds its state
        from a fixed field list, so an extra `radio` object never arrives through Volumio; it is
        still honoured when present (a direct feed, or a future Volumio). Never infers stereo, HD or
        RF quality from the PCM format (the plugin always outputs 48 kHz / 16 bit).
        """
        if self._normalized(state.get('service')) != RADIO_SERVICE:
            return None
        uri = str(state.get('uri') or '')
        kind = ''
        if uri.startswith('rtlsdr://'):
            kind = uri[len('rtlsdr://'):].split('/', 1)[0].split('?', 1)[0].lower()
        extra = state.get('radio') if isinstance(state.get('radio'), dict) else {}
        mode = str(extra.get('mode') or kind).lower()
        track_type = str(state.get('trackType') or '').strip()
        if mode == 'fm':
            if 'stereo' in extra:
                stereo = extra.get('stereo') is True
            else:
                stereo = re.match(r'^FM\s+ST\b', track_type) is not None
            label = 'FM ST' if stereo else 'FM'
        elif mode == 'hd':
            program = extra.get('program_label')
            if not program:
                match = re.match(r'^(HD\d?)\b', track_type)
                program = match.group(1) if match else None
            label = str(program) if program else 'HD'
        elif mode == 'dab':
            label = 'DAB'
        else:
            label = 'RADIO'
        return {'mode': mode, 'label': label, 'generation': extra.get('generation')}

    def _format_category(self, state: Dict) -> str:
        if self._radio_info(state):
            return 'radio'
        service = self._normalized(state.get('service'))
        if service == 'spop':
            return 'spotify'

        track_type = state.get('trackType')
        if track_type is None:
            return 'mp3'

        normalized = self._normalized(track_type)
        if not normalized or normalized == 'nan':
            return 'mp3'
        if normalized == 'm4a' and state.get('bitdepth'):
            return 'lossless'

        return TRACK_TYPE_CATEGORIES.get(normalized, 'mp3')

    def _format_label(self, state: Dict, category: str) -> str:
        if category == 'radio':
            return self._radio_info(state)['label']
        if category == 'spotify':
            bitrate = self._bitrate_label(state.get('bitrate')) or self._bitrate_label(state.get('samplerate'))
            codec = self._normalized(state.get('codec')).upper()
            if codec and bitrate:
                return "%s %s" % (codec, bitrate)
            return bitrate or codec or 'SPOTIFY'
        if category == 'dsd':
            return self._dsd_label(state) or 'DSD'

        track_type = self._normalized(state.get('trackType')).upper()
        if track_type == 'M4A' and state.get('bitdepth'):
            track_type = 'ALAC'
        if not track_type or track_type == 'NAN':
            track_type = 'AUDIO'

        bitrate = self._bitrate_label(state.get('bitrate'))
        bitdepth = self._bitdepth_label(state.get('bitdepth'))
        sample_rate = self._sample_rate_label(state.get('samplerate'))
        if category == 'mp3':
            if not bitrate:
                bitrate = self._mpd_bitrate_label(state)
            if bitrate:
                return "%s %s" % (track_type, bitrate)
            return track_type
        if bitdepth and sample_rate and category == 'lossless':
            return "%s/%s" % (bitdepth, sample_rate)
        if bitdepth:
            return "%s %s" % (track_type, bitdepth)
        if sample_rate and category == 'lossless':
            return "%s %s" % (track_type, sample_rate)
        return track_type

    def _bitrate_label(self, bitrate) -> Optional[str]:
        if bitrate is None:
            return None
        text = str(bitrate).strip().lower()
        if not text:
            return None
        digits = ''.join(ch for ch in text if ch.isdigit())
        if not digits:
            return None
        value = int(digits)
        if value <= 0:
            return None
        return "%sK" % value

    def _mpd_bitrate_label(self, state: Dict) -> Optional[str]:
        if self._normalized(state.get('service')) != 'mpd':
            return None

        bitrate = self._mpd_status_value('bitrate')
        label = self._bitrate_label(bitrate)
        if label:
            log.info("MPD bitrate fallback: bitrate=%s label=%r", bitrate, label)
        return label

    def _mpd_status_value(self, key: str) -> Optional[str]:
        prefix = "%s:" % key
        try:
            with socket.create_connection((MPD_HOST, MPD_PORT), timeout=MPD_TIMEOUT_SECONDS) as sock:
                sock.settimeout(MPD_TIMEOUT_SECONDS)
                sock.sendall(b"status\nclose\n")
                chunks = []
                while True:
                    chunk = sock.recv(4096)
                    if not chunk:
                        break
                    chunks.append(chunk)
            text = b"".join(chunks).decode('utf-8', 'replace')
        except Exception as e:
            log.warning("MPD status lookup failed: %s", e)
            return None

        for line in text.splitlines():
            if line.startswith(prefix):
                return line[len(prefix):].strip()
        return None

    def _bitdepth_label(self, bitdepth) -> Optional[str]:
        if bitdepth is None:
            return None
        digits = ''.join(ch for ch in str(bitdepth) if ch.isdigit())
        return digits or None

    def _sample_rate_label(self, samplerate) -> Optional[str]:
        if samplerate is None:
            return None
        text = str(samplerate).strip().lower().replace('khz', '').replace('hz', '')
        text = text.strip()
        if not text:
            return None
        try:
            value = float(text)
        except ValueError:
            return None
        if value > 1000:
            value = value / 1000.0
        if abs(value - round(value)) < 0.05:
            return str(int(round(value)))
        return ("%.1f" % value).rstrip('0').rstrip('.')

    def _dsd_label(self, state: Dict) -> Optional[str]:
        for key in ('samplerate', 'bitrate'):
            text = str(state.get(key) or '').upper()
            if 'DSD' in text:
                return text.replace(' ', '')
        samplerate = self._mhz_sample_rate(state.get('samplerate'))
        if samplerate is None:
            return None
        dsd_rate = int(round(samplerate / 2.8224)) * 64
        if dsd_rate < 64:
            return None
        return "DSD%d" % dsd_rate

    def _mhz_sample_rate(self, samplerate) -> Optional[float]:
        if samplerate is None:
            return None
        text = str(samplerate).strip().lower()
        unit = 'mhz' if 'mhz' in text else 'khz' if 'khz' in text else 'hz' if 'hz' in text else ''
        text = text.replace('mhz', '').replace('khz', '').replace('hz', '').strip()
        try:
            value = float(text)
        except ValueError:
            return None
        if unit == 'khz':
            return value / 1000.0
        if unit == 'hz':
            return value / 1000000.0
        return value

    def _normalized(self, value) -> str:
        if value is None:
            return ''
        return str(value).strip().lower()

    def _track_key(self, state: Dict, albumart: str) -> str:
        radio = self._radio_info(state)
        if radio:
            # Radio text changes while a station plays (some FM stations run words through it
            # every couple of seconds), and none of it should redraw the artwork: only the
            # station and its picture make the display new. The scrolling line follows the text
            # by itself. A retune to a station already heard is a new tune.
            parts = (
                state.get('service') or '',
                state.get('uri') or '',
                albumart,
                radio['generation'] if radio['generation'] is not None else '',
            )
        else:
            parts = (
                state.get('service') or '',
                state.get('artist') or '',
                state.get('album') or '',
                state.get('title') or '',
                albumart,
            )
        return "\x1f".join(str(part) for part in parts)

    def _album_key(self, state: Dict, albumart: str) -> str:
        if self._radio_info(state):
            # a station has no album: the field carries a programme type or song title and
            # stays put while the picture changes, so the picture itself is the identity
            return "%s\x1f%s" % (state.get('uri') or '', albumart)
        album = state.get('album')
        artist = state.get('albumartist') or state.get('artist')
        if album:
            return "%s\x1f%s" % (artist or '', album)
        return "%s\x1f%s" % (artist or '', albumart)

    def _scroll_loop(self):
        while self._running:
            try:
                with self._overlay_lock:
                    delay = self._scroll_step_locked(time.monotonic())
            except Exception:
                log.exception("Scrolling info failed")
                delay = 5.0
            if delay > 0.1:
                self._scroll_wake.wait(delay)
                self._scroll_wake.clear()
            else:
                time.sleep(delay)  # between frames: a new state must not hurry the next one

    def _scroll_step_locked(self, now: float) -> float:
        """Draw the next frame of the scrolling line, or take it away. Returns the wait."""
        state = self._last_state
        overlays = self._cfg.get('overlays', {})
        mode = self._scroll_mode()
        wanted = (
            self._running and self._display is not None and self._display_on
            and mode != 'off' and state.get('status') == 'play'
            and self._scroll_source(mode, state)
        )
        if not wanted:
            self._scroller.reset()
            self._clear_scroll_locked()
            return IDLE_SECONDS

        display = self._display
        text = fit_to_font(compose(state), display.font_glyphs)
        speed = SPEEDS.get(str(overlays.get('scroll_speed', 'medium')).strip().lower(), SPEEDS['medium'])
        frame, delay = self._scroller.step(
            now,
            identity=str(state.get('uri') or ''),
            text=text,
            width_of=display.text_width,
            cols=self._progress_cols(),
            speed=speed,
            pause=self._scroll_number('scroll_pause_seconds', 20, 3600),
            may_start=bool(overlays.get('scroll_after_art', False)) or self._album_art_showing(),
        )
        if frame is None:
            self._clear_scroll_locked()
        else:
            display.show_scroll(
                frame[0], frame[1], self._scroll_number('scroll_offset', 2, 56),
                self._rgb_tuple(overlays.get('scroll_color'), (255, 255, 255)),
            )
            self._scroll_drawn = True
        return delay

    def _clear_scroll_locked(self):
        if self._scroll_drawn and self._display is not None:
            self._display.clear_scroll()
        self._scroll_drawn = False

    def _scroll_mode(self) -> str:
        mode = str(self._cfg.get('overlays', {}).get('scroll_info', 'off')).strip().lower()
        return mode if mode in SCROLL_MODES else 'off'

    def _scroll_number(self, key: str, default: int, highest: int) -> int:
        try:
            value = int(self._cfg.get('overlays', {}).get(key, default))
        except (TypeError, ValueError):
            value = default
        return max(0, min(highest, value))

    def _scroll_source(self, mode: str, state: Dict) -> bool:
        if mode == 'all':
            return True
        if 'webradio' in (self._normalized(state.get('service')), self._normalized(state.get('trackType'))):
            return True
        return mode == 'radio' and self._radio_info(state) is not None

    def _album_art_showing(self) -> bool:
        if self._mixed_enabled() and self._fallback_visible:
            return self._mixed_active == 'album_art'
        return bool(
            self._volumio_artwork_enabled() and self._current_albumart
            and not self._fallback_visible and not self._album_art_timed_out
        )

    def _configure_locked(self, cfg: Dict):
        """Take new settings. The clock carries on undisturbed unless its own settings changed."""
        old, self._cfg = self._cfg, cfg
        if cfg.get('weather') != old.get('weather'):
            self._ambient_weather = None
        if read_ambient_settings(cfg.get('ambient')) != self._ambient.settings:
            self._ambient = AmbientInfo(cfg.get('ambient'), self._ambient_forecast)
            self._ambient_drawn = None

    def _ambient_forecast(self) -> Optional[Forecast]:
        """The live weather, from the same service as the weather screen. Never sample values."""
        weather = self._cfg.get('weather', {})
        if str(weather.get('source', 'mock')).strip().lower() != 'open_meteo':
            return None
        if self._ambient_weather is None:
            self._ambient_weather = self._new_weather_renderer()
        service = self._ambient_weather.service
        data = service.recent() if service is not None else None
        return Forecast(data.temperature, data.condition, data.is_day) if data else None

    def _draw_ambient(self, image, kind: str):
        """Called by the display for every new picture. The weather screen has its own."""
        started = time.perf_counter()
        try:
            if kind != 'weather':
                self._ambient_drawn = self._ambient.look(kind == 'idle')[0], self._ambient_reserve()
                image = self._ambient.draw(image, *self._ambient_drawn)
            self._ambient_failed = False
        except Exception:
            if not self._ambient_failed:  # once, not for every frame
                log.exception("Clock and weather could not be drawn")
            self._ambient_failed = True
        self._ambient_seconds = time.perf_counter() - started
        return image

    def _ambient_reserve(self) -> int:
        """Rows at the bottom that the progress bar and scrolling text may use."""
        if self._last_state.get('status') not in ('play', 'pause'):
            return 0
        rows = self._progress_height()
        mode = self._scroll_mode()
        if mode != 'off' and self._scroll_source(mode, self._last_state) and self._display is not None:
            rows += self._scroll_number('scroll_offset', 2, 56) + self._display.scroll_height()
        return rows

    def _ambient_loop(self):
        """Keeps the clock right over pictures that do not move. Screensavers redraw by themselves."""
        while self._running:
            try:
                with self._overlay_lock:
                    delay = self._ambient_step_locked()
            except Exception:
                log.exception("Clock and weather failed")
                delay = 5.0
            time.sleep(delay)

    def _ambient_step_locked(self) -> float:
        kind = self._display.picture_kind if self._display is not None else None
        if not self._may_draw() or kind not in ('artwork', 'idle') or self._screensaver is not None:
            return 1.0
        moment, wait = self._ambient.look(kind == 'idle')
        settled = moment is None or self._ambient.settled
        if (moment, self._ambient_reserve()) != self._ambient_drawn or not settled or moment is not None and moment.moves:
            self._display.refresh_ambient()
        return max(0.02, min(1.0 if settled else 0.25, wait))

    def _clear_badge_from_timer(self):
        with self._overlay_lock:
            self._badge_timer = None
            if self._badge_visible:
                self._clear_badge_if_initialized()
                self._badge_visible = False

    def _cancel_overlay_locked(self):
        if self._badge_timer:
            self._badge_timer.cancel()
            self._badge_timer = None

    def _album_art_duration_seconds(self) -> int:
        try:
            seconds = int(self._cfg.get('overlays', {}).get('album_art_duration', 0))
        except (TypeError, ValueError):
            seconds = 0
        return max(0, seconds)

    def _schedule_album_art_timeout_locked(self, status: str):
        seconds = self._album_art_duration_seconds()
        if seconds <= 0:
            return
        self._album_art_timer_id += 1
        timer_id = self._album_art_timer_id
        log.info("Album art will revert to the idle display in %ss", seconds)
        self._album_art_timer = threading.Timer(
            seconds,
            self._show_fallback_after_album_art_timeout,
            args=(timer_id, status),
        )
        self._album_art_timer.daemon = True
        self._album_art_timer.start()

    def _cancel_album_art_timer_locked(self):
        if self._album_art_timer:
            self._album_art_timer.cancel()
            self._album_art_timer = None
        self._album_art_timer_id += 1

    def _show_fallback_after_album_art_timeout(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._album_art_timer_id:
                return
            self._album_art_timer = None
            if not self._display_on or self._album_art_duration_seconds() <= 0:
                return
            if self._last_state.get('status') not in ('play', 'pause'):
                return
            self._cancel_overlay_locked()
            self._cancel_progress_locked(clear_visible=True)
            if self._badge_visible:
                self._clear_badge_if_initialized()
            self._badge_visible = False
            self._album_art_timed_out = True
            self._show_or_start_fallback_locked(status)
        log.info("Album art duration elapsed; showing idle display during playback")

    def _schedule_fallback_locked(self, status: str):
        if self._fallback_timer or self._fallback_visible:
            return
        self._fallback_timer_id += 1
        timer_id = self._fallback_timer_id
        log.info(
            "Status: %s — scheduling fallback in %.1fs",
            status,
            FALLBACK_DELAY_SECONDS,
        )
        self._fallback_timer = threading.Timer(
            FALLBACK_DELAY_SECONDS,
            self._show_fallback_from_timer,
            args=(timer_id, status),
        )
        self._fallback_timer.daemon = True
        self._fallback_timer.start()

    def _cancel_fallback_locked(self):
        if self._fallback_timer:
            self._fallback_timer.cancel()
            self._fallback_timer = None
        self._fallback_timer_id += 1

    def _ensure_fallback_background_locked(self, status: str):
        if self._fallback_visible:
            return
        self._cancel_fallback_locked()
        self._show_or_start_fallback_locked(status)

    def _clear_playback_overlays_on_fallback_locked(self, status: str):
        self._cancel_overlay_locked()
        self._cancel_progress_locked(clear_visible=True)
        if self._badge_visible:
            self._clear_badge_if_initialized()
        self._badge_visible = False
        self._schedule_active_fallback_locked(status)

    def _clear_current_track_state(self):
        with self._state_lock:
            self._state_seq += 1
            self._current_albumart = None
            self._current_album_key = None
            self._current_track_key = None
            self._pending_track_key = None

    def _schedule_idle_rotation_locked(self, status: str):
        if self._screensaver_enabled() or self._weather_enabled():
            self._cancel_idle_rotation_locked()
            return
        if not self._fallback_rotation_enabled():
            self._cancel_idle_rotation_locked()
            return
        if self._idle_rotation_timer:
            return
        seconds = self._fallback_rotate_seconds()
        self._idle_rotation_timer_id += 1
        timer_id = self._idle_rotation_timer_id
        log.info("Idle random image rotation scheduled in %ss", seconds)
        self._idle_rotation_timer = threading.Timer(
            seconds,
            self._rotate_idle_image_from_timer,
            args=(timer_id, status),
        )
        self._idle_rotation_timer.daemon = True
        self._idle_rotation_timer.start()

    def _cancel_idle_rotation_locked(self):
        if self._idle_rotation_timer:
            self._idle_rotation_timer.cancel()
            self._idle_rotation_timer = None
        self._idle_rotation_timer_id += 1

    def _screensaver_enabled(self) -> bool:
        fallback = self._cfg.get('fallback', {})
        mode = str(fallback.get('mode', 'single')).strip().lower()
        return mode in ('screensaver', 'screensaver_brians_brain') or (mode == 'mixed' and self._mixed_active == 'screensavers')

    def _weather_enabled(self) -> bool:
        fallback = self._cfg.get('fallback', {})
        mode = str(fallback.get('mode', 'single')).strip().lower()
        return mode == 'weather' or (mode == 'mixed' and self._mixed_active == 'weather')

    def _mixed_enabled(self):
        return str(self._cfg.get('fallback', {}).get('mode', '')).strip().lower() == 'mixed'

    def _mixed_categories(self):
        cfg = self._cfg.get('rotation', {})
        categories = [name for name in ('photos', 'screensavers', 'weather')
                      if cfg.get(name, True)]
        if (cfg.get('album_art', True) and self._last_state.get('status') == 'play'
                and self._radar_art is not None
                and self._radar_art_url == self._last_state.get('albumart')):
            categories.append('album_art')
        return categories or ['default']

    def _next_mixed_category(self):
        eligible = self._mixed_categories()
        if self._cfg.get('rotation', {}).get('order', 'shuffle') == 'sequential':
            order = ('photos', 'screensavers', 'weather', 'album_art', 'default')
            start = order.index(self._mixed_last) + 1 if self._mixed_last in order else 0
            return next(order[(start+i) % len(order)] for i in range(len(order))
                        if order[(start+i) % len(order)] in eligible)
        self._mixed_queue = [name for name in self._mixed_queue if name in eligible]
        if not self._mixed_queue:
            self._mixed_queue = list(eligible)
            random.shuffle(self._mixed_queue)
            if len(self._mixed_queue) > 1 and self._mixed_queue[0] == self._mixed_last:
                self._mixed_queue[0], self._mixed_queue[1] = self._mixed_queue[1], self._mixed_queue[0]
        return self._mixed_queue.pop(0)

    def _cancel_mixed_locked(self):
        if self._mixed_timer:
            self._mixed_timer.cancel()
            self._mixed_timer = None
        self._mixed_timer_id += 1
        self._mixed_active = None

    def _start_mixed_slot_locked(self):
        self._cancel_idle_rotation_locked()
        self._cancel_screensaver_locked()
        self._cancel_weather_locked()
        self._cancel_overlay_locked()
        self._cancel_progress_locked(clear_visible=True)
        self._clear_badge_if_initialized()
        self._badge_visible = False
        category = self._next_mixed_category()
        self._mixed_active = self._mixed_last = category
        self._fallback_visible = True
        status = self._last_state.get('status', 'stop')
        if category == 'screensavers':
            self._start_screensaver_locked(status)
        elif category == 'weather':
            self._start_weather_locked(status)
        elif category == 'album_art':
            self._ensure_display().show_image(self._radar_art)
        elif category == 'photos':
            self._ensure_display().show_rotation_photo()
        else:
            self._ensure_display().show_fallback()
        try:
            seconds = max(5, int(self._cfg.get('rotation', {}).get('slot_seconds', 60)))
        except (TypeError, ValueError):
            seconds = 60
        self._mixed_timer_id += 1
        timer_id = self._mixed_timer_id
        self._mixed_timer = threading.Timer(seconds, self._advance_mixed_slot, args=(timer_id,))
        self._mixed_timer.daemon = True
        self._mixed_timer.start()
        log.info('Mixed rotation slot: %s for %ss', category, seconds)

    def _advance_mixed_slot(self, timer_id):
        with self._overlay_lock:
            if timer_id != self._mixed_timer_id:
                return
            self._mixed_timer = None
            if not self._display_on or not self._fallback_visible or not self._mixed_enabled():
                self._cancel_mixed_locked()
                return
            self._start_mixed_slot_locked()

    def _screensaver_engine(self) -> str:
        cfg = self._cfg.get('screensaver', {})
        engine = str(cfg.get('engine', 'brians_brain')).strip().lower()
        if engine in ('random', 'brians_brain', 'langtons_ant', 'chaos_game', 'gray_scott', 'lissajous', 'gravity_ballet', 'rain_on_glass', 'radar_garden', 'globe'):
            return engine
        log.warning("Unknown screensaver engine %r; using brians_brain", engine)
        return 'brians_brain'

    def _screensaver_fps(self) -> int:
        try:
            fps = getattr(self._screensaver, 'preferred_fps', None)
            if fps is None:
                fps = self._cfg.get('screensaver', {}).get('fps', SCREENSAVER_FPS_DEFAULT)
            fps = int(fps)
        except (TypeError, ValueError):
            fps = SCREENSAVER_FPS_DEFAULT
        return max(SCREENSAVER_FPS_MIN, min(SCREENSAVER_FPS_MAX, fps))

    def _screensaver_reset_seconds(self) -> int:
        try:
            seconds = int(self._cfg.get('screensaver', {}).get(
                'reset_seconds',
                SCREENSAVER_RESET_SECONDS_DEFAULT,
            ))
        except (TypeError, ValueError):
            seconds = SCREENSAVER_RESET_SECONDS_DEFAULT
        return max(0, seconds)

    def _weather_fps(self) -> int:
        try:
            fps = int(self._cfg.get('weather', {}).get('fps', WEATHER_FPS_DEFAULT))
        except (TypeError, ValueError):
            fps = WEATHER_FPS_DEFAULT
        return max(WEATHER_FPS_MIN, min(WEATHER_FPS_MAX, fps))

    def _startup_delay_seconds(self) -> int:
        display_cfg = self._cfg.get('display', {})
        screensaver_cfg = self._cfg.get('screensaver', {})
        try:
            seconds = int(display_cfg.get(
                'startup_delay_seconds',
                screensaver_cfg.get('startup_delay_seconds', STARTUP_DELAY_SECONDS_DEFAULT),
            ))
        except (TypeError, ValueError):
            seconds = STARTUP_DELAY_SECONDS_DEFAULT
        return max(0, seconds)

    def _startup_delay_remaining(self) -> float:
        if self._volumio_ready_at is None:
            return self._startup_delay_seconds()
        remaining = self._startup_delay_seconds() - (
            time.monotonic() - self._volumio_ready_at
        )
        return max(0.0, remaining)

    def _volumio_status_url(self) -> str:
        # Always 127.0.0.1, not the configured [volumio].host: Vinyltron only ever runs
        # alongside Volumio on the same Pi, and checking readiness via the loopback
        # address avoids depending on mDNS (volumio.local) being resolvable this early
        # in boot.
        volumio = self._cfg.get('volumio', {})
        port = volumio.get('port', 3000)
        return "http://127.0.0.1:%s/status" % port

    def _refresh_volumio_ready(self) -> bool:
        if self._volumio_ready:
            return True
        try:
            r = requests.get(self._volumio_status_url(), timeout=VOLUMIO_READY_TIMEOUT_SECONDS)
            text = r.text.strip().lower() if r.ok else ''
        except Exception as e:
            log.info("Volumio readiness check failed: %s", e)
            return False
        if text == 'ready':
            self._volumio_ready = True
            self._volumio_ready_at = time.monotonic()
            log.info(
                "Volumio status ready; startup grace period=%ss",
                self._startup_delay_seconds(),
            )
            return True
        if text == 'error':
            log.warning("Volumio status endpoint reports error; keeping idle display deferred")
        else:
            log.info("Volumio status is %r; keeping idle display deferred", text or 'unavailable')
        return False

    def _volumio_ready_wait_exceeded(self) -> bool:
        elapsed = time.monotonic() - self._service_started_at
        if elapsed < VOLUMIO_READY_MAX_WAIT_SECONDS:
            return False
        if not self._volumio_ready_timeout_logged:
            log.warning(
                "Volumio not ready after %ss; showing idle display anyway",
                VOLUMIO_READY_MAX_WAIT_SECONDS,
            )
            self._volumio_ready_timeout_logged = True
        return True

    def _idle_ready_to_start(self) -> bool:
        if self._refresh_volumio_ready():
            return self._startup_delay_remaining() <= 0
        return self._volumio_ready_wait_exceeded()

    def _cache_radar_art(self, url):
        image = self._fetch_albumart(url)
        if image is not None and self._last_state.get('albumart') == url:
            self._radar_art, self._radar_art_url = image, url

    def _radar_source(self):
        state = self._last_state
        if (state.get('status') == 'play' and self._radar_art is not None
                and self._radar_art_url == state.get('albumart')):
            return ('album', self._radar_art_url), self._radar_art
        path = self._cfg.get('fallback', {}).get('image', 'assets/idle.png')
        if self._radar_default is None or path != self._radar_default_path:
            try:
                with Image.open(path) as image:
                    self._radar_default = image.convert('RGB')
            except Exception as error:
                log.warning("Radar default image unavailable: %s", error)
                self._radar_default = Image.new('RGB', (64, 64))
            self._radar_default_path = path
        return ('default', path), self._radar_default

    def _new_screensaver(self):
        cfg = self._cfg.get('screensaver', {})
        display_cfg = self._cfg.get('display', {})
        width = int(display_cfg.get('cols', 64))
        height = int(display_cfg.get('rows', 64))
        palette = str(cfg.get('palette', 'cyan_amber')).strip().lower()
        seed = str(cfg.get('seed', '') or '')
        engine = self._screensaver_engine()
        if engine == 'random':
            engine = random.choice([
                name for name in ('brians_brain', 'langtons_ant', 'chaos_game', 'gray_scott', 'lissajous', 'gravity_ballet', 'rain_on_glass', 'radar_garden', 'globe')
                if name != self._last_screensaver_engine
            ])
        globe_cfg = self._cfg.get('globe', {})
        globe_palette = str(globe_cfg.get('palette', 'amber')).strip().lower()
        # Globe has its own palette unless it is told to share, or Random is on.
        if engine == 'globe' and palette != 'random' and globe_palette != 'shared':
            palette = globe_palette
        if palette == 'random':
            palette = random.choice([
                name for name in ('cyan_amber', 'green_magenta', 'blue_red', 'white_violet')
                if name != self._last_screensaver_palette
            ])
        self._last_screensaver_engine = engine
        self._last_screensaver_palette = palette
        log.info("Selected screensaver engine=%s palette=%s", engine, palette)

        if engine == 'globe':
            options = {key: globe_cfg[key] for key in GLOBE_OPTIONS if key in globe_cfg}
            return Globe(width=width, height=height, palette=palette, seed=seed, **options)
        if engine == 'gravity_ballet':
            return GravityBallet(width=width, height=height, palette=palette, seed=seed)
        if engine == 'rain_on_glass':
            return RainOnGlass(width=width, height=height, palette=palette, seed=seed)
        if engine == 'radar_garden':
            return RadarGarden(width=width, height=height, palette=palette, seed=seed,
                               source_provider=self._radar_source)

        if engine == 'langtons_ant':
            return LangtonsAnt(
                width=width,
                height=height,
                palette=palette,
                ant_count=cfg.get('ant_count', 4),
                steps_per_frame=cfg.get('steps_per_frame', 96),
                seed=seed,
            )
        if engine == 'chaos_game':
            return ChaosGame(
                width=width,
                height=height,
                palette=palette,
                points_per_frame=cfg.get('points_per_frame', 320),
                fade=cfg.get('fade', 12),
                rotation_speed=cfg.get('rotation_speed', 2),
                seed=seed,
            )
        if engine == 'gray_scott':
            return GrayScott(
                width=width,
                height=height,
                palette=palette,
                feed=cfg.get('feed', 0.055),
                kill=cfg.get('kill', 0.062),
                grid_scale=cfg.get('grid_scale', 2),
                seed=seed,
            )
        if engine == 'lissajous':
            return Lissajous(
                width=width,
                height=height,
                palette=palette,
                freq_a=cfg.get('freq_a', 3),
                freq_b=cfg.get('freq_b', 2),
                fade=cfg.get('fade', 8),
                drift_speed=cfg.get('drift_speed', 2),
                seed=seed,
            )

        return BriansBrain(
            width=width,
            height=height,
            palette=palette,
            density=cfg.get('density', 0.22),
            seed=seed,
        )

    def _new_weather_renderer(self) -> MockWeatherRenderer:
        cfg = self._cfg.get('weather', {})
        display_cfg = self._cfg.get('display', {})
        width = int(display_cfg.get('cols', 64))
        height = int(display_cfg.get('rows', 64))
        source = str(cfg.get('source', 'mock')).strip().lower()
        condition = str(cfg.get('mock_condition', 'partly_cloudy')).strip().lower()
        night = bool(cfg.get('mock_night', False))
        try:
            moon_phase = float(cfg.get('mock_moon_phase', 0.55))
        except (TypeError, ValueError):
            moon_phase = 0.55
        secondary_metric = str(cfg.get('secondary_metric', 'humidity')).strip().lower()
        try:
            latitude = float(cfg.get('latitude', 0.0))
            longitude = float(cfg.get('longitude', 0.0))
        except (TypeError, ValueError):
            latitude = 0.0
            longitude = 0.0
            source = 'mock'
        units = str(cfg.get('units', 'imperial')).strip().lower()
        night_icon = str(cfg.get('night_icon', 'moon')).strip().lower()
        try:
            refresh_minutes = int(cfg.get('refresh_minutes', 10))
        except (TypeError, ValueError):
            refresh_minutes = 10
        return MockWeatherRenderer(
            width=width,
            height=height,
            condition=condition,
            night=night,
            moon_phase=moon_phase,
            secondary_metric=secondary_metric,
            source=source,
            latitude=latitude,
            longitude=longitude,
            units=units,
            refresh_minutes=refresh_minutes,
            night_icon=night_icon,
        )

    def _show_or_start_fallback_locked(self, status: str):
        if not self._idle_ready_to_start():
            self._show_startup_idle_placeholder_locked(status)
            return
        self._start_idle_locked(status)

    def _start_idle_locked(self, status: str):
        if self._mixed_enabled():
            if not self._mixed_timer:
                self._start_mixed_slot_locked()
            return
        if self._weather_enabled():
            self._start_weather_locked(status)
            return
        if self._screensaver_enabled():
            self._start_screensaver_locked(status)
            return
        self._cancel_weather_locked()
        self._cancel_screensaver_locked()
        self._ensure_display().show_fallback()
        self._fallback_visible = True
        self._schedule_idle_rotation_locked(status)

    def _schedule_active_fallback_locked(self, status: str):
        if self._mixed_enabled() and self._mixed_timer:
            return
        if not self._idle_ready_to_start():
            self._show_startup_idle_placeholder_locked(status)
            return
        if self._mixed_enabled():
            self._start_idle_locked(status)
            return
        if self._weather_enabled():
            if self._weather_renderer:
                self._schedule_weather_frame_locked(status)
            else:
                self._start_weather_locked(status)
            return
        if self._screensaver_enabled():
            if self._screensaver:
                self._schedule_screensaver_frame_locked(status)
            else:
                self._start_screensaver_locked(status)
            return
        self._cancel_weather_locked()
        self._cancel_screensaver_locked()
        self._schedule_idle_rotation_locked(status)

    def _start_weather_locked(self, status: str):
        self._cancel_idle_rotation_locked()
        self._cancel_idle_start_locked()
        self._cancel_screensaver_locked()
        if self._weather_renderer is None:
            self._weather_renderer = self._new_weather_renderer()
            log.info(
                "Starting weather idle display at %s FPS; source=%s condition=%s night=%r metric=%s",
                self._weather_fps(),
                self._cfg.get('weather', {}).get('source', 'mock'),
                self._cfg.get('weather', {}).get('mock_condition', 'partly_cloudy'),
                self._cfg.get('weather', {}).get('mock_night', False),
                self._cfg.get('weather', {}).get('secondary_metric', 'humidity'),
            )
        self._ensure_display().show_weather_frame(self._weather_renderer.frame())
        self._fallback_visible = True
        self._schedule_weather_frame_locked(status)

    def _draw_screensaver_frame_locked(self) -> Optional[float]:
        """Draw the next frame, making the engine if there is none.

        Returns None, or after a failure the seconds to wait before trying a fresh engine: a
        broken frame must never leave the panel frozen or stop a rotation.
        """
        try:
            if not self._screensaver:
                self._screensaver = self._new_screensaver()
            self._ensure_display().show_screensaver_frame(self._screensaver.frame())
        except Exception:
            log.exception("Screensaver frame failed; starting it again shortly")
            self._screensaver = None
            return 5.0
        return None

    def _start_screensaver_locked(self, status: str):
        self._cancel_idle_rotation_locked()
        self._cancel_idle_start_locked()
        self._cancel_weather_locked()
        starting = self._screensaver is None
        retry_in = self._draw_screensaver_frame_locked()
        if starting:
            log.info(
                "Starting %s screensaver at %s FPS; reset interval=%ss",
                self._screensaver_engine(),
                self._screensaver_fps(),
                self._screensaver_reset_seconds(),
            )
        self._fallback_visible = True
        self._schedule_screensaver_frame_locked(status, retry_in)
        self._schedule_screensaver_reset_locked(status)

    def _show_startup_idle_placeholder_locked(self, status: str):
        self._cancel_screensaver_locked()
        self._cancel_weather_locked()
        self._cancel_idle_rotation_locked()
        self._fallback_visible = True
        self._schedule_idle_start_locked(status)

    def _schedule_idle_start_locked(self, status: str):
        if self._idle_start_timer:
            return
        seconds = self._startup_delay_remaining() if self._volumio_ready else VOLUMIO_READY_POLL_SECONDS
        if seconds <= 0:
            self._start_idle_locked(status)
            return
        self._idle_start_timer_id += 1
        timer_id = self._idle_start_timer_id
        log.info(
            "Keeping matrix uninitialized before idle display; Volumio ready=%r, next check in %.1fs",
            self._volumio_ready,
            seconds,
        )
        self._idle_start_timer = threading.Timer(
            seconds,
            self._start_idle_from_timer,
            args=(timer_id, status),
        )
        self._idle_start_timer.daemon = True
        self._idle_start_timer.start()

    def _schedule_screensaver_frame_locked(self, status: str, delay: Optional[float] = None):
        if self._screensaver_timer or (not self._screensaver and delay is None):
            return
        self._screensaver_timer_id += 1
        timer_id = self._screensaver_timer_id
        seconds = 1.0 / self._screensaver_fps()
        if delay is not None:
            seconds = delay
        elif getattr(self._screensaver, 'preferred_fps', None) is not None:
            # Render time comes out of the delay so the engine reaches its rate.
            seconds = max(0.01, seconds - self._screensaver.last_frame_seconds - self._ambient_seconds)
        self._screensaver_timer = threading.Timer(
            seconds,
            self._show_screensaver_frame_from_timer,
            args=(timer_id, status),
        )
        self._screensaver_timer.daemon = True
        self._screensaver_timer.start()

    def _schedule_weather_frame_locked(self, status: str):
        if self._weather_timer or not self._weather_renderer:
            return
        self._weather_timer_id += 1
        timer_id = self._weather_timer_id
        seconds = 1.0 / self._weather_fps()
        self._weather_timer = threading.Timer(
            seconds,
            self._show_weather_frame_from_timer,
            args=(timer_id, status),
        )
        self._weather_timer.daemon = True
        self._weather_timer.start()

    def _schedule_screensaver_reset_locked(self, status: str):
        if self._mixed_enabled():
            return
        if self._screensaver_reset_timer or not self._screensaver:
            return
        seconds = self._screensaver_reset_seconds()
        if seconds <= 0:
            return
        self._screensaver_reset_timer_id += 1
        timer_id = self._screensaver_reset_timer_id
        self._screensaver_reset_timer = threading.Timer(
            seconds,
            self._reset_screensaver_from_timer,
            args=(timer_id, status),
        )
        self._screensaver_reset_timer.daemon = True
        self._screensaver_reset_timer.start()

    def _cancel_idle_start_locked(self):
        if self._idle_start_timer:
            self._idle_start_timer.cancel()
            self._idle_start_timer = None
        self._idle_start_timer_id += 1

    def _cancel_screensaver_locked(self):
        self._cancel_idle_start_locked()
        if self._screensaver_timer:
            self._screensaver_timer.cancel()
            self._screensaver_timer = None
        self._screensaver_timer_id += 1
        if self._screensaver_reset_timer:
            self._screensaver_reset_timer.cancel()
            self._screensaver_reset_timer = None
        self._screensaver_reset_timer_id += 1
        self._screensaver = None

    def _cancel_weather_locked(self):
        self._cancel_idle_start_locked()
        if self._weather_timer:
            self._weather_timer.cancel()
            self._weather_timer = None
        self._weather_timer_id += 1
        self._weather_renderer = None

    def _start_idle_from_timer(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._idle_start_timer_id:
                return
            self._idle_start_timer = None
            if not self._display_on or not self._fallback_visible:
                self._cancel_screensaver_locked()
                return
            if self._idle_ready_to_start():
                self._start_idle_locked(status)
            else:
                self._schedule_idle_start_locked(status)

    def _show_screensaver_frame_from_timer(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._screensaver_timer_id:
                return
            self._screensaver_timer = None
            if not self._display_on or not self._fallback_visible or not self._screensaver_enabled():
                self._cancel_screensaver_locked()
                return
            starting = not self._screensaver
            retry_in = self._draw_screensaver_frame_locked()
            if starting:
                self._schedule_screensaver_reset_locked(status)
            self._schedule_screensaver_frame_locked(status, retry_in)

    def _show_weather_frame_from_timer(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._weather_timer_id:
                return
            self._weather_timer = None
            if not self._display_on or not self._fallback_visible or not self._weather_enabled():
                self._cancel_weather_locked()
                return
            if not self._weather_renderer:
                self._weather_renderer = self._new_weather_renderer()
            self._ensure_display().show_weather_frame(self._weather_renderer.frame())
            self._schedule_weather_frame_locked(status)

    def _reset_screensaver_from_timer(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._screensaver_reset_timer_id:
                return
            self._screensaver_reset_timer = None
            if not self._display_on or not self._fallback_visible or not self._screensaver_enabled():
                self._cancel_screensaver_locked()
                return
            log.info("Resetting %s screensaver state", self._screensaver_engine())
            self._screensaver = None
            self._schedule_screensaver_frame_locked(status, self._draw_screensaver_frame_locked())
            self._schedule_screensaver_reset_locked(status)

    def _rotate_idle_image_from_timer(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._idle_rotation_timer_id:
                return
            self._idle_rotation_timer = None
            if not self._display_on or not self._fallback_rotation_enabled():
                return
            self._ensure_display().show_fallback()
            self._fallback_visible = True
            self._schedule_active_fallback_locked(status)
        log.info("Status: %s — rotated idle random image", status)

    def _show_fallback_from_timer(self, timer_id: int, status: str):
        with self._overlay_lock:
            if timer_id != self._fallback_timer_id:
                return
            self._fallback_timer = None
            self._cancel_overlay_locked()
            self._cancel_progress_locked()
            if self._badge_visible:
                self._clear_badge_if_initialized()
            self._badge_visible = False
            self._show_or_start_fallback_locked(status)
        with self._state_lock:
            self._state_seq += 1
            self._current_albumart = None
            self._current_album_key = None
            self._current_track_key = None
            self._pending_track_key = None
        log.info("Status: %s — showing fallback", status)

    def _sync_progress_from_state(self, state: Dict):
        if self._progress_height() <= 0:
            with self._overlay_lock:
                self._cancel_progress_locked(clear_visible=True)
            return

        duration_ms = self._duration_ms(state.get('duration'))
        seek_ms = self._seek_ms(state.get('seek'))
        status = state.get('status', 'stop')

        if duration_ms <= 0 or self._radio_info(state):
            with self._overlay_lock:
                self._cancel_progress_locked(clear_visible=True)
            return

        with self._overlay_lock:
            if not self._may_draw():
                return
            was_playing = self._progress_playing
            old_duration_ms = self._progress_duration_ms
            seek_delta_ms = abs(self._progress_seek_ms - seek_ms)
            should_reschedule = (
                self._progress_timer is None or
                old_duration_ms != duration_ms or
                was_playing != (status == 'play') or
                seek_delta_ms > self._progress_seek_tolerance_ms(duration_ms)
            )

            if should_reschedule:
                self._cancel_progress_timer_locked()

            self._progress_duration_ms = duration_ms
            self._progress_seek_ms = max(0, min(duration_ms, seek_ms))
            self._progress_playing = status == 'play'
            self._progress_last_update = time.monotonic()
            self._draw_progress_locked(force=False)

            if should_reschedule and self._progress_playing and self._progress_seek_ms < self._progress_duration_ms:
                self._schedule_progress_locked()

    def _progress_tick(self):
        with self._overlay_lock:
            if not self._progress_playing or self._progress_duration_ms <= 0:
                self._progress_timer = None
                return

            now = time.monotonic()
            elapsed_ms = int((now - self._progress_last_update) * 1000)
            self._progress_seek_ms = min(
                self._progress_duration_ms,
                self._progress_seek_ms + max(0, elapsed_ms),
            )
            self._progress_last_update = now
            self._draw_progress_locked(force=False)

            self._progress_timer = None
            if self._progress_seek_ms < self._progress_duration_ms:
                self._schedule_progress_locked()

    def _draw_progress_locked(self, force: bool = False):
        width = self._progress_width()
        if not force and width == self._progress_last_width:
            return

        overlays = self._cfg.get('overlays', {})
        height = self._progress_height()
        foreground = self._rgb_tuple(overlays.get('progress_bar_foreground', [255, 255, 255]), (255, 255, 255))
        background = self._rgb_tuple(overlays.get('progress_bar_background'), None)

        self._ensure_display().show_progress(width, height, foreground, background)
        self._progress_last_width = width

    def _progress_width(self) -> int:
        if self._progress_duration_ms <= 0:
            return 0
        cols = self._progress_cols()
        return int(float(cols) * self._progress_seek_ms / self._progress_duration_ms)

    def _schedule_progress_locked(self):
        delay_ms = self._next_progress_delay_ms()
        self._progress_timer = threading.Timer(delay_ms / 1000.0, self._progress_tick)
        self._progress_timer.daemon = True
        self._progress_timer.start()

    def _next_progress_delay_ms(self) -> int:
        cols = self._progress_cols()
        current_width = self._progress_width()
        if current_width >= cols:
            return 0

        next_width = current_width + 1
        next_seek_ms = int(round(float(next_width) * self._progress_duration_ms / cols))
        return max(100, next_seek_ms - self._progress_seek_ms)

    def _cancel_progress_locked(self, clear_visible: bool = False):
        self._cancel_progress_timer_locked()
        self._progress_playing = False
        self._progress_seek_ms = 0
        self._progress_duration_ms = 0
        self._progress_last_width = None
        self._progress_last_update = time.monotonic()
        if clear_visible:
            self._clear_progress_if_initialized()

    def _cancel_progress_timer_locked(self):
        if self._progress_timer:
            self._progress_timer.cancel()
            self._progress_timer = None

    def _progress_cols(self) -> int:
        try:
            return max(1, int(self._cfg.get('display', {}).get('cols', 64)))
        except (TypeError, ValueError):
            return 64

    def _progress_height(self) -> int:
        try:
            rows = int(self._cfg.get('display', {}).get('rows', 64))
            height = int(self._cfg.get('overlays', {}).get('progress_bar_height', 3))
            return max(0, min(rows, height))
        except (TypeError, ValueError):
            return 3

    def _progress_seek_tolerance_ms(self, duration_ms: int) -> int:
        return max(1500, int(duration_ms / (self._progress_cols() * 2)))

    def _duration_ms(self, duration) -> int:
        try:
            return int(float(duration) * 1000)
        except (TypeError, ValueError):
            return 0

    def _seek_ms(self, seek) -> int:
        try:
            return int(float(seek))
        except (TypeError, ValueError):
            return 0

    def _fallback_rotation_enabled(self) -> bool:
        fallback = self._cfg.get('fallback', {})
        mode = str(fallback.get('mode', 'single')).strip().lower()
        return mode == 'random_folder' and self._fallback_rotate_seconds() > 0

    def _fallback_rotate_seconds(self) -> int:
        try:
            seconds = int(self._cfg.get('fallback', {}).get('rotate_seconds', 300))
            return max(0, seconds)
        except (TypeError, ValueError):
            return 300

    def _volumio_artwork_enabled(self) -> bool:
        return bool(self._cfg.get('volumio', {}).get('artwork_enabled', True))

    def _rgb_tuple(self, value, default):
        try:
            if isinstance(value, str):
                parts = [int(part.strip()) for part in value.split(',')]
            else:
                parts = [int(part) for part in value]
            if len(parts) != 3:
                raise ValueError("RGB value must have three parts")
            return tuple(max(0, min(255, part)) for part in parts)
        except Exception:
            return default

    def _load_version(self) -> str:
        try:
            with open(VERSION_PATH, 'r') as f:
                return f.read().strip() or 'unknown'
        except Exception:
            return 'unknown'

    def _log_runtime_config(self, source: str):
        display = self._cfg.get('display', {})
        schedule = self._cfg.get('schedule', {})
        overlays = self._cfg.get('overlays', {})
        fallback = self._cfg.get('fallback', {})
        screensaver = self._cfg.get('screensaver', {})
        weather = self._cfg.get('weather', {})
        volumio = self._cfg.get('volumio', {})
        log.info(
            (
                "Config %s: display_on=%r brightness=%r gamma=%r rotation=%r "
                "hardware_mapping=%r disable_hardware_pulsing=%r slowdown_gpio=%r "
                "limit_refresh_rate_hz=%r schedule_enabled=%r schedule_on=%r schedule_off=%r "
                "effective_display_on=%r volumio_artwork_enabled=%r "
                "fallback=%r fallback_mode=%r fallback_folder=%r "
                "fallback_selected=%r fallback_rotate_seconds=%r screensaver_engine=%r "
                "screensaver_palette=%r screensaver_fps=%r screensaver_reset_seconds=%r "
                "weather_source=%r weather_location=%r weather_units=%r "
                "weather_refresh_minutes=%r weather_night_icon=%r weather_fps=%r "
                "weather_mock_condition=%r weather_mock_night=%r "
                "weather_mock_moon_phase=%r weather_secondary_metric=%r "
                "startup_delay_seconds=%r "
                "progress_height=%r progress_foreground=%r "
                "progress_background=%r format_badge=%r format_font=%r badge_duration=%r "
                "scroll_info=%r scroll_after_art=%r scroll_color=%r scroll_offset=%r "
                "scroll_pause_seconds=%r scroll_speed=%r ambient=%r"
            ),
            source,
            display.get('display_on', True),
            display.get('brightness'),
            display.get('gamma'),
            display.get('rotation'),
            display.get('hardware_mapping', 'adafruit-hat-pwm'),
            display.get('disable_hardware_pulsing', False),
            display.get('slowdown_gpio'),
            display.get('limit_refresh_rate_hz', 0),
            schedule.get('enabled', False),
            schedule.get('on_time', '08:00'),
            schedule.get('off_time', '23:00'),
            self._effective_display_on(),
            volumio.get('artwork_enabled', True),
            fallback.get('image'),
            fallback.get('mode', 'single'),
            fallback.get('image_folder'),
            fallback.get('selected_image'),
            fallback.get('rotate_seconds', 300),
            screensaver.get('engine', 'brians_brain'),
            screensaver.get('palette', 'cyan_amber'),
            screensaver.get('fps', SCREENSAVER_FPS_DEFAULT),
            screensaver.get('reset_seconds', SCREENSAVER_RESET_SECONDS_DEFAULT),
            weather.get('source', 'mock'),
            weather.get('location_label', ''),
            weather.get('units', 'imperial'),
            weather.get('refresh_minutes', 10),
            weather.get('night_icon', 'moon'),
            weather.get('fps', WEATHER_FPS_DEFAULT),
            weather.get('mock_condition', 'partly_cloudy'),
            weather.get('mock_night', False),
            weather.get('mock_moon_phase', 0.55),
            weather.get('secondary_metric', 'humidity'),
            self._startup_delay_seconds(),
            overlays.get('progress_bar_height'),
            overlays.get('progress_bar_foreground'),
            overlays.get('progress_bar_background'),
            overlays.get('format_badge'),
            overlays.get('format_font', 'tom_thumb'),
            overlays.get('badge_duration'),
            overlays.get('scroll_info', 'off'),
            overlays.get('scroll_after_art', False),
            overlays.get('scroll_color'),
            overlays.get('scroll_offset', 2),
            overlays.get('scroll_pause_seconds', 20),
            overlays.get('scroll_speed', 'medium'),
            self._cfg.get('ambient', {}),
        )

    def _log_format_state(self, state: Dict):
        log.info(
            "Volumio format: service=%r trackType=%r codec=%r bitrate=%r samplerate=%r bitdepth=%r",
            state.get('service'),
            state.get('trackType'),
            state.get('codec'),
            state.get('bitrate'),
            state.get('samplerate'),
            state.get('bitdepth'),
        )

    def _fetch_albumart(self, url: str) -> Optional[Image.Image]:
        try:
            r = requests.get(url, timeout=10)
            r.raise_for_status()
            return Image.open(BytesIO(r.content)).convert('RGB')
        except Exception as e:
            log.warning("Failed to fetch albumart from %s: %s", url, e)
            return None

    def _request_shutdown(self, *_):
        self._running = False

    def _request_reload(self, *_):
        self._reload_requested = True

    def _shutdown(self):
        log.info("Shutting down")
        self._running = False
        # First stop new work: outdated artwork fetches, then the state feed.
        with self._state_lock:
            self._state_seq += 1
            self._pending_track_key = None
        self._client.stop()
        with self._overlay_lock:
            self._cancel_mixed_locked()
            self._cancel_album_art_timer_locked()
            self._cancel_fallback_locked()
            self._cancel_idle_rotation_locked()
            self._cancel_screensaver_locked()
            self._cancel_weather_locked()
            self._cancel_overlay_locked()
            self._cancel_progress_locked()
            self._badge_visible = False
            self._clear_display_if_initialized()
            self._fallback_visible = False
        sys.exit(0)

    def _reload(self, *_):
        log.info("SIGHUP received — reloading config")
        try:
            cfg = toml.load(self._config_path)
            with self._overlay_lock:
                self._configure_locked(cfg)
            self._volumio_ready = False
            self._volumio_ready_at = None
            self._volumio_ready_timeout_logged = False
            self._log_runtime_config("reload")
            was_on = self._display_on
            self._display_on = self._effective_display_on()
            new_format_badge = self._cfg.get('overlays', {}).get('format_badge', False)
            with self._overlay_lock:
                self._cancel_mixed_locked()
                self._mixed_queue = []
                self._mixed_last = None
                self._cancel_album_art_timer_locked()
                self._cancel_fallback_locked()
                self._cancel_idle_rotation_locked()
                self._cancel_screensaver_locked()
                self._cancel_weather_locked()
                self._cancel_overlay_locked()
                self._cancel_progress_locked(clear_visible=True)
                self._scroller.reset()
                self._clear_scroll_locked()
                if not new_format_badge and self._badge_visible:
                    self._clear_badge_if_initialized()
                self._badge_visible = False
                if self._display is not None:
                    self._display.reconfigure(self._cfg)
                self._fallback_visible = False
            if not self._display_on:
                self._clear_display_for_power_off("Display off")
            elif not was_on:
                self._request_redisplay("Display on")
            else:
                self._request_redisplay("Config reloaded — requesting redisplay")
        except Exception as e:
            log.warning("Config reload failed: %s", e)

    def _effective_display_on(self, state: Optional[Dict] = None) -> bool:
        display = self._cfg.get('display', {})
        if not display.get('display_on', True):
            return False
        if self._schedule_allows_display():
            return True
        return self._playback_artwork_overrides_schedule(state)

    def _playback_artwork_overrides_schedule(self, state: Optional[Dict] = None) -> bool:
        if not self._volumio_artwork_enabled():
            return False
        state = state or self._last_state
        return state.get('status') == 'play'

    def _schedule_allows_display(self) -> bool:
        schedule = self._cfg.get('schedule', {})
        if not schedule.get('enabled', False):
            return True

        on_minute = self._time_of_day_minutes(schedule.get('on_time', '08:00'))
        off_minute = self._time_of_day_minutes(schedule.get('off_time', '23:00'))
        if on_minute is None or off_minute is None or on_minute == off_minute:
            return True

        now = time.localtime()
        current_minute = now.tm_hour * 60 + now.tm_min
        if on_minute < off_minute:
            return on_minute <= current_minute < off_minute
        return current_minute >= on_minute or current_minute < off_minute

    def _time_of_day_minutes(self, value) -> Optional[int]:
        parts = str(value or '').strip().split(':')
        if len(parts) != 2:
            return None
        try:
            hour = int(parts[0])
            minute = int(parts[1])
        except ValueError:
            return None
        if hour < 0 or hour > 23 or minute < 0 or minute > 59:
            return None
        return hour * 60 + minute

    def _apply_display_schedule(self):
        effective_on = self._effective_display_on()
        if effective_on == self._display_on:
            return
        self._display_on = effective_on
        if effective_on:
            self._request_redisplay("Display on by schedule")
        else:
            self._clear_display_for_power_off("Display off by schedule")

    def _clear_display_for_power_off(self, message: str):
        with self._overlay_lock:
            self._cancel_mixed_locked()
            self._cancel_album_art_timer_locked()
            self._cancel_fallback_locked()
            self._cancel_idle_rotation_locked()
            self._cancel_screensaver_locked()
            self._cancel_weather_locked()
            self._cancel_overlay_locked()
            self._cancel_progress_locked(clear_visible=True)
            self._badge_visible = False
            self._clear_display_if_initialized()
            self._fallback_visible = False
        self._clear_current_track_state()
        log.info(message)

    def _request_redisplay(self, message: str):
        self._clear_current_track_state()
        self._client.request_state()
        log.info(message)

    def run(self):
        if self._display_on:
            with self._overlay_lock:
                self._show_or_start_fallback_locked('startup')
        else:
            with self._overlay_lock:
                self._clear_display_if_initialized()
        self._client.start()
        threading.Thread(target=self._scroll_loop, daemon=True, name='scroll-info').start()
        threading.Thread(target=self._ambient_loop, daemon=True, name='ambient-info').start()
        log.info("Vinyltron running")
        next_schedule_check = 0.0
        while self._running:
            if self._reload_requested:
                self._reload_requested = False
                self._reload()
            if time.monotonic() >= next_schedule_check:
                self._apply_display_schedule()
                next_schedule_check = time.monotonic() + 1
            time.sleep(0.2)
        self._shutdown()


if __name__ == '__main__':
    config = sys.argv[1] if len(sys.argv) > 1 else 'config.toml'
    Vinyltron(config).run()
