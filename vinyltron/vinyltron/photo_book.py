#!/usr/bin/env python3
"""Add, list and edit the Globe photo book for the photo manager.

    photo_book.py check PHOTO                 # does this photo carry a date and location?
    photo_book.py --config CONFIG COMMAND     # JSON arguments on stdin, JSON reply

Commands: add, list, cities, update, delete, show. The book is places.json and
photos/ in [globe] data_dir. Nothing here goes over the network; the page's own
search for a typed place name does.
"""
import argparse
import contextlib
import fcntl
import hashlib
import io
import json
import math
import os
import re
import sys
import tempfile
import time
import unicodedata
from pathlib import Path

from PIL import Image

from globe import unit_vector
from places import DEFAULT_ALBUM, US_STATES, album_name, english_country
from photo_upload_convert import limit_memory, open_source_image, upright_square

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
TOWNS = os.path.join(ROOT_DIR, 'assets', 'globe', 'towns.tsv')  # tools/build-town-list.py
DEFAULT_DATA_DIR = '/data/INTERNAL/Vinyltron/places'
SIZE = 64
EARTH_KM = 6371.0
SAME_SPOT_KM = 0.15
CITY_KM = 50.0     # farther than this, the nearest town does not name the place
REGION_KM = 500.0  # farther than this, nor does its country
CITY_EDGE_KM = 15.0  # the largest cities reach about this far from their centre
PAGE = 40
MATCHES = 12
_STATE_NAMES = {code: name for name, code in US_STATES.items()}


class BookError(Exception):
    """Something the person using the photo manager can act on."""


# ── Photo metadata ───────────────────────────────────────────────────────────

def _degrees(values, ref):
    degrees, minutes, seconds = (float(v) for v in values)
    value = degrees + minutes / 60.0 + seconds / 3600.0
    return -value if str(ref).upper().startswith(('S', 'W')) else value


def read_metadata(image):
    """(date "YYYY-MM-DD" or '', (lat, lng) or None) from a photo's EXIF."""
    date, position = '', None
    try:
        exif = image.getexif()
        taken = str(exif.get_ifd(0x8769).get(36867) or exif.get(306) or '')
        match = re.match(r'((?:19|20)\d\d)[:-](\d\d)[:-](\d\d)', taken)
        if match and 1 <= int(match.group(2)) <= 12 and 1 <= int(match.group(3)) <= 31:
            date = '-'.join(match.groups())
        gps = exif.get_ifd(0x8825)
        lat, lng = _degrees(gps[2], gps.get(1, 'N')), _degrees(gps[4], gps.get(3, 'E'))
        if -90 <= lat <= 90 and -180 <= lng <= 180 and (lat, lng) != (0.0, 0.0):
            position = (lat, lng)
    except Exception:  # damaged metadata is the same as none
        pass
    return date, position


# ── Towns ────────────────────────────────────────────────────────────────────

def _distance_km(a, b):
    dot = sum(x * y for x, y in zip(unit_vector(*a), unit_vector(*b)))
    return EARTH_KM * math.acos(max(-1.0, min(1.0, dot)))


def _town(line):
    """(search key, town, population) from one line of the list."""
    key, name, state, country, lat, lng, population = line.decode('utf-8').split('\t')
    return key, {'city': name, 'state': state, 'country': country,
                  'lat': float(lat), 'lng': float(lng)}, int(population)


def _near(position, reach_km):
    """[(distance, population, town)] of the towns within reach."""
    reach = reach_km / 111.0  # km in a degree of latitude
    low, high = position[0] - reach, position[0] + reach
    # Only lines in these whole degrees of latitude are read; that keeps a Pi quick.
    degrees = {b'%d' % n for n in range(int(low) - 1, int(high) + 2)} | {b'-0'}
    found = []
    with open(TOWNS, 'rb') as stream:
        lines = re.finditer(rb'(?m)^[^\n]*\t(?:%s)\.\d+\t[^\n]*' % b'|'.join(sorted(degrees)), stream.read())
    for match in lines:
        _, town, population = _town(match.group())
        if low <= town['lat'] <= high:
            distance = _distance_km(position, (town['lat'], town['lng']))
            if distance <= reach_km:
                found.append((distance, population, town))
    return found


def nearest(position):
    """city, state and country for a position; blank where nothing is near.

    The closest town settles the state and country. Within those a city counts
    from its edge, not its centre, so a photo in Denver is not named after a suburb.
    """
    close = _near(position, CITY_KM + CITY_EDGE_KM)
    if not any(distance <= CITY_KM for distance, _, _ in close):
        close = _near(position, REGION_KM)
        if not close:
            return {'city': '', 'state': '', 'country': ''}
        _, _, town = min(close, key=lambda c: c[0])
        return {'city': '', 'state': town['state'], 'country': town['country']}
    _, _, closest = min(close, key=lambda c: c[0])
    region = {'state': closest['state'], 'country': closest['country']}
    _, _, town = min((c for c in close if all(c[2][k] == region[k] for k in region)),
                     key=lambda c: c[0] - min(CITY_EDGE_KM, 0.01 * math.sqrt(c[1])))
    return dict(region, city=town['city'])


