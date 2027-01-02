"""Places the globe screensaver visits: the built-in cities or a photo book.

A photo book is a folder holding places.json and photos/. It belongs to the
user, lives outside the plugin, and is never part of the repository.
"""
import hashlib
import json
import logging
import math
import os
import re
from datetime import date
from typing import NamedTuple, Tuple

from PIL import Image, ImageChops, ImageOps

from globe import unit_vector
from pixelfont import _load_bdf_font
from scroller import fit_to_font, plain_text

log = logging.getLogger('vinyltron')

FONT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets', 'fonts', 'spleen-5x8.bdf')
BAND_HEIGHT = 8
PICK_MODES = ('even', 'on_this_day', 'recent')
DEFAULT_ALBUM = 'My Photos'  # for places that name none
RECENT_PLACES = 30  # size of the pool for pick_mode = recent
VISIT_MEMORY = 20   # visits remembered, so that the next one is a different place
CLUSTER_RADIUS = 160.0  # below this globe radius, nearby places share a dot


class Place(NamedTuple):
    id: str
    name: str
    city: str
    state: str
    country: str
    lat: float
    lng: float
    visits: int = 1
    first: str = ''  # "YYYY-MM-DD" or "YYYY-MM"
    last: str = ''
    days: Tuple[str, ...] = ()  # "MM-DD" of every visit
    photos: Tuple[str, ...] = ()
    album: str = DEFAULT_ALBUM


def _text(raw, key):
    value = raw.get(key)
    return value.strip() if isinstance(value, str) else ''


def album_name(value):
    """An album's name as the Photo Manager spells it: one rule for editor and globe."""
    return ' '.join(str(value or '').split())[:60] or DEFAULT_ALBUM


def _place(raw, photo_dir) -> Place:
    lat, lng = float(raw['lat']), float(raw['lng'])
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
        raise ValueError('coordinates out of range')
    dates = sorted({d for d in [_text(raw, 'date')] + [str(d) for d in raw.get('dates') or ()] if d})
    # Bare file names only: a photo book must not reach outside its photos folder.
    photos = tuple(p for p in raw.get('photos') or ()
                   if isinstance(p, str) and p == os.path.basename(p) and not p.startswith('.')
                   and os.path.isfile(os.path.join(photo_dir, p))
                   and not os.path.islink(os.path.join(photo_dir, p)))
    name = _text(raw, 'name')
    album = album_name(raw.get('album'))
    identity = '%s|%.5f|%.5f|%s' % (name, lat, lng, album)
    return Place(
        id=hashlib.sha1(identity.encode('utf-8')).hexdigest()[:16], name=name,
        city=_text(raw, 'city'), state=_text(raw, 'state'), country=_text(raw, 'country'),
        lat=lat, lng=lng, visits=max(1, int(raw.get('visits') or len(dates) or 1)),
        first=dates[0] if dates else '', last=dates[-1] if dates else '',
        days=tuple(dict.fromkeys(d[5:10] for d in dates if len(d) >= 10)), photos=photos,
        album=album,
    )


def load_places(data_dir):
    """Places from data_dir/places.json. Raises OSError or ValueError.

    If the file's "show" names an album, only that album's places are returned.
    Only lat and lng are required. Entries that cannot be used, and photos that
    are not there, are left out with a warning.
    """
    with open(os.path.join(data_dir, 'places.json'), 'r', encoding='utf-8-sig') as stream:
        data = json.load(stream)
    entries = data.get('places') if isinstance(data, dict) else None
    if not isinstance(entries, list):
        raise ValueError('expected {"places": [...]}')
    photo_dir = os.path.join(data_dir, 'photos')
    places, skipped, missing, used = [], 0, 0, set()
    for raw in entries:
        try:
            place = _place(raw, photo_dir)
        except (AttributeError, KeyError, OverflowError, TypeError, ValueError):
            skipped += 1
            continue
        missing += len(raw.get('photos') or ()) - len(place.photos)
        # Two entries alike in name, spot and album still need ids of their own.
        while place.id in used:
            place = place._replace(id=hashlib.sha1((place.id + '+').encode('utf-8')).hexdigest()[:16])
        used.add(place.id)
        places.append(place)
    if skipped:
        log.warning("Globe skipped %d places without a usable lat and lng", skipped)
    if missing:
        log.warning("Globe could not find %d photos listed in places.json", missing)
    if not places:
        raise ValueError('no usable places')
    # An album that has since been emptied shows everything rather than nothing.
    show = ' '.join(str(data.get('show') or '').split())[:60]
    return [p for p in places if show and p.album == show] or places


