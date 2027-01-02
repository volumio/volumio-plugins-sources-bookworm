"""Wireframe Earth for the globe screensaver. Pillow + stdlib only.

Coordinates: a point on the unit sphere is (x, y, z) with y through the north
pole, z through (0 N, 0 E) and x through (0 N, 90 E). With no rotation the
viewer looks down -z, so north is up and east is right.
"""
import math
import struct
import sys
from array import array
from datetime import datetime, timezone

from PIL import Image, ImageDraw

MAGIC = b'GLB1'
VERSION = 1
KIND_LINE = 0
KIND_POLYGON = 1

_HEADER = struct.Struct('<4sHHII')
_TILE = struct.Struct('<hhII')
_COUNT = struct.Struct('<H')
_COUNTRY = struct.Struct('<3sB4h')
COUNTRY_MAGIC = b'GLBC'
TILE_DEGREES = 10
_Q = 32767


# ── Binary layer files ───────────────────────────────────────────────────────

def _record(line) -> bytes:
    values = []
    for lat, lon in line:
        values.append(round(lat / 90.0 * _Q))
        values.append(round(lon / 180.0 * _Q))
    return _COUNT.pack(len(line)) + struct.pack('<%dh' % len(values), *values)


def _points(record: bytes):
    values = array('h')
    values.frombytes(record[_COUNT.size:])
    if sys.byteorder == 'big':
        values.byteswap()
    return [(values[i] * 90.0 / _Q, values[i + 1] * 180.0 / _Q) for i in range(0, len(values), 2)]


def tiles_for(line):
    """South-west corners of every tile the polyline's bounding box touches."""
    def span(values, low, high):
        first = max(low, int(math.floor(min(values) / TILE_DEGREES)) * TILE_DEGREES)
        last = min(high, int(math.floor(max(values) / TILE_DEGREES)) * TILE_DEGREES)
        return range(min(first, high), last + 1, TILE_DEGREES)

    return [(lat, lon)
            for lat in span([p[0] for p in line], -90, 90 - TILE_DEGREES)
            for lon in span([p[1] for p in line], -180, 180 - TILE_DEGREES)]


def encode_layer(polylines, kind=KIND_LINE, tiled=False) -> bytes:
    """Encode [[(lat, lon), ...], ...] as a GLB1 layer.

    A tiled layer repeats a polyline in every tile it touches.
    """
    if not tiled:
        records = [_record(line) for line in polylines]
        return _HEADER.pack(MAGIC, VERSION, kind, len(records), 0) + b''.join(records)
    tiles = {}
    for line in polylines:
        record = _record(line)
        for tile in tiles_for(line):
            tiles.setdefault(tile, []).append(record)
    index, records = [], []
    for (lat, lon), members in sorted(tiles.items()):
        index.append(_TILE.pack(lat, lon, len(records), len(members)))
        records.extend(members)
    header = _HEADER.pack(MAGIC, VERSION, kind, len(records), len(index))
    return header + b''.join(index) + b''.join(records)


def split_layer(data: bytes):
    """Return (kind, [record bytes], {(lat0, lon0): (first, count)}) without decoding points."""
    if len(data) < _HEADER.size:
        raise ValueError('truncated globe layer')
    magic, version, kind, n_polylines, n_tiles = _HEADER.unpack_from(data, 0)
    if magic != MAGIC or version != VERSION:
        raise ValueError('not a GLB1 version 1 layer')
    offset = _HEADER.size
    tiles = {}
    for _ in range(n_tiles):
        lat, lon, first, count = _TILE.unpack_from(data, offset)
        tiles[(lat, lon)] = (first, count)
        offset += _TILE.size
    records = []
    for _ in range(n_polylines):
        (n_points,) = _COUNT.unpack_from(data, offset)
        end = offset + _COUNT.size + n_points * 4
        if end > len(data):
            raise ValueError('truncated globe layer')
        records.append(data[offset:end])
        offset = end
    return kind, records, tiles