def _plain(text):
    decomposed = unicodedata.normalize('NFKD', text.casefold())
    text = ''.join(c for c in decomposed if not unicodedata.combining(c)).replace('.', '')
    return re.sub(r'^saint\b', 'st', ' '.join(text.replace('-', ' ').split()))


def _coordinates(query):
    """(lat, lng) from "11.985, 121.906", as Google Maps copies it, or None."""
    match = re.fullmatch(r'\s*\(?\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)?\s*', query)
    position = (float(match.group(1)), float(match.group(2))) if match else None
    return position if position and abs(position[0]) <= 90 and abs(position[1]) <= 180 else None


def search_towns(query):
    """Towns whose name starts with the query, largest first.

    "name, region" narrows it to a state or country. Coordinates give that exact spot.
    """
    position = _coordinates(query)
    if position:
        return [dict(nearest(position), lat=position[0], lng=position[1], exact=True)]
    name, _, region = (part.strip() for part in query.partition(','))
    name, region = _plain(name), _plain(region)
    if len(name) < 2:
        return []
    region = _plain(english_country(region))
    with open(TOWNS, 'rb') as stream:
        lines = re.finditer(rb'(?m)^%s[^\n]*' % re.escape(name.encode('utf-8')), stream.read())
    found = []
    for match in lines:
        key, town, population = _town(match.group())
        state = _STATE_NAMES.get(town['state'], '')
        if not region or any(_plain(r).startswith(region) for r in (town['state'], state, town['country']) if r):
            found.append((key != name, -population, town))
    return [town for _, _, town in sorted(found, key=lambda f: f[:2])[:MATCHES]]


# ── The book ─────────────────────────────────────────────────────────────────

def _is_plain_file(path):
    return os.path.isfile(path) and not os.path.islink(path)


def _write_file(path, data):
    """Write beside it, then replace: a failure leaves the old file whole, and a link
    in the way is replaced rather than followed. The data and then the new name reach the
    disk before this returns, so a power cut leaves the old file or the new one, never a
    mixture (a card can otherwise forget a file it had already renamed)."""
    folder = os.path.dirname(path) or '.'
    handle, temporary = tempfile.mkstemp(dir=folder, prefix='.tmp-')
    try:
        with os.fdopen(handle, 'wb') as stream:
            stream.write(data)
            stream.flush()
            os.fchmod(stream.fileno(), 0o644)
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.remove(temporary)
        raise
    # The new file is in place. Failing to flush the folder must not look like a failed
    # write: a caller would then undo things that the file already refers to.
    with contextlib.suppress(OSError):
        directory = os.open(folder, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)