def load_cities(path):
    """The built-in city tour, written by tools/build-globe-data.py."""
    with open(path, 'r', encoding='utf-8') as stream:
        rows = json.load(stream)
    return [Place(id='%s|%s' % (city, region), name='', city=city,
                  state=region if iso == 'USA' else '',
                  country='United States' if iso == 'USA' else region, lat=lat, lng=lng)
            for city, region, lat, lng, iso in rows]


def load_photo(path, width, height):
    """Any photo, upright, centre-cropped and shrunk to the panel."""
    with Image.open(path) as source:
        # Lets a large JPEG decode at a fraction of its size.
        source.draft('RGB', (width * 2, height * 2))
        image = ImageOps.exif_transpose(source).convert('RGB')
    if image.size != (width, height):
        image = ImageOps.fit(image, (width, height), Image.LANCZOS)
    return image


# Country names that differ from Natural Earth's.
_COUNTRY_ALIASES = {
    'united states': 'USA', 'england': 'GBR', 'scotland': 'GBR', 'wales': 'GBR',
    'northern ireland': 'GBR', 'czech republic': 'CZE', 'czechia': 'CZE',
    'china / people\'s republic of china': 'CHN', 'china': 'CHN', 'south korea': 'KOR',
    'north macedonia': 'MKD', 'bosnia and herzegovina': 'BIH', 'dominican republic': 'DOM',
    # as browsers spell them, which the Photo Manager's place search uses
    'antigua & barbuda': 'ATG', 'åland islands': 'ALD', 'bosnia & herzegovina': 'BIH',
    'st. barthélemy': 'BLM', 'congo - kinshasa': 'COD', 'central african republic': 'CAF',
    'congo - brazzaville': 'COG', 'côte d’ivoire': 'CIV', 'cook islands': 'COK',
    'cape verde': 'CPV', 'western sahara': 'SAH', 'falkland islands': 'FLK', 'faroe islands': 'FRO',
    'equatorial guinea': 'GNQ', 'south georgia & south sandwich islands': 'SGS',
    'heard & mcdonald islands': 'HMD',
    'british indian ocean territory': 'IOT', 'st. kitts & nevis': 'KNA', 'cayman islands': 'CYM',
    'st. lucia': 'LCA', 'st. martin': 'MAF', 'marshall islands': 'MHL',
    'northern mariana islands': 'MNP', 'french polynesia': 'PYF',
    'st. pierre & miquelon': 'SPM', 'pitcairn islands': 'PCN', 'palestinian territories': 'PSX',
    'solomon islands': 'SLB', 'south sudan': 'SDS', 'st. helena': 'SHN',
    'são tomé & príncipe': 'STP', 'turks & caicos islands': 'TCA',
    'french southern territories': 'ATF', 'trinidad & tobago': 'TTO',
    'vatican city': 'VAT', 'st. vincent & grenadines': 'VCT', 'british virgin islands': 'VGB',
    'u.s. virgin islands': 'VIR', 'wallis & futuna': 'WLF',
}


# A country may be written in its own language, which the panel font may not be
# able to show, or abbreviated.
_ENGLISH_NAMES = {
    '日本': 'Japan', 'deutschland': 'Germany', 'österreich': 'Austria', 'italia': 'Italy',
    'magyarország': 'Hungary', 'česká republika': 'Czechia', 'danmark': 'Denmark',
    'belgië': 'Belgium', 'belgique': 'Belgium', 'norge': 'Norway', 'sverige': 'Sweden',
    'lëtzebuerg': 'Luxembourg', 'méxico': 'Mexico', 'república dominicana': 'Dominican Republic',
    'schweiz': 'Switzerland', 'suisse': 'Switzerland', 'españa': 'Spain', 'france': 'France',
    'nederland': 'Netherlands', 'polska': 'Poland', 'suomi': 'Finland', 'ísland': 'Iceland',
    'éire': 'Ireland', 'brasil': 'Brazil', '대한민국': 'South Korea', '中国': 'China',
    'us': 'United States', 'usa': 'United States', 'united states of america': 'United States',
    'türkiye': 'Turkey', 'myanmar (burma)': 'Myanmar', 'hong kong sar china': 'Hong Kong',
    'macao sar china': 'Macao',
    'uk': 'United Kingdom', 'great britain': 'United Kingdom',
}