def decode_layer(data: bytes):
    """Inverse of encode_layer: returns (kind, [[(lat, lon), ...], ...])."""
    kind, records, _ = split_layer(data)
    return kind, [_points(record) for record in records]


def encode_countries(countries) -> bytes:
    """countries: [(iso_a3, name, (lat0, lon0, lat1, lon1)), ...]"""
    out = [COUNTRY_MAGIC, struct.pack('<HH', VERSION, len(countries))]
    for iso, name, (lat0, lon0, lat1, lon1) in countries:
        text = name.encode('utf-8')[:255]
        out.append(_COUNTRY.pack(iso.encode('ascii'), len(text), round(lat0 / 90.0 * _Q),
                                 round(lon0 / 180.0 * _Q), round(lat1 / 90.0 * _Q),
                                 round(lon1 / 180.0 * _Q)))
        out.append(text)
    return b''.join(out)


def decode_countries(data: bytes):
    """Returns {iso_a3: (name, (lat0, lon0, lat1, lon1))}."""
    if data[:4] != COUNTRY_MAGIC:
        raise ValueError('not a globe country file')
    version, count = struct.unpack_from('<HH', data, 4)
    if version != VERSION:
        raise ValueError('unsupported country file version')
    offset = 8
    countries = {}
    for _ in range(count):
        iso, length, lat0, lon0, lat1, lon1 = _COUNTRY.unpack_from(data, offset)
        offset += _COUNTRY.size
        name = data[offset:offset + length].decode('utf-8', 'replace')
        offset += length
        countries[iso.decode('ascii')] = (name, (lat0 * 90.0 / _Q, lon0 * 180.0 / _Q,
                                                 lat1 * 90.0 / _Q, lon1 * 180.0 / _Q))
    return countries


# ── Geometry ─────────────────────────────────────────────────────────────────

def unit_vector(lat: float, lon: float):
    lat, lon = math.radians(lat), math.radians(lon)
    c = math.cos(lat)
    return c * math.sin(lon), math.sin(lat), c * math.cos(lon)


def make_polyline(latlons):
    """Return (xyz, cx, cy, cz, sin_cap, cos_cap) for fast culling and projection.

    xyz is an array('f') of interleaved unit vectors. (cx, cy, cz) is the centre
    of a cap containing every point and sin_cap the sine of its angular radius.
    A cap of 90 degrees or more can never be culled or accepted whole, which the
    out-of-range pair (2, -1) expresses without a special case in the renderer.
    """
    vectors = [unit_vector(lat, lon) for lat, lon in latlons]
    sx, sy, sz = (sum(axis) for axis in zip(*vectors))
    length = math.sqrt(sx * sx + sy * sy + sz * sz)
    if length < 1e-9:
        centre, sin_cap, cos_cap = vectors[0], 2.0, -1.0
    else:
        centre = (sx / length, sy / length, sz / length)
        cos_cap = min(centre[0] * x + centre[1] * y + centre[2] * z for x, y, z in vectors)
        if cos_cap <= 0.0:
            sin_cap, cos_cap = 2.0, -1.0
        else:
            # The margin covers float32 rounding of the stored points.
            sin_cap = math.sqrt(max(0.0, 1.0 - cos_cap * cos_cap)) + 1e-5
    xyz = array('f', [value for vector in vectors for value in vector])
    return (xyz,) + centre + (sin_cap, cos_cap)


