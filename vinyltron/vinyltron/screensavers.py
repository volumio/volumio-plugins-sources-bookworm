import logging
import math
import os
import random
import struct
import threading
import time
from array import array
from datetime import datetime, timezone
from typing import Dict, List, NamedTuple, Tuple

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from globe import (DEMO_TARGETS, FLY, HOLD, LEVEL_UP, SPIN, ZOOM_IN, ZOOM_OUT, Camera, Director,
                   GlobeData, Renderer, graticule, level_radius, next_level, sun_vector,
                   unit_vector, view_half_angle)
from places import DotField, Picker, TextStrip, describe, load_cities, load_font, load_photo, load_places


log = logging.getLogger('vinyltron')

RGB = Tuple[int, int, int]

# (line, accent, accent_dim). The accents are for place markers.
GLOBE_PALETTES: Dict[str, Tuple[RGB, RGB, RGB]] = {
    'amber':         ((200, 218, 240), (245, 166, 35), (138, 155, 176)),
    'cyan_amber':    ((0, 220, 255), (255, 160, 0), (130, 80, 0)),
    'green_magenta': ((60, 255, 80), (255, 40, 220), (120, 0, 110)),
    'blue_red':      ((50, 120, 255), (255, 35, 45), (130, 0, 20)),
    'white_violet':  ((245, 245, 255), (150, 60, 255), (70, 0, 120)),
}

GLOBE_BACKGROUNDS: Dict[str, RGB] = {'black': (0, 0, 0), 'navy': (8, 13, 26)}

_GLOBE_ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets', 'globe')
_globe_data = None
# Director state carried over when the daemon recreates the engine (periodic
# reset, mixed rotation slot, playback), so the tour continues where it left off.
_globe_state = None

_GLOBE_TILED = ('coast_50', 'borders_50', 'states_50', 'lakes_50', 'coast_10', 'borders_10',
                'urban_10', 'lakes_10', 'rivers_10')


def _load_globe_data():
    """Load the prebuilt layers once per process; the daemon recreates engines."""
    global _globe_data
    if _globe_data is None:
        def path(name):
            return os.path.join(_GLOBE_ASSETS, name + '.bin')

        try:
            paths = {'coast': path('coast_110'), 'borders': path('borders_110')}
            paths.update((name, path(name)) for name in _GLOBE_TILED)
            _globe_data = GlobeData.load(paths, countries=path('countries'))
        except (OSError, ValueError, struct.error) as error:
            log.warning("Globe geometry unavailable (%s); drawing the graticule only", error)
            return GlobeData({})
    return _globe_data


GLOBE_DATA_DIR = '/data/INTERNAL/Vinyltron/places'
_book_cache = {}     # data_dir -> (mtimes, (places, DotField) or None)
_cities = None


def _load_photo_book(data_dir):
    """(places, dots) from data_dir, or None. Reloads when places.json or the photos change."""
    if not data_dir:
        return None
    try:
        mtime = [os.path.getmtime(os.path.join(data_dir, 'places.json')), None]
    except OSError:
        return None  # no photo book: the usual case
    try:
        # a missing photo that was put back changes only its folder
        mtime[1] = os.path.getmtime(os.path.join(data_dir, 'photos'))
    except OSError:
        pass
    cached = _book_cache.get(data_dir)
    if not cached or cached[0] != mtime:
        try:
            places = load_places(data_dir)
            book = (places, DotField(places))
            log.info("Globe loaded %d places from %s", len(places), data_dir)
        except (OSError, ValueError) as error:
            # A hand-written file: say what is wrong, once per edit.
            log.warning("Globe cannot read places.json (%s); touring cities", error)
            book = None
        cached = _book_cache[data_dir] = (mtime, book)
    return cached[1]


def _load_city_tour():
    global _cities
    if _cities is None:
        try:
            _cities = load_cities(os.path.join(_GLOBE_ASSETS, 'cities.json'))
        except (OSError, ValueError) as error:
            log.warning("Globe city list unavailable: %s", error)
            return []
    return _cities


def _number(value, default, low, high):
    try:
        value = float(value)
    except (TypeError, ValueError):
        return default
    if not math.isfinite(value):
        return default
    return max(low, min(high, value))