US_STATES = dict(zip(
    ('alabama,alaska,arizona,arkansas,california,colorado,connecticut,delaware,district of columbia,'
     'florida,georgia,hawaii,idaho,illinois,indiana,iowa,kansas,kentucky,louisiana,maine,maryland,'
     'massachusetts,michigan,minnesota,mississippi,missouri,montana,nebraska,nevada,new hampshire,'
     'new jersey,new mexico,new york,north carolina,north dakota,ohio,oklahoma,oregon,pennsylvania,'
     'rhode island,south carolina,south dakota,tennessee,texas,utah,vermont,virginia,washington,'
     'west virginia,wisconsin,wyoming').split(','),
    'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM '
    'NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split()))


# Written short on the panel.
_SHORT_NAMES = {'United States': 'US', 'United Kingdom': 'UK'}

# Spelled out here so the text never depends on the Pi's locale.
_MONTHS = ('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec')

_UK_NATIONS = ('england', 'scotland', 'wales', 'northern ireland')


def english_country(name):
    return _ENGLISH_NAMES.get(name.lower(), name)


def _country_key(name):
    """One key per country, however the file spelled it."""
    key = english_country(name.strip()).lower()
    return 'united kingdom' if key in _UK_NATIONS else key


def country_codes(countries):
    """{lower-case country name: ISO-A3} for the countries.bin table."""
    codes = {name.lower(): iso for iso, (name, _) in countries.items()}
    codes.update(_COUNTRY_ALIASES)
    return codes


class Picker:
    """Chooses the next place, never one of the recently visited.

    With prefer_photos, only places that have photos are visited (if any do).
    In even mode every place counts the same, however often it was visited. If
    a home_country is given it gets home_share of the visits and all other
    countries, taken together, get the rest.
    """

    def __init__(self, places, mode, rng, countries=None, today=date.today,
                 prefer_photos=True, home_country='', home_share=0.66):
        places = list(places)
        self.places = ([p for p in places if p.photos] if prefer_photos else []) or places
        self.home = _country_key(str(home_country))
        self.home_share = min(1.0, max(0.0, float(home_share)))
        self.mode = mode if mode in PICK_MODES else 'even'
        # Recent mode walks its whole pool before any place comes round again.
        self.memory = max(VISIT_MEMORY, RECENT_PLACES) if self.mode == 'recent' else VISIT_MEMORY
        self.random = rng
        self.codes = country_codes(countries or {})
        self.today = today
        self._latest = sorted(self.places, key=lambda p: p.last, reverse=True)[:RECENT_PLACES]

    def _pool(self):
        if self.mode == 'recent':
            return self._latest
        if self.mode == 'on_this_day':
            day = self.today().strftime('%m-%d')
            matches = [p for p in self.places if day in p.days]
            if matches:
                return matches
        return self.places

    def _home_or_abroad(self, choices):
        home, abroad = [], []
        for venue in choices:
            (home if _country_key(venue.country) == self.home else abroad).append(venue)
        if home and abroad:
            return home if self.random.random() < self.home_share else abroad
        return choices

    def __call__(self, recent):
        pool = self._pool()
        if self.mode == 'even' and self.home:
            # Home or abroad is drawn first, so avoiding repeats cannot change the share.
            pool = self._home_or_abroad(pool)
        # A small pool still avoids repeating until it has to.
        avoid = set(recent[-(len(pool) - 1):]) if len(pool) > 1 else set()
        choices = [v for v in pool if v.id not in avoid] or pool
        venue = choices[0] if self.mode == 'recent' else self.random.choice(choices)
        return venue.id, venue.lat, venue.lng, self.codes.get(english_country(venue.country).lower(), '')


class DotField:
    """Place dots, one pixel each, adding up where they crowd together."""

    def __init__(self, places):
        top = math.log1p(max(p.visits for p in places))
        self.points = []
        cells = {}
        for v in places:
            vector = unit_vector(v.lat, v.lng)
            weight = 0.35 + 0.65 * math.log1p(v.visits) / top
            kind = 0 if v.photos else 1
            self.points.append(vector + (weight, kind))
            cell = cells.setdefault((round(v.lat * 2), round(v.lng * 2), kind), [0.0, 0.0, 0.0, 0.0])
            for i in range(3):
                cell[i] += vector[i] * weight
            cell[3] += weight
        self.clusters = []
        for (_, _, kind), (x, y, z, weight) in cells.items():
            length = math.sqrt(x * x + y * y + z * z)
            self.clusters.append((x / length, y / length, z / length, min(1.0, weight), kind))

    def draw(self, image, matrix, radius, colors):
        """Return image with the dots added. colors: (with photos, without)."""
        m0, m1, m2, m3, m4, m5, m6, m7, m8 = matrix
        width, height = image.size
        left, top = width / 2.0 - 0.5, height / 2.0 - 0.5
        # Only points this close to the view centre can land in the frame.
        reach = min(1.0, (math.hypot(width, height) / 2.0 + 1.0) / radius)
        nearest = math.sqrt(1.0 - reach * reach)
        buffers = (bytearray(width * height), bytearray(width * height))
        used = [False, False]
        for x, y, z, weight, kind in (self.clusters if radius < CLUSTER_RADIUS else self.points):
            if m6 * x + m7 * y + m8 * z <= nearest:
                continue
            px = left + radius * (m0 * x + m1 * y + m2 * z)
            py = top - radius * (m3 * x + m4 * y + m5 * z)
            if not (-1.0 < px < width and -1.0 < py < height):
                continue
            ix, iy = math.floor(px), math.floor(py)
            fx, fy = px - ix, py - iy
            # Steepened so a dot is mostly one pixel but still moves smoothly.
            for _ in range(2):
                fx = fx * fx * (3.0 - 2.0 * fx)
                fy = fy * fy * (3.0 - 2.0 * fy)
            buffer = buffers[kind]
            for dx, dy, share in ((0, 0, (1 - fx) * (1 - fy)), (1, 0, fx * (1 - fy)),
                                  (0, 1, (1 - fx) * fy), (1, 1, fx * fy)):
                cx, cy = ix + dx, iy + dy
                if 0 <= cx < width and 0 <= cy < height:
                    index = cy * width + cx
                    value = buffer[index] + int(255 * weight * share)
                    buffer[index] = value if value < 255 else 255
                    used[kind] = True
        for buffer, color, wanted in zip(buffers, colors, used):
            if wanted:
                mask = Image.frombytes('L', image.size, bytes(buffer))
                layer = Image.merge('RGB', [mask.point([v * c // 255 for v in range(256)]) for c in color])
                image = ImageChops.add(image, layer)
        return image


def describe(place):
    """[(text, role), ...] for the scrolling band; role is 'place', 'name' or 'detail'."""
    country = english_country(place.country)
    state = US_STATES.get(place.state.lower(), place.state)
    if country == 'United States' and len(state) == 2 and state.isalpha():
        # The state code already says it is the US.
        parts = (place.city, state.upper())
    else:
        parts = (place.city or state, _SHORT_NAMES.get(country, country))
    where = ', '.join(part for part in parts if part)
    # Month and year of the first visit, e.g. "Nov 2026".
    year, month = place.first[:4], place.first[5:7]
    known = len(year) == 4 and month.isdigit() and 1 <= int(month) <= 12
    detail = '%s %s' % (_MONTHS[int(month) - 1], year) if known else ''
    return [(where, 'place'), (place.name, 'name'), (detail, 'detail')]


def _tidy(text):
    """Drop what is left over when the font cannot show part of a name."""
    text = re.sub(r'\(\s*\)|\[\s*\]', '', text)
    return ' '.join(text.split()).strip(' ,|/-')


_font = None


def load_font():
    """Parse the band font once; early, so that no animation frame waits for it."""
    global _font
    if _font is None:
        _font = _load_bdf_font(FONT_PATH, 'spleen')
    return _font


class TextStrip:
    """One line of coloured text, rendered once and scrolled right to left."""

    GAP = 12

    def __init__(self, segments, colors):
        """colors: {role: RGB}."""
        glyphs = load_font().glyphs
        pieces = [(_tidy(fit_to_font(plain_text(text), glyphs)), colors[role]) for text, role in segments]
        pieces = [(text, color) for text, color in pieces if text]
        widths = [sum(glyphs[ch].advance for ch in text) for text, _ in pieces]
        self.width = max(1, sum(widths) + self.GAP * max(0, len(pieces) - 1))
        self.image = Image.new('RGB', (self.width, BAND_HEIGHT))
        pixels = self.image.load()
        x = 0
        for (text, color), width in zip(pieces, widths):
            for ch in text:
                glyph = glyphs[ch]
                for row, bits in enumerate(glyph.rows[:BAND_HEIGHT]):
                    for column in range(glyph.width):
                        if bits >> column & 1 and x + column < self.width:
                            pixels[x + column, row] = color
                x += glyph.advance
            x += self.GAP

    def seconds(self, view_width, speed):
        """Time for the whole line to cross the view."""
        return (view_width + self.width) / float(speed)

    def draw(self, image, t, speed):
        """Return image with the band along the bottom at time t into the pass."""
        width, height = image.size
        band = Image.new('RGB', (width, BAND_HEIGHT))
        band.paste(self.image, (width - int(t * speed), 0))
        result = image.copy()
        result.paste(band, (0, height - BAND_HEIGHT))
        return result