def graticule(degrees: float, step: float = 6.0, chunk: int = 8):
    """Meridians and parallels every `degrees`, as culling-friendly polylines."""
    if degrees <= 0:
        return []
    degrees = max(5.0, float(degrees))
    lines = []

    def add(points):
        for start in range(0, len(points) - 1, chunk):
            lines.append(make_polyline(points[start:start + chunk + 1]))

    def span(first, last):
        count = max(1, int(math.ceil((last - first) / step)))
        return [first + (last - first) * i / count for i in range(count + 1)]

    lon = -180.0
    while lon < 180.0 - 1e-6:
        add([(lat, lon) for lat in span(-90.0, 90.0)])
        lon += degrees
    # Parallels are symmetric about the equator.
    k = int((90.0 - 1e-6) // degrees)
    for i in range(-k, k + 1):
        add([(i * degrees, lon) for lon in span(-180.0, 180.0)])
    return lines


class TiledLayer:
    """A 10 degree tiled layer whose polylines are decoded only when first seen."""

    CACHE_LIMIT = 8000

    def __init__(self, kind, records, tiles):
        self.kind = kind
        self._records = records
        self._tiles = tiles
        self._decoded = {}
        self._last = (None, [])
        self._bounds = []
        half = TILE_DEGREES / 2.0
        for key in tiles:
            lat, lon = key
            centre = unit_vector(lat + half, lon + half)
            cos_r = min(sum(a * b for a, b in zip(centre, unit_vector(y, x)))
                        for y in (lat, lat + TILE_DEGREES) for x in (lon, lon + TILE_DEGREES))
            self._bounds.append((key, centre, math.acos(min(1.0, cos_r))))

    def tiles_near(self, centre, half_angle):
        """Keys of tiles that may reach within half_angle of the unit vector centre."""
        x, y, z = centre
        return tuple(key for key, (tx, ty, tz), radius in self._bounds
                     if x * tx + y * ty + z * tz >= math.cos(min(math.pi, half_angle + radius)))

    def load_tile(self, key, batch: int = 8):
        """Decode a tile, yielding every `batch` polylines so a caller can pause."""
        first, count = self._tiles[key]
        done = 0
        for record in self._records[first:first + count]:
            if record not in self._decoded:
                self._decoded[record] = make_polyline(_points(record))
                done += 1
                if done % batch == 0:
                    yield
        yield

    def polylines(self, keys):
        """Unique polylines of the given tiles. The last answer is cached."""
        if keys != self._last[0]:
            if len(self._decoded) > self.CACHE_LIMIT:
                self._decoded.clear()
            wanted = {}
            for key in keys:
                first, count = self._tiles[key]
                wanted.update(dict.fromkeys(self._records[first:first + count]))
            for key in keys:
                for _ in self.load_tile(key):
                    pass
            self._last = (keys, [self._decoded[record] for record in wanted])
        return self._last[1]


class GlobeData:
    """Untiled layers are loaded once as unit vectors; tiled ones on demand."""

    def __init__(self, layers, tiled=None, countries=None):
        self.layers = layers
        self.tiled = tiled or {}
        self.countries = countries or {}

    @classmethod
    def load(cls, paths, countries=None):
        """paths: {name: file path}. Raises OSError or ValueError."""
        layers, tiled = {}, {}
        for name, path in paths.items():
            with open(path, 'rb') as stream:
                kind, records, tiles = split_layer(stream.read())
            if tiles:
                tiled[name] = TiledLayer(kind, records, tiles)
            else:
                layers[name] = [make_polyline(line) for line in map(_points, records) if len(line) > 1]
        entries = {}
        if countries:
            with open(countries, 'rb') as stream:
                entries = decode_countries(stream.read())
        return cls(layers, tiled, entries)


# ── Camera ───────────────────────────────────────────────────────────────────

def quat_axis(x: float, y: float, z: float, angle: float):
    """Quaternion (w, x, y, z) for a rotation about a unit axis."""
    s = math.sin(angle / 2.0)
    return math.cos(angle / 2.0), x * s, y * s, z * s


def quat_mul(a, b):
    """Rotation b followed by rotation a."""
    aw, ax, ay, az = a
    bw, bx, by, bz = b
    return (aw * bw - ax * bx - ay * by - az * bz,
            aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw)


def quat_matrix(q):
    """Row-major 3x3 rotation matrix as a 9-tuple."""
    w, x, y, z = q
    n = math.sqrt(w * w + x * x + y * y + z * z)
    w, x, y, z = w / n, x / n, y / n, z / n
    return (1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
            2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
            2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y))