class Globe:
    """Wireframe Earth that spins, flies to a city and zooms in.

    Geometry, projection and the camera director live in globe.py.
    """

    CROSSFADE_SECONDS = 0.4
    PHOTO_FADE_SECONDS = 0.5
    TEXT_SPEED = 24  # pixels per second
    PULSE_SECONDS = 1.6
    # Tile decoding allowed per frame; a still hold has time to spare.
    PREFETCH_SECONDS = {FLY: 0.008, ZOOM_IN: 0.008, HOLD: 0.025}

    def __init__(self, width: int, height: int, palette: str = 'amber', seed: str = '',
                 fps=15, spin_seconds=60, tilt_degrees=23.4, graticule_degrees=30,
                 borders=True, show_back=False, terminator=False, supersample=4,
                 background='black', coast_brightness=1.0, borders_brightness=0.40,
                 graticule_brightness=0.12, limb_brightness=0.25, back_brightness=0.08,
                 zoom=True, spin_hold_seconds=30, hold_seconds=8, zoom_in_seconds=4,
                 zoom_out_seconds=3, city_radius=3000, urban_brightness=0.30,
                 states_brightness=0.22, rivers_brightness=0.35, lakes_brightness=0.60,
                 target='', persist=None, data_dir=GLOBE_DATA_DIR, pick_mode='even',
                 show_place_dots=True, show_photos=True, photo_seconds=4, max_photos=3,
                 prefer_photos=True, home_country='', home_share=0.66,
                 clock=time.monotonic):
        self.width, self.height = int(width), int(height)
        self.preferred_fps = int(_number(fps, 15, 2, 24))
        self.last_frame_seconds = 0.0
        self.terminator = bool(terminator)
        self.back_brightness = _number(back_brightness, 0.08, 0.0, 1.0) if show_back else 0.0
        self.limb_brightness = _number(limb_brightness, 0.25, 0.0, 1.0)
        self._clock = clock
        self._last_tick = None

        self.data = _load_globe_data()
        load_font()
        self.graticule = graticule(_number(graticule_degrees, 30.0, 0.0, 90.0))
        self.brightness = {
            'graticule': _number(graticule_brightness, 0.12, 0.0, 1.0),
            'coast': _number(coast_brightness, 1.0, 0.0, 1.0),
            'borders': _number(borders_brightness, 0.40, 0.0, 1.0) if borders else 0.0,
            'states': _number(states_brightness, 0.22, 0.0, 1.0) if borders else 0.0,
            'urban': _number(urban_brightness, 0.30, 0.0, 1.0),
            'rivers': _number(rivers_brightness, 0.35, 0.0, 1.0),
            'lakes': _number(lakes_brightness, 0.60, 0.0, 1.0),
        }

        # Without a seed the phase follows the wall clock.
        spin_seconds = _number(spin_seconds, 60.0, 5.0, 3600.0)
        tilt = _number(tilt_degrees, 23.4, -90.0, 90.0)
        rng = random.Random(seed or None)
        if seed:
            start = rng.uniform(-180.0, 180.0)
        else:
            start = -360.0 * (time.time() % spin_seconds) / spin_seconds
            start = (start + 180.0) % 360.0 - 180.0
        home = min(self.width, self.height) / 2.0 - 2.0

        # The user's photo book if there is one, otherwise the built-in cities.
        # target names one city and is for tests and the simulator.
        wanted = str(target or '').strip().lower()
        book = None if wanted else _load_photo_book(str(data_dir or ''))
        places = book[0] if book else _load_city_tour()
        targets = DEMO_TARGETS
        if wanted:
            targets = [t for t in DEMO_TARGETS if t[0].lower() == wanted] or DEMO_TARGETS
            places = [p for p in places if p.city.lower() == wanted]
        self.places = {p.id: p for p in places}
        self.dots = book[1] if book and show_place_dots else None
        self.photo_dir = os.path.join(str(data_dir), 'photos')
        self.show_photos = bool(show_photos)
        self.photo_seconds = _number(photo_seconds, 4.0, 1.0, 60.0)
        self.max_photos = int(_number(max_photos, 3, 0, 10))
        self.hold_seconds = _number(hold_seconds, 8.0, 1.0, 600.0)
        self._visit = (None, None, [], None)  # (place id, text strip, photos, loader)
        picker = (Picker(places, str(pick_mode).strip().lower(), rng, self.data.countries,
                         prefer_photos=bool(prefer_photos), home_country=str(home_country),
                         home_share=_number(home_share, 0.66, 0.0, 1.0))
                  if places and not wanted else None)
        # The demo target keeps its own name so that its label can be shown.
        self._label = places[0].id if wanted and places else None

        self.director = Director(
            start, tilt=tilt, spin_seconds=spin_seconds, home_radius=home, zoom=bool(zoom),
            spin_hold=_number(spin_hold_seconds, 30.0, 1.0, 3600.0),
            hold_seconds=self.hold_seconds,
            picker=picker, recent_limit=picker.memory if picker else Director.RECENT,
            hold_for=self._hold_for,
            zoom_in_seconds=_number(zoom_in_seconds, 4.0, 1.0, 30.0),
            zoom_out_seconds=_number(zoom_out_seconds, 3.0, 1.0, 30.0),
            city_radius=_number(city_radius, 3000.0, 1200.0, 8000.0),
            targets=targets, countries=self.data.countries, rng=rng,
        )
        self.persist = not seed and not wanted if persist is None else bool(persist)
        if self.persist and _globe_state and self.director.zoom:
            # Carry on a visit only if its place is still in what is being shown.
            known = set(self.places) | {t[0] for t in targets}
            if (_globe_state.get('target') or (None,))[0] in known | {None}:
                self.director.restore(_globe_state)
        self.camera = Camera(tilt_degrees=tilt, lon_degrees=start, radius=home)
        self.renderer = Renderer(
            self.width, self.height,
            supersample=int(_number(supersample, 4, 1, 4)),
            line_color=GLOBE_PALETTES.get(palette, GLOBE_PALETTES['amber'])[0],
            background=GLOBE_BACKGROUNDS.get(str(background).lower(), (0, 0, 0)),
        )
        self.line_color, self.accent, self.accent_dim = GLOBE_PALETTES.get(
            palette, GLOBE_PALETTES['amber'])
        self.level = next_level(0, self.director.radius)
        self._outgoing = None  # (canvas, radius) of the level being faded out
        self._canvas = None    # (canvas, radius) last drawn
        self._mix = 1.0
        self._prefetch = None
        self._cache = (None, None)

    def layers(self, level: int, centre, radius: float):
        """Drawing layers for a level of detail, dimmest first."""
        b = self.brightness
        if level == 0:
            fade = max(0.0, min(1.0, (LEVEL_UP[0] - radius) / (LEVEL_UP[0] - self.director.home_radius)))
            return [(self.graticule, b['graticule'] * fade),
                    (self.data.layers.get('borders', []), b['borders']),
                    (self.data.layers.get('coast', []), b['coast'])]
        angle = view_half_angle(self.width, self.height, level_radius(level, radius))

        def tiles(name):
            layer = self.data.tiled.get(name)
            return layer.polylines(layer.tiles_near(centre, angle)) if layer else []

        if level == 1:
            return [(tiles('states_50'), b['states']), (tiles('borders_50'), b['borders']),
                    (tiles('lakes_50'), b['lakes']), (tiles('coast_50'), b['coast'])]
        return [(tiles('urban_10'), b['urban'], True), (tiles('rivers_10'), b['rivers']),
                (tiles('borders_10'), b['borders']), (tiles('lakes_10'), b['lakes']),
                (tiles('coast_10'), b['coast'])]

    def _prefetch_tiles(self, place):
        """Decode the target's tiles a few at a time, before the zoom needs them."""
        centre = unit_vector(*place)
        for name in _GLOBE_TILED:
            layer = self.data.tiled.get(name)
            if layer:
                level = 1 if name.endswith('_50') else 2
                angle = view_half_angle(self.width, self.height, level_radius(level, 0.0))
                for key in layer.tiles_near(centre, angle):
                    yield from layer.load_tile(key)

    def _start_visit(self, place_id):
        """Render the place's text and load its photos, off the frame loop."""
        if place_id == self._visit[0]:
            return
        strip, photos, loader = None, [], None
        place = self.places.get(place_id) or self.places.get(self._label)
        if place:
            strip = TextStrip(describe(place), {
                'place': self.line_color, 'name': self.accent, 'detail': self.accent_dim})
            names = place.photos[:self.max_photos] if self.show_photos else ()
            if names:
                loader = threading.Thread(target=self._load_photos, args=(names, photos), daemon=True)
                loader.start()
        self._visit = (place_id, strip, photos, loader)

    def _load_photos(self, names, photos):
        for name in names:
            try:
                photos.append(load_photo(os.path.join(self.photo_dir, name), self.width, self.height))
            except Exception as error:  # one bad file must not end the screensaver
                log.warning("Globe skipped photo %s: %s", name, error)

    def _visit_for(self, place_id):
        """The text strip and photos of a place, ready to show."""
        self._start_visit(place_id)
        _, strip, photos, loader = self._visit
        if loader:
            # Normally long finished: loading started when the flight did.
            loader.join(2.0)
            photos = list(photos)
            self._visit = (place_id, strip, photos, None)
        return strip, photos

    def _map_seconds(self, strip):
        if not strip:
            return self.hold_seconds
        return max(self.hold_seconds, strip.seconds(self.width, self.TEXT_SPEED))

    def _hold_for(self, target):
        """Map and text first, then each photo, then a fade back to the map."""
        strip, photos = self._visit_for(target[0])
        extra = len(photos) * self.photo_seconds + self.PHOTO_FADE_SECONDS if photos else 0.0
        return self._map_seconds(strip) + extra

    def _hold_overlay(self, image):
        director = self.director
        strip, photos = self._visit_for(director.target[0])
        if not strip:
            return image
        map_seconds = self._map_seconds(strip)
        t = director.t
        if t < map_seconds:
            return strip.draw(image, t, self.TEXT_SPEED)
        if not photos:
            return image
        t -= map_seconds
        index = int(t // self.photo_seconds)
        within = t - index * self.photo_seconds
        before = photos[min(index, len(photos)) - 1] if index else image
        after = photos[index] if index < len(photos) else image
        mix = within / self.PHOTO_FADE_SECONDS
        return after.copy() if mix >= 1.0 else Image.blend(before, after, max(0.0, mix))

    def _marker_strength(self):
        d = self.director
        if d.state == FLY:
            return min(1.0, d.t)
        if d.state == ZOOM_OUT:
            return max(0.0, 1.0 - d.t / d.zoom_out_seconds)
        return 1.0 if d.state in (ZOOM_IN, HOLD) else 0.0

    def frame(self) -> Image.Image:
        global _globe_state
        started = time.perf_counter()
        now = self._clock()
        elapsed = 0.0
        if self._last_tick is not None:
            # Move by elapsed time; a long stall resumes rather than jumps.
            elapsed = max(0.0, min(0.5, now - self._last_tick))
        self._last_tick = now
        director = self.director
        state = director.state
        director.update(elapsed)
        if self.persist:
            _globe_state = director.snapshot()
        if director.state == FLY and state != FLY:
            self._start_visit(director.target[0])

        budget = self.PREFETCH_SECONDS.get(director.state)
        if budget:
            if self._prefetch is None or (director.state == FLY and state != FLY):
                self._prefetch = self._prefetch_tiles(director.target[1:3])
            deadline = time.perf_counter() + budget
            for _ in self._prefetch:
                if time.perf_counter() > deadline:
                    break

        radius = director.radius
        level = next_level(self.level, radius)
        if level != self.level:
            self.level = level
            self._outgoing, self._mix = self._canvas, 0.0
        elif self._mix < 1.0:
            self._mix = min(1.0, self._mix + elapsed / self.CROSSFADE_SECONDS)

        self.camera.look(director.lat, director.lon)
        self.camera.radius = radius
        matrix = self.camera.matrix()
        sun = sun_vector(datetime.now(timezone.utc)) if self.terminator else None
        key = (director.lat, director.lon, radius, self.level, self._mix,
               int(time.time() // 60) if self.terminator else 0)
        if key != self._cache[0]:
            centre = unit_vector(director.lat, director.lon)
            canvas = self.renderer.canvas(
                matrix, radius, self.layers(self.level, centre, radius),
                limb=self.limb_brightness, back=self.back_brightness, sun=sun,
            )
            self._canvas = (canvas, radius)
            if self._mix < 1.0 and self._outgoing:
                canvas = self.renderer.crossfade(*self._outgoing, canvas, radius, self._mix)
            image = self.renderer.tint(canvas)
            if self.dots:
                image = self.dots.draw(image, matrix, radius, (self.accent, self.accent_dim))
            self._cache = (key, image)  # a still view only redraws the marker
        image = self._cache[1]
        strength = self._marker_strength()
        if strength > 0.0 and director.state != SPIN:
            image = self.renderer.marker(
                image, matrix, radius, director.target[1:3], self.accent,
                (director.t / self.PULSE_SECONDS) % 1.0, strength)
        else:
            image = image.copy()
        if director.state == HOLD:
            image = self._hold_overlay(image)
        self.last_frame_seconds = time.perf_counter() - started
        return image


BRIANS_BRAIN_PALETTES: Dict[str, Tuple[RGB, RGB]] = {
    'cyan_amber': ((0, 220, 255), (160, 42, 0)),
    'green_magenta': ((60, 255, 80), (90, 0, 150)),
    'blue_red': ((50, 120, 255), (150, 0, 20)),
    'white_violet': ((245, 245, 255), (70, 0, 120)),
}

LANGTONS_ANT_PALETTES: Dict[str, Tuple[RGB, ...]] = {
    'cyan_amber': ((0, 220, 255), (255, 150, 0), (50, 80, 255), (255, 40, 120)),
    'green_magenta': ((60, 255, 80), (255, 40, 220), (0, 190, 255), (255, 180, 30)),
    'blue_red': ((50, 120, 255), (255, 35, 45), (0, 230, 210), (255, 170, 0)),
    'white_violet': ((245, 245, 255), (150, 60, 255), (70, 220, 255), (255, 90, 190)),
}

CHAOS_GAME_PALETTES: Dict[str, Tuple[RGB, ...]] = {
    'cyan_amber': ((0, 220, 255), (255, 170, 0), (255, 60, 130)),
    'green_magenta': ((60, 255, 80), (255, 40, 220), (40, 200, 255)),
    'blue_red': ((50, 120, 255), (255, 35, 45), (0, 230, 210)),
    'white_violet': ((245, 245, 255), (160, 70, 255), (70, 210, 255)),
}

GRAY_SCOTT_PALETTES: Dict[str, Tuple[RGB, ...]] = {
    'cyan_amber': ((5, 10, 25), (0, 70, 110), (0, 200, 255), (255, 210, 90), (255, 140, 30)),
    'green_magenta': ((10, 0, 20), (90, 0, 110), (200, 20, 160), (120, 230, 120), (60, 255, 80)),
    'blue_red': ((5, 5, 25), (20, 50, 140), (40, 110, 255), (255, 90, 70), (255, 50, 50)),
    'white_violet': ((10, 0, 30), (70, 0, 90), (200, 20, 160), (80, 180, 255), (140, 255, 255)),
}


class RadarGarden:
    """A rotating beam reveals source-image pixels with a fading afterglow."""

    def __init__(self, width: int, height: int, palette: str = 'cyan_amber',
                 seed: str = '', image=None, source_provider=None):
        self.width, self.height = int(width), int(height)
        self.source_provider = source_provider
        self.source = None
        self.source_key = None
        self.angle = random.Random(seed or None).uniform(0, math.tau)
        self.angles = [
            math.atan2(y-(height-1)/2, x-(width-1)/2) % math.tau
            for y in range(height) for x in range(width)
        ]
        self.levels = [0.0] * (width * height)
        self._set_source(image or Image.new('RGB', (width, height)))

    def _set_source(self, image):
        from PIL import ImageOps
        self.source = list(ImageOps.fit(image.convert('RGB'),
                                       (self.width, self.height)).getdata())
        self.levels = [0.0] * len(self.angles)

    def frame(self) -> Image.Image:
        if self.source_provider:
            key, image = self.source_provider()
            if key != self.source_key:
                self._set_source(image)
                self.source_key = key
        previous = self.angle
        step = 0.075
        self.angle = (self.angle + step) % math.tau
        pixels = bytearray(len(self.angles)*3)
        for i, angle in enumerate(self.angles):
            # Illuminate the full angular sector crossed since the previous frame;
            # no gaps at the corners or when the sweep wraps through zero.
            if (angle-previous) % math.tau <= step:
                self.levels[i] = 1.0
            else:
                self.levels[i] *= 0.955
            offset = i*3
            for channel in range(3):
                pixels[offset+channel] = round(self.source[i][channel]*self.levels[i])
        return Image.frombytes('RGB', (self.width, self.height), bytes(pixels))

class RainOnGlass:
    """Growing, merging droplets refract a blurred, slowly drifting city glow."""

    def __init__(self, width: int, height: int, palette: str = 'cyan_amber', seed: str = ''):
        self.width, self.height = int(width), int(height)
        self.colors = LANGTONS_ANT_PALETTES.get(palette, LANGTONS_ANT_PALETTES['cyan_amber'])
        self.random = random.Random(seed or None)
        self.drops = []
        self.tick = 0
        self.wet = Image.new('RGB', (self.width, self.height))
        self.fade = [int(v * 0.86) for v in range(256)] * 3
        self.lights = [(self.random.uniform(0, self.width), self.random.uniform(0, self.height),
                        self.random.uniform(4, 11), self.colors[i % len(self.colors)])
                       for i in range(9)]
        for _ in range(24):
            self._spawn()

    def _spawn(self):
        self.drops.append([self.random.uniform(1, max(1, self.width - 2)),
                           self.random.uniform(0, self.height - 1),
                           self.random.uniform(0.4, 1.8), 0.0])

    def frame(self) -> Image.Image:
        self.tick += 1
        background = Image.new('RGB', (self.width, self.height), (2, 4, 9))
        glow = ImageDraw.Draw(background)
        for i, (x, y, radius, color) in enumerate(self.lights):
            x += math.sin(self.tick * 0.008 + i) * 3
            glow.ellipse((x-radius, y-radius, x+radius, y+radius),
                         fill=tuple(int(v * 0.30) for v in color))
        background = background.filter(ImageFilter.GaussianBlur(5))
        self.wet = self.wet.point(self.fade)
        streaks = ImageDraw.Draw(self.wet)
        if len(self.drops) < 60 and self.random.random() < 0.8:
            self._spawn()
        for drop in self.drops:
            x, y, area, speed = drop
            area += 0.012
            if area > 3.0:
                speed = min(2.5, speed + 0.07 * math.sqrt(area))
            previous = (x, y)
            x += math.sin(y * 0.25 + x) * speed * 0.055
            y += speed
            if speed:
                streaks.line((previous, (x, y)), fill=(22, 32, 42), width=1)
            drop[:] = x, y, area, speed
        # Area is conserved when touching droplets coalesce.
        for i in range(len(self.drops)):
            a = self.drops[i]
            if not a[2]:
                continue
            for b in self.drops[i+1:]:
                if not b[2]:
                    continue
                if math.hypot(a[0]-b[0], a[1]-b[1]) < (math.sqrt(a[2])+math.sqrt(b[2])) * 0.65:
                    total = a[2] + b[2]
                    a[0] = (a[0]*a[2]+b[0]*b[2])/total
                    a[1] = (a[1]*a[2]+b[1]*b[2])/total
                    a[2], a[3], b[2] = total, max(a[3], b[3]), 0.0
        self.drops = [d for d in self.drops if d[2] and d[1] < self.height + 4]
        # Blend faint wet tracks into the glow before drawing glass-like lenses.
        frame = ImageChops.add(background, self.wet)
        draw = ImageDraw.Draw(frame)
        for x, y, area, speed in self.drops:
            radius = min(3.5, math.sqrt(area) * 0.65)
            elongation = 1 + speed * 0.30
            px = max(0, min(self.width-1, round(x-radius)))
            py = max(0, min(self.height-1, round(y+radius)))
            refracted = background.getpixel((px, py))
            lens = tuple(min(255, int(v * 2.8) + 14) for v in refracted)
            draw.ellipse((x-radius, y-radius*elongation, x+radius, y+radius*elongation),
                         fill=(2, 5, 10), outline=lens)
            if radius > 0.65:
                draw.point((round(x-radius*0.4), round(y-radius*0.5)), fill=(145, 180, 195))
        return frame


class GravityBallet:
    """Softened Newtonian gravity, integrated with velocity Verlet.

    A heavy central body and four lighter orbiters exchange momentum. Coordinates
    are physical simulation units; only the drawing is scaled to the panel.
    """

    def __init__(self, width: int, height: int, palette: str = 'cyan_amber', seed: str = ''):
        self.width, self.height = int(width), int(height)
        self.colors = LANGTONS_ANT_PALETTES.get(palette, LANGTONS_ANT_PALETTES['cyan_amber'])
        self.random = random.Random(seed or None)
        self.trails = Image.new('RGB', (self.width, self.height))
        self._fade_lut = [max(0, int(v * 0.94) - 1) for v in range(256)] * 3
        self.masses = [120.0, 1.2, 1.6, 2.0, 2.4]
        self.positions = [[0.0, 0.0]]
        self.velocities = [[0.0, 0.0]]
        direction = self.random.choice((-1, 1))
        for radius in (7.0, 12.0, 18.0, 25.0):
            angle = self.random.uniform(0, math.tau)
            # Slightly sub-circular speeds produce gently elliptical orbits.
            speed = math.sqrt(120.0 / radius) * self.random.uniform(0.86, 1.0)
            self.positions.append([radius * math.cos(angle), radius * math.sin(angle)])
            self.velocities.append([-direction * speed * math.sin(angle), direction * speed * math.cos(angle)])
        for axis in (0, 1):
            self.velocities[0][axis] = -sum(
                self.masses[i] * self.velocities[i][axis] for i in range(1, 5)
            ) / self.masses[0]
        self.accelerations = self._accelerations()

    def _accelerations(self):
        result = [[0.0, 0.0] for _ in self.masses]
        for i in range(len(self.masses)):
            for j in range(i + 1, len(self.masses)):
                dx = self.positions[j][0] - self.positions[i][0]
                dy = self.positions[j][1] - self.positions[i][1]
                # Softening prevents singular forces in close encounters.
                force = (dx * dx + dy * dy + 0.8 ** 2) ** -1.5
                for axis, delta in enumerate((dx, dy)):
                    result[i][axis] += self.masses[j] * delta * force
                    result[j][axis] -= self.masses[i] * delta * force
        return result

    def frame(self) -> Image.Image:
        self.trails = self.trails.point(self._fade_lut)
        draw = ImageDraw.Draw(self.trails)
        scale = (min(self.width, self.height) - 6) / 60.0
        cx, cy = (self.width - 1) / 2, (self.height - 1) / 2
        dt = 0.05
        for _ in range(8):
            for i in range(len(self.masses)):
                for axis in (0, 1):
                    self.velocities[i][axis] += 0.5 * dt * self.accelerations[i][axis]
                    self.positions[i][axis] += dt * self.velocities[i][axis]
            self.accelerations = self._accelerations()
            for i in range(len(self.masses)):
                for axis in (0, 1):
                    self.velocities[i][axis] += 0.5 * dt * self.accelerations[i][axis]
                if i:
                    # Follow the star without modifying the simulated trajectories.
                    x = cx + (self.positions[i][0] - self.positions[0][0]) * scale
                    y = cy + (self.positions[i][1] - self.positions[0][1]) * scale
                    if 0 <= x < self.width and 0 <= y < self.height:
                        draw.point((round(x), round(y)), fill=self.colors[(i - 1) % len(self.colors)])
        frame = self.trails.copy()
        heads = ImageDraw.Draw(frame)
        heads.ellipse((cx - 1, cy - 1, cx + 1, cy + 1), fill=(255, 235, 190))
        for i in range(1, len(self.masses)):
            x = cx + (self.positions[i][0] - self.positions[0][0]) * scale
            y = cy + (self.positions[i][1] - self.positions[0][1]) * scale
            if 0 <= x < self.width and 0 <= y < self.height:
                heads.point((round(x), round(y)), fill=(255, 255, 255))
        return frame


class Ant(NamedTuple):
    x: int
    y: int
    direction: int
    color_index: int


class BriansBrain:
    def __init__(
        self,
        width: int,
        height: int,
        palette: str = 'cyan_amber',
        density: float = 0.22,
        seed: str = '',
    ):
        self.width = int(width)
        self.height = int(height)
        self.size = self.width * self.height
        self.state = bytearray(self.size)
        self.next_state = bytearray(self.size)
        self.rgb = bytearray(self.size * 3)
        self.neighbors = self._build_neighbors()
        self.ready_rgb, self.dying_rgb = self._palette(palette)
        self.dead_rgb = (0, 0, 0)
        self.random = random.Random(seed or None)
        self.density = max(0.02, min(0.45, float(density)))
        self._seed()

    def _build_neighbors(self):
        neighbors = []
        for y in range(self.height):
            y_up = (y - 1) % self.height
            y_down = (y + 1) % self.height
            row = y * self.width
            row_up = y_up * self.width
            row_down = y_down * self.width
            for x in range(self.width):
                x_left = (x - 1) % self.width
                x_right = (x + 1) % self.width
                neighbors.append((
                    row_up + x_left,
                    row_up + x,
                    row_up + x_right,
                    row + x_left,
                    row + x_right,
                    row_down + x_left,
                    row_down + x,
                    row_down + x_right,
                ))
        return neighbors

    def _palette(self, name: str) -> Tuple[RGB, RGB]:
        return BRIANS_BRAIN_PALETTES.get(name, BRIANS_BRAIN_PALETTES['cyan_amber'])

    def _seed(self):
        state = self.state
        density = self.density
        rand = self.random.random
        for i in range(self.size):
            state[i] = 1 if rand() < density else 0

    def frame(self) -> Image.Image:
        self._step()
        self._render_rgb()
        return Image.frombytes('RGB', (self.width, self.height), bytes(self.rgb))

    def _step(self):
        state = self.state
        next_state = self.next_state
        neighbors = self.neighbors
        active = 0

        for i in range(self.size):
            cell = state[i]
            if cell == 1:
                next_state[i] = 2
                active += 1
            elif cell == 2:
                next_state[i] = 0
            else:
                ready_neighbors = 0
                for n in neighbors[i]:
                    if state[n] == 1:
                        ready_neighbors += 1
                if ready_neighbors == 2:
                    next_state[i] = 1
                    active += 1
                else:
                    next_state[i] = 0

        self.state, self.next_state = self.next_state, self.state
        if active < 8:
            self._seed()

    def _render_rgb(self):
        state = self.state
        rgb = self.rgb
        ready = self.ready_rgb
        dying = self.dying_rgb
        dead = self.dead_rgb

        j = 0
        for cell in state:
            if cell == 1:
                color = ready
            elif cell == 2:
                color = dying
            else:
                color = dead
            rgb[j] = color[0]
            rgb[j + 1] = color[1]
            rgb[j + 2] = color[2]
            j += 3


class LangtonsAnt:
    def __init__(
        self,
        width: int,
        height: int,
        palette: str = 'cyan_amber',
        ant_count: int = 4,
        steps_per_frame: int = 96,
        seed: str = '',
    ):
        self.width = int(width)
        self.height = int(height)
        self.size = self.width * self.height
        self.state = bytearray(self.size)
        self.rgb = bytearray(self.size * 3)
        self.random = random.Random(seed or None)
        self.colors = self._palette(palette)
        self.ant_count = max(1, min(8, int(ant_count)))
        self.steps_per_frame = max(1, min(512, int(steps_per_frame)))
        self.ants: List[Ant] = []
        self._seed()

    def _palette(self, name: str) -> Tuple[RGB, ...]:
        return LANGTONS_ANT_PALETTES.get(name, LANGTONS_ANT_PALETTES['cyan_amber'])

    def _seed(self):
        self.state[:] = b'\x00' * self.size
        self.rgb[:] = b'\x00' * (self.size * 3)
        self.ants = []
        used = set()
        for i in range(self.ant_count):
            for _ in range(32):
                x = self.random.randrange(self.width)
                y = self.random.randrange(self.height)
                if (x, y) not in used:
                    break
            used.add((x, y))
            self.ants.append(Ant(
                x=x,
                y=y,
                direction=self.random.randrange(4),
                color_index=i % len(self.colors),
            ))

    def frame(self) -> Image.Image:
        for _ in range(self.steps_per_frame):
            self._step()
        self._render_ants()
        return Image.frombytes('RGB', (self.width, self.height), bytes(self.rgb))

    def _step(self):
        next_ants = []
        width = self.width
        height = self.height
        state = self.state
        rgb = self.rgb
        colors = self.colors

        for ant in self.ants:
            idx = ant.y * width + ant.x
            cell = state[idx]
            direction = (ant.direction + (1 if cell == 0 else -1)) % 4
            state[idx] = 1 - cell

            j = idx * 3
            if cell == 0:
                color = colors[ant.color_index]
                rgb[j] = color[0]
                rgb[j + 1] = color[1]
                rgb[j + 2] = color[2]
            else:
                rgb[j] = 0
                rgb[j + 1] = 0
                rgb[j + 2] = 0

            if direction == 0:
                x = ant.x
                y = (ant.y - 1) % height
            elif direction == 1:
                x = (ant.x + 1) % width
                y = ant.y
            elif direction == 2:
                x = ant.x
                y = (ant.y + 1) % height
            else:
                x = (ant.x - 1) % width
                y = ant.y
            next_ants.append(Ant(x, y, direction, ant.color_index))

        self.ants = next_ants

    def _render_ants(self):
        rgb = self.rgb
        colors = self.colors
        for ant in self.ants:
            idx = (ant.y * self.width + ant.x) * 3
            color = colors[ant.color_index]
            rgb[idx] = min(255, color[0] + 60)
            rgb[idx + 1] = min(255, color[1] + 60)
            rgb[idx + 2] = min(255, color[2] + 60)


class ChaosGame:
    def __init__(
        self,
        width: int,
        height: int,
        palette: str = 'cyan_amber',
        points_per_frame: int = 320,
        fade: int = 12,
        rotation_speed: int = 2,
        seed: str = '',
    ):
        self.width = int(width)
        self.height = int(height)
        self.size = self.width * self.height
        self.rgb = bytearray(self.size * 3)
        self.random = random.Random(seed or None)
        self.colors = self._palette(palette)
        self.points_per_frame = max(8, min(2048, int(points_per_frame)))
        self.fade = max(0, min(64, int(fade)))
        self.rotation_speed = max(-16, min(16, int(rotation_speed)))
        self.frame_count = 0
        self.x = self.random.randrange(self.width)
        self.y = self.random.randrange(self.height)

    def _palette(self, name: str) -> Tuple[RGB, ...]:
        return CHAOS_GAME_PALETTES.get(name, CHAOS_GAME_PALETTES['cyan_amber'])

    def frame(self) -> Image.Image:
        if self.fade:
            self._fade()
        vertices = self._vertices()
        colors = self.colors
        for _ in range(self.points_per_frame):
            vertex_index = self.random.randrange(3)
            vx, vy = vertices[vertex_index]
            self.x = (self.x + vx) >> 1
            self.y = (self.y + vy) >> 1
            self._plot(self.x, self.y, colors[vertex_index])
        self.frame_count += 1
        return Image.frombytes('RGB', (self.width, self.height), bytes(self.rgb))

    def _vertices(self) -> Tuple[Tuple[int, int], Tuple[int, int], Tuple[int, int]]:
        radius = min(self.width, self.height) * 0.44
        cx = (self.width - 1) / 2.0
        cy = (self.height - 1) / 2.0
        angle = self.frame_count * self.rotation_speed * math.pi / 180.0
        return tuple(
            (
                max(0, min(self.width - 1, int(round(cx + math.cos(angle + offset) * radius)))),
                max(0, min(self.height - 1, int(round(cy + math.sin(angle + offset) * radius)))),
            )
            for offset in (-math.pi / 2.0, math.pi / 6.0, (math.pi * 5.0) / 6.0)
        )

    def _fade(self):
        rgb = self.rgb
        fade = self.fade
        for i, value in enumerate(rgb):
            rgb[i] = value - fade if value > fade else 0

    def _plot(self, x: int, y: int, color: RGB):
        idx = (y * self.width + x) * 3
        rgb = self.rgb
        rgb[idx] = max(rgb[idx], color[0])
        rgb[idx + 1] = max(rgb[idx + 1], color[1])
        rgb[idx + 2] = max(rgb[idx + 2], color[2])


class GrayScott:
    def __init__(
        self,
        width: int,
        height: int,
        palette: str = 'cyan_amber',
        feed: float = 0.055,
        kill: float = 0.062,
        grid_scale: int = 2,
        seed: str = '',
    ):
        self.width = int(width)
        self.height = int(height)
        self.grid_scale = max(1, min(4, int(grid_scale)))
        self.gw = max(8, self.width // self.grid_scale)
        self.gh = max(8, self.height // self.grid_scale)
        self.size = self.gw * self.gh
        self.a = array('d', [1.0]) * self.size
        self.b = array('d', [0.0]) * self.size
        self.next_a = array('d', [0.0]) * self.size
        self.next_b = array('d', [0.0]) * self.size
        self.neighbors = self._build_neighbors()
        self.feed = max(0.0, min(0.1, float(feed)))
        self.kill = max(0.0, min(0.12, float(kill)))
        self.da = 1.0
        self.db = 0.5
        self.lut = self._build_lut(palette)
        self.value_scale = 255 / 0.45
        self.random = random.Random(seed or None)
        self._seed_spots()

    def _build_neighbors(self):
        neighbors = []
        for y in range(self.gh):
            y_up = (y - 1) % self.gh
            y_down = (y + 1) % self.gh
            row = y * self.gw
            row_up = y_up * self.gw
            row_down = y_down * self.gw
            for x in range(self.gw):
                x_left = (x - 1) % self.gw
                x_right = (x + 1) % self.gw
                neighbors.append((
                    row_up + x_left,
                    row_up + x,
                    row_up + x_right,
                    row + x_left,
                    row + x_right,
                    row_down + x_left,
                    row_down + x,
                    row_down + x_right,
                ))
        return neighbors

    def _build_lut(self, name: str) -> List[RGB]:
        stops = GRAY_SCOTT_PALETTES.get(name, GRAY_SCOTT_PALETTES['cyan_amber'])
        steps = len(stops) - 1
        lut = []
        for i in range(256):
            pos = i / 255 * steps
            j = min(int(pos), steps - 1)
            t = pos - j
            c0, c1 = stops[j], stops[j + 1]
            lut.append((
                round(c0[0] + (c1[0] - c0[0]) * t),
                round(c0[1] + (c1[1] - c0[1]) * t),
                round(c0[2] + (c1[2] - c0[2]) * t),
            ))
        return lut

    def _seed_spots(self):
        rand = self.random
        for _ in range(4):
            cx = rand.randrange(self.gw)
            cy = rand.randrange(self.gh)
            for dy in range(-3, 4):
                for dx in range(-3, 4):
                    x = (cx + dx) % self.gw
                    y = (cy + dy) % self.gh
                    idx = y * self.gw + x
                    self.b[idx] = 1.0
                    self.a[idx] = 0.0

    def frame(self) -> Image.Image:
        self._step()
        img = self._render()
        if self.grid_scale != 1:
            img = img.resize((self.width, self.height), Image.BILINEAR)
        return img

    def _step(self):
        a, b = self.a, self.b
        na, nb = self.next_a, self.next_b
        neighbors = self.neighbors
        feed, kill, da, db = self.feed, self.kill, self.da, self.db
        for i in range(self.size):
            ai = a[i]
            bi = b[i]
            n0, n1, n2, n3, n4, n5, n6, n7 = neighbors[i]
            lap_a = (
                -ai
                + 0.2 * (a[n1] + a[n3] + a[n4] + a[n6])
                + 0.05 * (a[n0] + a[n2] + a[n5] + a[n7])
            )
            lap_b = (
                -bi
                + 0.2 * (b[n1] + b[n3] + b[n4] + b[n6])
                + 0.05 * (b[n0] + b[n2] + b[n5] + b[n7])
            )
            reaction = ai * bi * bi
            new_a = ai + da * lap_a - reaction + feed * (1.0 - ai)
            new_b = bi + db * lap_b + reaction - (kill + feed) * bi
            na[i] = 0.0 if new_a < 0.0 else (1.0 if new_a > 1.0 else new_a)
            nb[i] = 0.0 if new_b < 0.0 else (1.0 if new_b > 1.0 else new_b)
        self.a, self.next_a = self.next_a, self.a
        self.b, self.next_b = self.next_b, self.b

    def _render(self) -> Image.Image:
        rgb = bytearray(self.size * 3)
        lut = self.lut
        scale = self.value_scale
        j = 0
        for val in self.b:
            g = int(val * scale)
            g = 0 if g < 0 else (255 if g > 255 else g)
            color = lut[g]
            rgb[j] = color[0]
            rgb[j + 1] = color[1]
            rgb[j + 2] = color[2]
            j += 3
        return Image.frombytes('RGB', (self.gw, self.gh), bytes(rgb))


LISSAJOUS_PALETTES: Dict[str, Tuple[RGB, RGB]] = {
    'cyan_amber':    ((0, 220, 255), (255, 160, 0)),
    'green_magenta': ((40, 255, 100), (220, 0, 200)),
    'blue_red':      ((60, 130, 255), (255, 50, 40)),
    'white_violet':  ((200, 180, 255), (130, 0, 220)),
}


class Lissajous:
    """Lissajous figure with a fading pixel trail and slow phase drift."""

    # Steps per frame: enough to retrace the full figure each frame (2π / dt).
    _STEPS = 160
    _DT = 2 * math.pi / _STEPS

    def __init__(self, width: int, height: int, palette: str = 'cyan_amber',
                 freq_a: int = 3, freq_b: int = 2,
                 fade: int = 8, drift_speed: int = 2, seed: str = ''):
        self._w = width
        self._h = height
        self._fade = max(1, fade)
        # drift_speed controls how many milliradians the phase advances per frame
        self._drift_rate = drift_speed * 0.003
        colors = LISSAJOUS_PALETTES.get(palette, next(iter(LISSAJOUS_PALETTES.values())))
        r, g, b = colors[0]
        self._cr, self._cg, self._cb = r, g, b
        self._buf = bytearray(width * height * 3)
        rng = random.Random(seed if seed else None)
        self._t = rng.uniform(0, 2 * math.pi)
        self._drift = rng.uniform(0, 2 * math.pi)
        self._freq_a = freq_a
        self._freq_b = freq_b

    def frame(self) -> Image.Image:
        w, h = self._w, self._h
        buf = self._buf
        fade = self._fade

        # Fade all pixels toward black
        for i in range(len(buf)):
            v = buf[i] - fade
            buf[i] = v if v > 0 else 0

        # Advance the slow phase drift (oscillates, so the figure morphs and returns)
        self._drift += self._drift_rate
        phase = math.sin(self._drift) * math.pi

        cx = (w - 1) * 0.5
        cy = (h - 1) * 0.5
        rx = cx - 1.0
        ry = cy - 1.0
        fa, fb = self._freq_a, self._freq_b
        cr, cg, cb = self._cr, self._cg, self._cb
        t = self._t
        dt = self._DT

        for _ in range(self._STEPS):
            x = cx + rx * math.sin(fa * t + phase)
            y = cy + ry * math.sin(fb * t)
            xi = int(x + 0.5)
            yi = int(y + 0.5)
            if 0 <= xi < w and 0 <= yi < h:
                idx = (yi * w + xi) * 3
                buf[idx]     = cr if buf[idx]     < cr else buf[idx]
                buf[idx + 1] = cg if buf[idx + 1] < cg else buf[idx + 1]
                buf[idx + 2] = cb if buf[idx + 2] < cb else buf[idx + 2]
            t += dt

        self._t = t
        return Image.frombytes('RGB', (w, h), bytes(buf))