@contextlib.contextmanager
def _locked(data_dir):
    """(book, save) with one writer at a time; call save() to keep changes."""
    os.makedirs(os.path.join(data_dir, 'photos'), exist_ok=True)
    path = os.path.join(data_dir, 'places.json')
    with open(os.path.join(data_dir, '.lock'), 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        book = {'places': []}
        if os.path.exists(path):
            # Never overwrite a file that cannot be read: it may be hand-written.
            try:
                with open(path, encoding='utf-8-sig') as stream:
                    book = json.load(stream)
                entries = book['places']
                if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
                    raise ValueError('expected {"places": [{...}]}')
            except (KeyError, TypeError, ValueError) as error:
                raise BookError('places.json has a mistake, so nothing was changed: %s' % error)

        def save():
            real = os.path.realpath(path)  # a book kept elsewhere by a link stays there
            if os.path.exists(real):
                with open(real, 'rb') as stream:
                    _write_file(real + '.bak', stream.read())
            _write_file(real, json.dumps(book, ensure_ascii=False, separators=(',', ':')).encode('utf-8'))

        yield book, save


def entry_id(entry):
    """Changes when the entry does, so a stale page cannot edit the wrong one."""
    text = json.dumps(entry, sort_keys=True, ensure_ascii=False)
    return hashlib.sha1(text.encode('utf-8')).hexdigest()[:16]


def _position(entry):
    try:
        return float(entry['lat']), float(entry['lng'])
    except (KeyError, TypeError, ValueError):
        return None


def _dates(entry):
    return sorted({str(d) for d in [entry.get('date')] + list(entry.get('dates') or ()) if d})


def _text(value, limit=100):
    return ' '.join(str(value or '').split())[:limit]


def _album(entry):
    return album_name(entry.get('album'))


def _albums(book):
    """[{name, count}] of the albums in use."""
    counts = {}
    for entry in book['places']:
        counts[_album(entry)] = counts.get(_album(entry), 0) + 1
    return [{'name': name, 'count': counts[name]} for name in sorted(counts, key=str.casefold)]


def _shown(book):
    """The album the globe shows, '' for all of them."""
    show = _text(book.get('show'), 60)
    return show if any(_album(e) == show for e in book['places']) else ''


def _touched(entry):
    # A tool that rebuilds a book from another source can then keep what was changed here.
    if entry.get('source') not in (None, '', 'upload', 'edited'):
        entry['source'] = 'edited'


def _summary(entry):
    dates = _dates(entry)
    return {'id': entry_id(entry), 'name': _text(entry.get('name')), 'city': _text(entry.get('city')),
            'state': _text(entry.get('state')), 'country': _text(entry.get('country')),
            'date': dates[0] if dates else '', 'album': _album(entry),
            'photos': [p for p in entry.get('photos') or () if isinstance(p, str)]}


def add(data_dir, source, source_name='', chosen=None, album=''):
    """Put a photo in an album where it was taken, or at the chosen town.

    Without a location in the photo and none chosen, nothing is stored and the
    reply asks for one.
    """
    source = Path(source)
    digest = hashlib.sha1(source.read_bytes()).hexdigest()
    name = 'up-%s.png' % digest[:16]
    try:
        image = open_source_image(source, source_name or source.name)
    except Exception as error:
        raise BookError('could not read the photo: %s' % error)
    date, position = read_metadata(image)
    reply = {'date': date, 'location_in_photo': bool(position), 'needs_location': False}

    if chosen:
        position = _position(chosen)
        if not position or not (-90 <= position[0] <= 90 and -180 <= position[1] <= 180):
            raise BookError('that location is not valid')
        where = {key: _text(chosen.get(key)) for key in ('city', 'state', 'country')}
        where['state'] = US_STATES.get(where['state'].lower(), where['state'])
    elif position:
        where = nearest(position)
    else:
        reply['needs_location'] = True
        return reply

    album = album_name(album)
    with _locked(data_dir) as (book, save):
        entries = book['places']
        stored = os.path.join(data_dir, 'photos', name)
        known = next((e for e in entries
                      if name in (e.get('photos') or ()) and _album(e) == album), None)
        if known is not None and _is_plain_file(stored):
            reply.update(duplicate=True, place=_summary(known))
            return reply
        used_before = {p for e in entries for p in e.get('photos') or ()}
        picture = upright_square(image, SIZE)
        small = picture.resize((SIZE, SIZE), Image.LANCZOS)
        # Rebuilt from the pixels alone: no colour profile or other metadata comes along.
        encoded = io.BytesIO()
        Image.frombytes('RGB', small.size, small.tobytes()).save(encoded, format='PNG', optimize=True)
        _write_file(stored, encoded.getvalue())
        if known is not None:
            # Its picture had gone missing. Only that is put back: the place keeps any
            # edits made since, wherever this upload would have put it.
            reply.update(duplicate=True, restored=True, place=_summary(known))
            return reply

        if chosen and not chosen.get('exact'):  # a town centre: join only other unnamed uploads from that town
            matches = [e for e in entries if e.get('source') == 'upload' and not e.get('name')
                       and _album(e) == album and all(e.get(k, '') == where[k] for k in where)]
        else:
            near = [(_distance_km(position, _position(e)), i) for i, e in enumerate(entries)
                    if _position(e) and _album(e) == album]
            matches = [entries[i] for d, i in sorted(near)[:1] if d <= SAME_SPOT_KM]
        if matches:
            entry = matches[0]
            _touched(entry)
            # Newest first: the screensaver shows only the first few.
            entry['photos'] = [name] + [p for p in entry.get('photos') or () if p != name]
        else:
            entry = dict(where, name='', lat=round(position[0], 5), lng=round(position[1], 5),
                         photos=[name], source='upload', album=album)
            entries.append(entry)
        dates = sorted(set(_dates(entry)) | ({date} if date else set()))
        if dates:
            entry['date'], entry['dates'] = dates[0], dates
        entry['added'] = int(time.time())
        try:
            save()
        except BaseException:
            if name not in used_before:  # nothing in the book points at the new picture
                with contextlib.suppress(OSError):
                    os.remove(os.path.join(data_dir, 'photos', name))
            raise
        reply['place'] = _summary(entry)
    return reply


def list_entries(data_dir, query='', offset=0, album=''):
    """A page of the book: latest uploads first, then latest visits."""
    with _locked(data_dir) as (book, _):
        wanted = _plain(query)
        found = [e for e in book['places'] if (not album or _album(e) == album) and (
            not wanted or wanted in _plain(' '.join(
                _text(e.get(k)) for k in ('name', 'city', 'state', 'country', 'date'))))]
        found.sort(key=lambda e: (e.get('added') or 0, (_dates(e) or [''])[-1]), reverse=True)
        offset = max(0, int(offset or 0))
        return {'total': len(found), 'places': [_summary(e) for e in found[offset:offset + PAGE]],
                'albums': _albums(book), 'show': _shown(book)}


def show(data_dir, album):
    """Choose the album the globe shows; '' shows all of them."""
    album = _text(album, 60)
    with _locked(data_dir) as (book, save):
        if album and not any(_album(e) == album for e in book['places']):
            raise BookError('there is no album called %s' % album)
        book['show'] = album
        save()
        return {'show': album}


def _find(entries, wanted):
    for index, entry in enumerate(entries):
        if entry_id(entry) == wanted:
            return index
    raise BookError('that entry has changed; reload the page')


def update(data_dir, wanted, changes):
    """Rename, redate or move an entry."""
    with _locked(data_dir) as (book, save):
        entry = book['places'][_find(book['places'], wanted)]
        for key in ('name', 'city', 'state', 'country'):
            if key in changes:
                entry[key] = _text(changes[key])
        entry['state'] = US_STATES.get(_text(entry.get('state')).lower(), _text(entry.get('state')))
        if 'album' in changes:
            entry['album'] = album_name(changes['album'])
        if 'date' in changes:
            date = _text(changes['date'])
            if date and not re.match(r'(19|20)\d\d-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$', date):
                raise BookError('write the date as YYYY-MM-DD or YYYY-MM')
            current = _dates(entry)
            if date != (current[0] if current else ''):
                # Only the first visit is edited; the other visit dates stay.
                dates = sorted(set(([date] if date else []) + current[1:]))
                entry['date'], entry['dates'] = (dates[0] if dates else ''), dates
        if changes.get('lat') is not None:
            position = _position(changes)
            if not position or not (-90 <= position[0] <= 90 and -180 <= position[1] <= 180):
                raise BookError('that location is not valid')
            entry['lat'], entry['lng'] = round(position[0], 5), round(position[1], 5)
        _touched(entry)
        save()
        return {'place': _summary(entry)}


def delete(data_dir, wanted):
    with _locked(data_dir) as (book, save):
        entries = book['places']
        entry = entries.pop(_find(entries, wanted))
        save()
        used = {p for e in entries for p in e.get('photos') or ()}
        for name in entry.get('photos') or ():
            if isinstance(name, str) and name == os.path.basename(name) and name not in used:
                with contextlib.suppress(OSError):
                    os.remove(os.path.join(data_dir, 'photos', name))
        return {}


# ── Command line ─────────────────────────────────────────────────────────────

def configured_data_dir(config_path):
    import toml  # installed with the daemon
    try:
        value = toml.load(config_path).get('globe', {}).get('data_dir')
    except OSError:
        value = None
    return str(value or DEFAULT_DATA_DIR)


def run(command, data_dir, args):
    if command == 'add':
        return add(data_dir, args['file'], args.get('source_name', ''), args.get('chosen'),
                   args.get('album', ''))
    if command == 'list':
        return list_entries(data_dir, args.get('query', ''), args.get('offset', 0), args.get('album', ''))
    if command == 'cities':
        return {'cities': search_towns(str(args.get('query', '')))}
    if command == 'update':
        return update(data_dir, args.get('id'), args.get('changes') or {})
    if command == 'show':
        return show(data_dir, args.get('album', ''))
    return delete(data_dir, args.get('id'))


def check(path):
    path = Path(path)
    date, position = read_metadata(open_source_image(path, path.name))
    print('date:     %s' % (date or 'NOT FOUND'))
    if position:
        town = nearest(position)
        print('location: %.5f, %.5f  (%s)' % (position + (', '.join(
            v for v in (town['city'], town['state'] or town['country']) if v) or 'no town nearby',)))
    else:
        print('location: NOT FOUND')


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--config', default='')
    parser.add_argument('command', choices=('check', 'add', 'list', 'cities', 'update', 'delete', 'show'))
    parser.add_argument('photo', nargs='?')
    args = parser.parse_args()
    limit_memory()
    if args.command == 'check':
        if not args.photo:
            parser.error('check needs a photo file')
        return check(args.photo)
    try:
        request = json.loads(sys.stdin.read() or '{}')
        data_dir = configured_data_dir(args.config) if args.config else DEFAULT_DATA_DIR
        reply = dict(run(args.command, data_dir, request), ok=True)
    except (BookError, OSError) as error:
        reply = {'ok': False, 'error': str(error)}
    print(json.dumps(reply, ensure_ascii=False))


if __name__ == '__main__':
    main()