class Camera:
    """Orientation quaternion plus globe radius in panel pixels."""

    def __init__(self, tilt_degrees: float = 23.4, lon_degrees: float = 0.0, radius: float = 30.0):
        # Positive tilt tips the north pole toward the viewer. The spin applies
        # first (right-hand side), so it is always about the polar axis.
        self.orientation = quat_mul(
            quat_axis(1, 0, 0, math.radians(tilt_degrees)),
            quat_axis(0, 1, 0, -math.radians(lon_degrees)),
        )
        self.radius = float(radius)

    def look(self, lat: float, lon: float):
        """Centre the view on a place, north up."""
        self.orientation = quat_mul(
            quat_axis(1, 0, 0, math.radians(lat)),
            quat_axis(0, 1, 0, -math.radians(lon)),
        )

    def spin(self, degrees: float):
        """Rotate eastward about the polar axis: the surface moves left to right."""
        q = quat_mul(self.orientation, quat_axis(0, 1, 0, math.radians(degrees)))
        n = math.sqrt(sum(v * v for v in q))
        self.orientation = tuple(v / n for v in q)

    def matrix(self):
        return quat_matrix(self.orientation)


def sun_vector(when: datetime):
    """Earth-fixed unit vector toward the sun; within a few degrees is plenty here."""
    when = when.astimezone(timezone.utc)
    day = when.timetuple().tm_yday
    hours = when.hour + when.minute / 60.0 + when.second / 3600.0
    declination = -23.44 * math.cos(2.0 * math.pi * (day + 10) / 365.25)
    b = 2.0 * math.pi * (day - 81) / 365.0
    equation_of_time = 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)  # minutes
    longitude = -15.0 * (hours - 12.0 + equation_of_time / 60.0)
    return unit_vector(declination, longitude)


# ── Director ─────────────────────────────────────────────────────────────────

# (name, lat, lon, ISO-A3). Includes antimeridian and high-latitude cases.
DEMO_TARGETS = (
    ('San Francisco', 37.77, -122.42, 'USA'),
    ('New York', 40.71, -74.01, 'USA'),
    ('Anchorage', 61.22, -149.90, 'USA'),
    ('Mexico City', 19.43, -99.13, 'MEX'),
    ('Rio de Janeiro', -22.91, -43.17, 'BRA'),
    ('Buenos Aires', -34.60, -58.38, 'ARG'),
    ('Reykjavik', 64.15, -21.94, 'ISL'),
    ('London', 51.51, -0.13, 'GBR'),
    ('Brussels', 50.85, 4.35, 'BEL'),
    ('Copenhagen', 55.68, 12.57, 'DNK'),
    ('Tromso', 69.65, 18.96, 'NOR'),
    ('Berlin', 52.52, 13.40, 'DEU'),
    ('Cairo', 30.04, 31.24, 'EGY'),
    ('Cape Town', -33.92, 18.42, 'ZAF'),
    ('Mumbai', 19.08, 72.88, 'IND'),
    ('Singapore', 1.35, 103.82, 'SGP'),
    ('Tokyo', 35.68, 139.69, 'JPN'),
    ('Petropavlovsk', 53.04, 158.65, 'RUS'),
    ('Sydney', -33.87, 151.21, 'AUS'),
    ('Suva', -18.14, 178.44, 'FJI'),
    ('Auckland', -36.85, 174.76, 'NZL'),
)

SPIN, FLY, ZOOM_IN, HOLD, ZOOM_OUT = 'spin', 'fly', 'zoom_in', 'hold', 'zoom_out'


def smooth(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def country_radius(bbox, size: float = 64.0, low: float = 250.0, high: float = 600.0) -> float:
    """Radius at which the country fills about 80% of the frame, within limits."""
    lat0, lon0, lat1, lon1 = bbox
    width = math.radians(lon1 - lon0) * math.cos(math.radians((lat0 + lat1) / 2.0))
    extent = max(math.radians(lat1 - lat0), width, 1e-6)
    return max(low, min(high, 0.8 * size / extent))


class Director:
    """SPIN -> FLY -> ZOOM_IN -> HOLD -> ZOOM_OUT -> SPIN.

    The view is always north up and described by its centre (lat, lon) and the
    globe radius in pixels, so every transition is continuous by construction.
    """

    RECENT = 10
    TILT_RETURN = 4.0
    _SAVED = ('state', 't', 'lat', 'lon', 'radius', 'target', 'recent',
              '_arrival', '_from', '_duration', '_country', '_hold')

    def __init__(self, lon, tilt=23.4, spin_seconds=60.0, home_radius=30.0, zoom=True,
                 spin_hold=30.0, hold_seconds=8.0, zoom_in_seconds=4.0, zoom_out_seconds=3.0,
                 city_radius=3000.0, targets=DEMO_TARGETS, countries=None, rng=None,
                 picker=None, recent_limit=RECENT, hold_for=None):
        """picker(recent ids) overrides `targets`; hold_for(target) overrides hold_seconds."""
        self.picker, self.recent_limit, self.hold_for = picker, recent_limit, hold_for
        self.tilt, self.spin_seconds, self.home_radius = tilt, spin_seconds, home_radius
        self.zoom = zoom and bool(picker or targets)
        self.spin_hold, self.hold_seconds = spin_hold, hold_seconds
        self.zoom_in_seconds, self.zoom_out_seconds = zoom_in_seconds, zoom_out_seconds
        self.city_radius = city_radius
        self.targets = tuple(targets)
        self.countries = countries or {}
        self.random = rng
        self.state, self.t = SPIN, 0.0
        self.lat, self.lon, self.radius = tilt, lon, home_radius
        self.target = None
        self.recent = []
        self._arrival = None  # latitude left behind by the last zoom
        self._from = (self.lat, self.lon)
        self._duration = 0.0
        self._country = 400.0
        self._hold = hold_seconds

    def snapshot(self):
        return {name: getattr(self, name) for name in self._SAVED}

    def restore(self, saved):
        for name in self._SAVED:
            setattr(self, name, saved[name])
        self.recent = list(self.recent)

    def pick(self):
        """(id, lat, lon, ISO-A3) of the next place to visit."""
        if self.picker:
            target = self.picker(self.recent)
        else:
            keep = min(self.recent_limit, len(self.targets) - 1)
            recent = self.recent[-keep:] if keep else []
            choices = [t for t in self.targets if t[0] not in recent]
            target = self.random.choice(choices) if self.random else choices[0]
        self.recent = (self.recent + [target[0]])[-self.recent_limit:] if self.recent_limit else []
        return target

    def _enter(self, state):
        self.state, self.t = state, 0.0

    def _begin_flight(self):
        self.target = self.pick()
        _, lat, lon, iso = self.target
        self._from = (self.lat, self.lon)
        a, b = unit_vector(self.lat, self.lon), unit_vector(lat, lon)
        angle = math.acos(max(-1.0, min(1.0, sum(x * y for x, y in zip(a, b)))))
        self._duration = 2.0 + 2.0 * angle / math.pi
        self._country = (country_radius(self.countries[iso][1])
                         if iso in self.countries else 400.0)
        self._enter(FLY)

    def _log_zoom(self, start, end, fraction):
        return math.exp(math.log(start) + (math.log(end) - math.log(start)) * smooth(fraction))

    def update(self, dt: float):
        self.t += dt
        t = self.t
        if self.state == SPIN:
            # After a zoom the spin eases in and the axis eases back to its tilt.
            speed = 1.0 if self._arrival is None else smooth(t / 1.5)
            self.lon = (self.lon - 360.0 * dt * speed / self.spin_seconds + 180.0) % 360.0 - 180.0
            if self._arrival is not None:
                self.lat = self._arrival + (self.tilt - self._arrival) * smooth(t / self.TILT_RETURN)
            self.radius = self.home_radius
            if self.zoom and t >= self.spin_hold:
                self._begin_flight()
        elif self.state == FLY:
            fraction = smooth(t / self._duration)
            lat0, lon0 = self._from
            _, lat, lon, _ = self.target
            self.lat = lat0 + (lat - lat0) * fraction
            self.lon = (lon0 + ((lon - lon0 + 180.0) % 360.0 - 180.0) * fraction + 180.0) % 360.0 - 180.0
            if t >= self._duration:
                self._enter(ZOOM_IN)
        elif self.state == ZOOM_IN:
            half = self.zoom_in_seconds / 2.0
            if t < half:
                self.radius = self._log_zoom(self.home_radius, self._country, t / half)
            else:
                self.radius = self._log_zoom(self._country, self.city_radius, (t - half) / half)
            if t >= self.zoom_in_seconds:
                self._hold = self.hold_for(self.target) if self.hold_for else self.hold_seconds
                self._enter(HOLD)
        elif self.state == HOLD:
            self.radius = self.city_radius
            if t >= self._hold:
                self._enter(ZOOM_OUT)
        elif self.state == ZOOM_OUT:
            self.radius = self._log_zoom(self.city_radius, self.home_radius, t / self.zoom_out_seconds)
            if t >= self.zoom_out_seconds:
                self._arrival = self.lat
                self._enter(SPIN)


# ── Level of detail ──────────────────────────────────────────────────────────

# Radius at which each finer level starts (zooming in) and stops (zooming out).
LEVEL_UP = (160.0, 1400.0)
LEVEL_DOWN = (140.0, 1200.0)


def next_level(level: int, radius: float) -> int:
    while level < len(LEVEL_UP) and radius >= LEVEL_UP[level]:
        level += 1
    while level > 0 and radius < LEVEL_DOWN[level - 1]:
        level -= 1
    return level


def level_radius(level: int, radius: float) -> float:
    """Radius used to choose a level's tiles, never below the level's own range.

    A fast zoom out can pass it before the level changes; without this limit a
    continent of fine detail would be loaded at once.
    """
    return max(radius, LEVEL_DOWN[level - 1])


def view_half_angle(width: int, height: int, radius: float) -> float:
    """Angle from the view centre to the frame corners (90 degrees if the limb shows)."""
    return math.asin(min(1.0, (math.hypot(width, height) / 2.0 + 1.0) / radius))


# ── Projection ───────────────────────────────────────────────────────────────

def clip_runs(points, matrix, radius, cx, cy, back=False):
    """Project a polyline, splitting it where it crosses the limb.

    points is an iterable of (x, y, z) unit vectors. Returns a list of runs of
    screen points on the front hemisphere (or the back one with back=True).
    A run that reaches the limb ends exactly on it.
    """
    m0, m1, m2, m3, m4, m5, m6, m7, m8 = matrix
    if back:
        m6, m7, m8 = -m6, -m7, -m8
    runs = []
    run = []
    px = py = pz = 0.0
    previous = None  # None before the first point, else whether it was visible
    for x, y, z in points:
        rx = m0 * x + m1 * y + m2 * z
        ry = m3 * x + m4 * y + m5 * z
        rz = m6 * x + m7 * y + m8 * z
        visible = rz > 0.0
        if previous is not None and visible != previous:
            # Solve for z = 0 along the chord, then push back out to the limb.
            t = pz / (pz - rz)
            qx = px + t * (rx - px)
            qy = py + t * (ry - py)
            length = math.sqrt(qx * qx + qy * qy)
            if length > 1e-9:
                run.append((cx + radius * qx / length, cy - radius * qy / length))
            if not visible:
                runs.append(run)
                run = []
        if visible:
            run.append((cx + radius * rx, cy - radius * ry))
        px, py, pz = rx, ry, rz
        previous = visible
    runs.append(run)
    return [r for r in runs if len(r) > 1]


def _triples(xyz):
    it = iter(xyz)
    return zip(it, it, it)


def split_day_night(xyz, sun):
    """Split a polyline into (points, is_day) pieces that share their endpoints.

    A segment takes the lighting of its second point.
    """
    sx, sy, sz = sun
    pieces = []
    piece = []
    day = None
    for point in _triples(xyz):
        lit = point[0] * sx + point[1] * sy + point[2] * sz >= 0.0
        if day is not None and lit != day:
            pieces.append((piece, day))
            piece = [piece[-1]]
        piece.append(point)
        day = lit
    if piece:
        pieces.append((piece, day))
    return pieces


# ── Rendering ────────────────────────────────────────────────────────────────

class Renderer:
    """Draws line layers into one supersampled grayscale image, then tints it.

    Every wireframe element uses the same hue and differs only in brightness, so
    one layer (dimmest drawn first) costs a single downsample per frame.

    A layer is (polylines, brightness) or (rings, brightness, True) to fill.
    """

    NIGHT = 0.35

    def __init__(self, width: int, height: int, supersample: int = 4,
                 line_color=(138, 155, 176), background=(0, 0, 0)):
        self.width, self.height = int(width), int(height)
        self.ss = max(1, min(4, int(supersample)))
        self.set_colors(line_color, background)

    def set_colors(self, line_color, background):
        self._luts = [
            [round(bg + (fg - bg) * v / 255.0) for v in range(256)]
            for fg, bg in zip(line_color, background)
        ]

    def render(self, matrix, radius, layers, limb=0.25, back=0.0, sun=None) -> Image.Image:
        return self.tint(self.canvas(matrix, radius, layers, limb, back, sun))

    def tint(self, canvas) -> Image.Image:
        """Downsample a supersampled grayscale canvas and colour it."""
        if self.ss > 1:
            canvas = canvas.resize((self.width, self.height), Image.BOX)
        return Image.merge('RGB', [canvas.point(lut) for lut in self._luts])

    def crossfade(self, old, old_radius, new, radius, mix):
        """Blend a canvas drawn at old_radius into one drawn at radius.

        Zooming about a fixed centre is a plain scale, so the outgoing level of
        detail is never redrawn: its last canvas is stretched to match.
        """
        k = old_radius / radius
        cx, cy = new.width / 2.0, new.height / 2.0
        scaled = old.transform(new.size, Image.AFFINE, (k, 0, cx - k * cx, 0, k, cy - k * cy),
                               resample=Image.BILINEAR)
        return Image.blend(scaled, new, max(0.0, min(1.0, mix)))

    def canvas(self, matrix, radius, layers, limb=0.25, back=0.0, sun=None):
        ss = self.ss
        canvas = Image.new('L', (self.width * ss, self.height * ss), 0)
        draw = ImageDraw.Draw(canvas)
        cx = self.width * ss / 2.0
        cy = self.height * ss / 2.0
        r = radius * ss
        angle = view_half_angle(self.width, self.height, radius)
        view = (math.cos(angle), math.sin(angle))
        # The limb and far side matter only while the whole disc is near the frame.
        whole = radius < math.hypot(self.width, self.height) / 2.0

        if back > 0.0 and whole:
            for layer in layers:
                if len(layer) == 2:
                    self._draw(draw, layer[0], matrix, r, cx, cy, round(255 * back), True, None, view)
        if limb > 0.0 and whole:
            draw.ellipse((cx - r - ss / 2.0, cy - r - ss / 2.0, cx + r + ss / 2.0, cy + r + ss / 2.0),
                         outline=round(255 * limb), width=ss)
        for layer in layers:
            polylines, brightness = layer[0], layer[1]
            value = round(255 * min(1.0, brightness))
            if value <= 0:
                continue
            if len(layer) > 2 and layer[2]:
                self._fill(draw, polylines, matrix, r, cx, cy, value, sun, view)
            else:
                self._draw(draw, polylines, matrix, r, cx, cy, value, False, sun, view)
        return canvas

    def _fill(self, draw, rings, matrix, r, cx, cy, value, sun, view):
        m0, m1, m2, m3, m4, m5, m6, m7, m8 = matrix
        cos_view, sin_view = view
        night = round(value * self.NIGHT)
        smallest = 0.4 * self.ss / r  # a ring under a pixel across adds nothing
        for xyz, ax, ay, az, sin_cap, cos_cap in rings:
            if sin_cap < smallest:
                continue
            depth = m6 * ax + m7 * ay + m8 * az
            # Rings crossing the limb are skipped; fills are only used zoomed in.
            if depth <= sin_cap or depth < cos_view * cos_cap - sin_view * sin_cap:
                continue
            fill = value
            if sun is not None and ax * sun[0] + ay * sun[1] + az * sun[2] < 0.0:
                fill = night
            draw.polygon([(cx + r * (m0 * x + m1 * y + m2 * z), cy - r * (m3 * x + m4 * y + m5 * z))
                          for x, y, z in _triples(xyz)], fill=fill)

    def _draw(self, draw, polylines, matrix, r, cx, cy, value, back, sun, view):
        m0, m1, m2, m3, m4, m5, m6, m7, m8 = matrix
        cos_view, sin_view = view
        sign = -1.0 if back else 1.0
        width = self.ss
        night = round(value * self.NIGHT)
        line = draw.line
        for xyz, ax, ay, az, sin_cap, cos_cap in polylines:
            depth = sign * (m6 * ax + m7 * ay + m8 * az)
            # Outside the cap of angle (view + polyline): behind or off screen.
            if depth < cos_view * cos_cap - sin_view * sin_cap:
                continue
            if sun is None:
                pieces = ((None, value),)
            else:
                pieces = [(points, value if lit else night)
                          for points, lit in split_day_night(xyz, sun)]
            for points, fill in pieces:
                if depth > sin_cap:
                    # Whole cap faces the viewer: no depth test or clipping.
                    run = [(cx + r * (m0 * x + m1 * y + m2 * z), cy - r * (m3 * x + m4 * y + m5 * z))
                           for x, y, z in (_triples(xyz) if points is None else points)]
                    if len(run) > 1:
                        line(run, fill=fill, width=width)
                else:
                    for run in clip_runs(_triples(xyz) if points is None else points,
                                         matrix, r, cx, cy, back):
                        line(run, fill=fill, width=width)

    def marker(self, image, matrix, radius, place, color, phase, strength=1.0):
        """A dot with an expanding ring at (lat, lon); phase runs 0..1 per pulse."""
        vector = unit_vector(*place)
        x, y, z = [matrix[i] * vector[0] + matrix[i + 1] * vector[1] + matrix[i + 2] * vector[2]
                   for i in (0, 3, 6)]
        if z <= 0.0 or strength <= 0.0:
            return image
        ss = self.ss
        cx = (self.width / 2.0 + radius * x) * ss
        cy = (self.height / 2.0 - radius * y) * ss
        mask = Image.new('L', (self.width * ss, self.height * ss), 0)
        draw = ImageDraw.Draw(mask)
        ring = (2.0 + 6.0 * phase) * ss
        draw.ellipse((cx - ring, cy - ring, cx + ring, cy + ring),
                     outline=round(255 * strength * (1.0 - phase)), width=ss)
        dot = 1.4 * ss
        draw.ellipse((cx - dot, cy - dot, cx + dot, cy + dot), fill=round(255 * strength))
        if ss > 1:
            mask = mask.resize((self.width, self.height), Image.BOX)
        marked = image.copy()
        marked.paste(color, (0, 0), mask)
        return marked
