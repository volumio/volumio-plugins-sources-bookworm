#!/usr/bin/env python3
"""Library index of the Media Tag Manager plugin: a SQLite database with every music file below the music
folders, and checks (queries) on it. Only Python's own sqlite3 module is needed.

One JSON request on stdin. Operations:

    scan     {db, roots, full}        walk the music folders and read the tags of new and changed files only;
                                      prints progress as JSON lines, ends with {"type": "done", ...}
    refresh  {db, roots, items, removed}   re-read a few files after the plugin changed them
    status   {db}                     number of tracks and folders, the last scan
    queries  {}                       the checks that can be run
    summary  {db}                     the number of results of every check
    query    {db, id, params, limit, offset}   run one check

The tag values come from tagtool.read_deep (mutagen). Set MTM_TAGTOOL to the path of another module with a
read_deep(path) function to read files differently (used by the tests).
"""
import importlib.util
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
import json
import os
import re
import signal
import sqlite3
import sys
import time
import traceback
import unicodedata
from difflib import SequenceMatcher

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

SCHEMA_VERSION = 2
AUDIO_EXT = {
    '.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.mp4', '.m4b', '.aac', '.wav', '.aiff', '.aif',
    '.wma', '.dsf', '.dff', '.ape', '.wv', '.alac'
}
EDITABLE_EXT = {'.mp3', '.flac', '.ogg', '.oga', '.opus', '.m4a', '.mp4', '.m4b'}
IMAGE_EXT = {'.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.tif', '.tiff'}
# folders that NAS systems keep next to the music: recycle bins, snapshots, thumbnails and transcodes (QNAP, Synology, Windows)
SKIP_DIRS = {
    '@eaDir', '#recycle', '#snapshot', '@Recycle', '@Recently-Snapshot', '@Transcode', '@Logfiles', '$RECYCLE.BIN',
    'System Volume Information', 'lost+found', '.Trash-1000'
}
TEXT_FIELDS = ['title', 'artist', 'album', 'albumartist', 'composer', 'genre', 'date', 'tracknumber', 'discnumber', 'comment']

# The file names Volumio looks for in an album folder (from Volumio's own album art code). The names are case
# sensitive: "front.jpg", "COVER.jpg" or "folder.jpeg" are not in the list.
VOLUMIO_IMAGE_NAMES = [
    'coverart.jpg', 'albumart.jpg', 'coverart.png', 'albumart.png',
    'cover.JPG', 'Cover.JPG', 'folder.JPG', 'Folder.JPG', 'cover.PNG', 'Cover.PNG', 'folder.PNG', 'Folder.PNG',
    'cover.jpg', 'Cover.jpg', 'folder.jpg', 'Folder.jpg', 'cover.png', 'Cover.png', 'folder.png', 'Folder.png'
]
# Volumio is said to ignore folder images above about 1 MB (older versions) or 5 MB (newer ones)
BIG_IMAGE_MB = {'1': 1000000, '5': 5000000}

# a file that takes longer than this to read (a stalled network share) is skipped and reported
READ_TIMEOUT = float(os.environ.get('MTM_READ_TIMEOUT', '120'))

# how many files are read at the same time: on a network share most of the time is spent waiting for the NAS
SCAN_THREADS = max(1, min(16, int(os.environ.get('MTM_SCAN_THREADS', '6'))))

STOP = {'now': False}


# ------------------------------------------------------------------ output

def utf8_ok(name):
    """False for names that are not valid UTF-8 (old NAS files): they cannot be stored in the index."""
    try:
        name.encode('utf-8')
        return True
    except UnicodeEncodeError:
        return False


def readable(name):
    return name.encode('utf-8', 'surrogateescape').decode('utf-8', 'replace')


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + '\n')
    sys.stdout.flush()


def fail(message):
    emit({'type': 'error', 'message': message})
    sys.exit(1)


# ------------------------------------------------------------------ text checks

def fold(text):
    """Lower case, accents removed."""
    text = unicodedata.normalize('NFKD', text).lower()
    return ''.join(c for c in text if not unicodedata.combining(c))


def norm(text):
    """Letters and digits only, without accents: a way to compare titles and file names."""
    return re.sub(r'[\W_]+', '', fold(text))


def looks_mojibake(text):
    """UTF-8 text that was read as Latin-1 or Windows-1252 ("CafÃ©", "â€™")."""
    if not text or text.isascii():
        return False
    for encoding in ('latin-1', 'cp1252'):
        try:
            fixed = text.encode(encoding).decode('utf-8')
        except (UnicodeEncodeError, UnicodeDecodeError):
            continue
        if fixed != text:
            return True
    return False


PAIR = re.compile(r'^\s*(\d{1,4})\s*(?:(?:/|of|von|de)\s*(\d{1,4}))?\s*$', re.I)


def parse_pair(text):
    """(number, total) from "3", "03" or "3/12"; None for what is not a number (and for 0)."""
    m = PAIR.match(text or '')
    if not m:
        return None, None
    number = int(m.group(1)) or None
    total = int(m.group(2)) if m.group(2) else None
    return number, (total or None)


PLACEHOLDER = re.compile(r'^(track|titel|title|audio|untitled|unknown|onbekend|spoor|nummer|piste|pista|traccia|titre)\s*[-_ ]?\d*$', re.I)
WEBSITE = re.compile(r'www\.|https?://|\.(com|net|org|ru|info)\b', re.I)
EXTENSION = re.compile(r'\.(mp3|flac|m4a|mp4|ogg|opus|wav|wma|aac|ape|wv|dsf)$', re.I)
LEADING_NUMBER = re.compile(r'^\(?(\d{1,3})\)?\s*[-.\u2013_)]\s*\S')
LEADING_PADDED = re.compile(r'^(0\d)\s+\S')


def title_problems(title, name, artist, tracknumber):
    """(strong reasons, soft hints) why a track title may be wrong, as lists of codes."""
    flags, hints = [], []
    stem = os.path.splitext(name)[0]
    if not title or not title.strip():
        return ['empty'], hints
    if title != title.strip() or '  ' in title:
        flags.append('spaces')
    number = None
    m = re.match(r'^\s*0*(\d+)', str(tracknumber or ''))
    if m:
        number = int(m.group(1))
    lead = LEADING_NUMBER.match(title)
    padded = LEADING_PADDED.match(title)
    if lead and (number is None or int(lead.group(1)) == number or lead.group(1).startswith('0')):
        flags.append('has_track_number')
    elif padded and number is not None and int(padded.group(1)) == number:
        flags.append('has_track_number')
    if EXTENSION.search(title.strip()):
        flags.append('has_extension')
    if artist and re.match(r'^' + re.escape(artist.strip()) + r'\s*[-\u2013\u2014:]\s*\S', title.strip(), re.I):
        flags.append('has_artist_prefix')
    if PLACEHOLDER.match(title.strip()):
        flags.append('placeholder')
    if '_' in title:
        flags.append('underscores')
    if WEBSITE.search(title):
        flags.append('website')
    ntitle = norm(title)
    # the whole file name as the title ("Track01", "03-song"): not the normal "01 Song.flac" with the title "Song"
    if ntitle and ntitle == norm(stem) and re.search(r'\d', stem) and not flags:
        flags.append('same_as_filename')
    letters = [c for c in title if c.isalpha()]
    if len(letters) >= 4 and title.upper() == title:
        hints.append('all_caps')
    nfull = norm(stem)
    if ntitle and nfull and ntitle not in nfull and nfull not in ntitle:
        hints.append('not_in_filename')
    return flags, hints


def words(text):
    return re.findall(r'[^\W\d_]+', text)


def encoding_problems(values, deep, name):
    """Reasons why the text of the tags may be stored or read wrongly."""
    flags = []
    texts = [v for v in values if v]
    if any(looks_mojibake(t) for t in texts):
        flags.append('mojibake')
    if any('\ufffd' in t for t in texts):
        flags.append('replacement_char')
    if any(re.search(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', t) for t in texts):
        flags.append('control_chars')
    if any(re.search(r'[^\W\d_]\?[^\W\d_]', t) for t in texts):
        flags.append('question_mark_in_word')
    if deep.get('latin1_nonascii'):
        flags.append('latin1_frames')
    if deep.get('id3v1_only'):
        flags.append('id3v1_only')
    # the file name has accents that the tags lost (Beyoncé in the file name, "Beyonce" in the tags)
    stem = os.path.splitext(name)[0]
    accented = {fold(w): w for w in words(stem) if not w.isascii()}
    if accented:
        for value in texts:
            if value.isascii() and any(fold(w) in accented for w in words(value)):
                flags.append('ascii_folded')
                break
    return flags


# ------------------------------------------------------------------ database

def connect(path):
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    conn = sqlite3.connect(path, timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        if str(conn.execute('PRAGMA journal_mode').fetchone()[0]).lower() != 'wal':
            conn.execute('PRAGMA journal_mode=WAL')
    except sqlite3.DatabaseError:
        pass
    conn.execute('PRAGMA synchronous=NORMAL')
    init_schema(conn)
    return conn


def schema_current(conn):
    """True when the tables and columns are there as this version wants them: then nothing has to be written."""
    try:
        if conn.execute('PRAGMA user_version').fetchone()[0] != SCHEMA_VERSION:
            return False
        tables = {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
        if not {'tracks', 'folders', 'scans', 'rootinfo', 'exclusions'} <= tables:
            return False
        columns = {row[1] for row in conn.execute('PRAGMA table_info(scans)')}
        return {'walk_seconds', 'read_seconds', 'threads'} <= columns
    except sqlite3.DatabaseError:
        return False


def init_schema(conn):
    # a status or a check while a scan is writing must not wait for the scan's write lock just to repeat "create table if not exists"
    if schema_current(conn):
        return
    version = conn.execute('PRAGMA user_version').fetchone()[0]
    if 0 < version < SCHEMA_VERSION:
        # an older layout: the index is only a copy of the files, so it is simply built again by the next scan
        conn.executescript('DROP TABLE IF EXISTS tracks; DROP TABLE IF EXISTS folders; DROP TABLE IF EXISTS rootinfo; DROP TABLE IF EXISTS scans;')
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS tracks (
      path TEXT PRIMARY KEY, root TEXT NOT NULL, folder TEXT NOT NULL, name TEXT NOT NULL, ext TEXT DEFAULT '',
      size INTEGER, mtime REAL, editable INTEGER DEFAULT 0,
      title TEXT DEFAULT '', artist TEXT DEFAULT '', album TEXT DEFAULT '', albumartist TEXT DEFAULT '',
      composer TEXT DEFAULT '', genre TEXT DEFAULT '', date TEXT DEFAULT '', tracknumber TEXT DEFAULT '',
      discnumber TEXT DEFAULT '', comment TEXT DEFAULT '',
      track_no INTEGER, track_total INTEGER, disc_no INTEGER, disc_total INTEGER,
      has_art INTEGER, codec TEXT DEFAULT '', length REAL, bitrate INTEGER, sample_rate INTEGER,
      id3_version TEXT DEFAULT '', latin1_nonascii INTEGER DEFAULT 0, id3v1_only INTEGER DEFAULT 0,
      title_flags TEXT DEFAULT '', title_hints TEXT DEFAULT '', enc_flags TEXT DEFAULT '',
      read_error TEXT DEFAULT '', scanned_at REAL
    );
    CREATE INDEX IF NOT EXISTS tracks_folder ON tracks(folder);
    CREATE INDEX IF NOT EXISTS tracks_root ON tracks(root);
    CREATE INDEX IF NOT EXISTS tracks_artist ON tracks(artist);
    CREATE INDEX IF NOT EXISTS tracks_album ON tracks(album);
    CREATE TABLE IF NOT EXISTS folders (
      path TEXT PRIMARY KEY, root TEXT NOT NULL, audio_count INTEGER DEFAULT 0,
      volumio_image TEXT DEFAULT '', volumio_image_size INTEGER DEFAULT 0, images TEXT DEFAULT '[]', scanned_at REAL
    );
    CREATE INDEX IF NOT EXISTS folders_root ON folders(root);
    CREATE TABLE IF NOT EXISTS rootinfo (root TEXT PRIMARY KEY, insensitive INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS exclusions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL, check_id TEXT NOT NULL, path TEXT NOT NULL, created REAL,
      UNIQUE (scope, check_id, path)
    );
    CREATE TABLE IF NOT EXISTS scans (
      id INTEGER PRIMARY KEY AUTOINCREMENT, started REAL, finished REAL, status TEXT,
      scanned INTEGER DEFAULT 0, changed INTEGER DEFAULT 0, removed INTEGER DEFAULT 0, errors INTEGER DEFAULT 0,
      roots TEXT DEFAULT '[]', message TEXT DEFAULT ''
    );
    """)
    have = {row['name'] for row in conn.execute('PRAGMA table_info(scans)')}
    for column, kind in (('walk_seconds', 'REAL'), ('read_seconds', 'REAL'), ('threads', 'INTEGER')):
        if column not in have:
            conn.execute('ALTER TABLE scans ADD COLUMN %s %s' % (column, kind))
    conn.execute('PRAGMA user_version = %d' % SCHEMA_VERSION)
    conn.commit()


TRACK_COLUMNS = [
    'path', 'root', 'folder', 'name', 'ext', 'size', 'mtime', 'editable', 'title', 'artist', 'album', 'albumartist',
    'composer', 'genre', 'date', 'tracknumber', 'discnumber', 'comment', 'track_no', 'track_total', 'disc_no', 'disc_total', 'has_art', 'codec', 'length', 'bitrate',
    'sample_rate', 'id3_version', 'latin1_nonascii', 'id3v1_only', 'title_flags', 'title_hints', 'enc_flags',
    'read_error', 'scanned_at'
]


def load_reader():
    stub = os.environ.get('MTM_TAGTOOL')
    if stub:
        spec = importlib.util.spec_from_file_location('mtm_reader', stub)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module
    try:
        import mutagen  # noqa: F401
    except ImportError:
        fail('python3-mutagen is not installed')
    import tagtool
    return tagtool


def build_row(reader, path, root, size, mtime):
    name = os.path.basename(path)
    ext = os.path.splitext(name)[1].lower()
    row = {c: None for c in TRACK_COLUMNS}
    row.update(path=path, root=root, folder=os.path.dirname(path), name=name, ext=ext, size=size, mtime=mtime,
               editable=1 if ext in EDITABLE_EXT else 0, scanned_at=time.time(), read_error='', codec='',
               id3_version='', latin1_nonascii=0, id3v1_only=0, title_flags='', title_hints='', enc_flags='')
    for field in TEXT_FIELDS:
        row[field] = ''
    try:
        deep = reader.read_deep(path)
    except Exception as exc:  # a broken file must not stop the scan
        row['read_error'] = str(exc)[:300]
        return row
    if deep.get('error'):
        row['read_error'] = str(deep['error'])[:300]
    tags = deep.get('tags') or {}
    for field in TEXT_FIELDS:
        row[field] = str(tags.get(field) or '')
    info = deep.get('info') or {}
    row.update(codec=str(info.get('codec') or ''), length=info.get('length'), bitrate=info.get('bitrate'),
               sample_rate=info.get('sampleRate'), has_art=deep.get('has_art'), id3_version=deep.get('id3_version') or '',
               latin1_nonascii=int(deep.get('latin1_nonascii') or 0), id3v1_only=int(deep.get('id3v1_only') or 0))
    row['track_no'], row['track_total'] = parse_pair(row['tracknumber'])
    row['disc_no'], row['disc_total'] = parse_pair(row['discnumber'])
    if not row['read_error']:
        flags, hints = title_problems(row['title'], name, row['artist'], row['tracknumber'])
        row['title_flags'] = ','.join(flags)
        row['title_hints'] = ','.join(hints)
        row['enc_flags'] = ','.join(encoding_problems([row[f] for f in TEXT_FIELDS], deep, name))
    return row


def upsert_track(conn, row):
    columns = ','.join(TRACK_COLUMNS)
    marks = ','.join('?' for _ in TRACK_COLUMNS)
    conn.execute('INSERT OR REPLACE INTO tracks (%s) VALUES (%s)' % (columns, marks), [row[c] for c in TRACK_COLUMNS])


# ------------------------------------------------------------------ folders and their images

def case_insensitive(dirpath, listing):
    """True when this file system finds "FOLDER.JPG" for "folder.jpg" (USB sticks with FAT, many NAS shares)."""
    for name in listing:
        swapped = name.swapcase()
        if swapped != name and swapped not in listing and os.path.splitext(name)[1].lower() in IMAGE_EXT | AUDIO_EXT:
            return os.path.exists(os.path.join(dirpath, swapped))
    return None


def folder_info(dirpath, entries, insensitive):
    """Images in one folder and the one Volumio would use. entries: [(name, size)] of the image files."""
    images = [{'name': n, 'size': s} for n, s in sorted(entries)]
    names = {n: s for n, s in entries}
    chosen, size = '', 0
    if insensitive:
        lowered = {n.lower(): n for n in names}
        for wanted in VOLUMIO_IMAGE_NAMES:
            if wanted.lower() in lowered:
                chosen = lowered[wanted.lower()]
                break
    else:
        for wanted in VOLUMIO_IMAGE_NAMES:
            if wanted in names:
                chosen = wanted
                break
    if chosen:
        size = names[chosen]
    return images, chosen, size


def upsert_folder(conn, dirpath, root, audio_count, entries, insensitive):
    images, chosen, size = folder_info(dirpath, entries, insensitive)
    conn.execute('INSERT OR REPLACE INTO folders (path, root, audio_count, volumio_image, volumio_image_size, images, scanned_at) '
                 'VALUES (?,?,?,?,?,?,?)', (dirpath, root, audio_count, chosen, size, json.dumps(images, ensure_ascii=False), time.time()))


def list_dir(dirpath):
    """(audio files [(name, size, mtime)], image files [(name, size)], all names) of one folder."""
    audio, images, names = [], [], set()
    with os.scandir(dirpath) as it:
        for entry in it:
            names.add(entry.name)
            if entry.name.startswith('.'):
                continue
            try:
                if not entry.is_file():
                    continue
                ext = os.path.splitext(entry.name)[1].lower()
                if ext in AUDIO_EXT:
                    st = entry.stat()
                    audio.append((entry.name, st.st_size, st.st_mtime))
                elif ext in IMAGE_EXT:
                    images.append((entry.name, entry.stat().st_size))
            except OSError:
                continue
    return audio, images, names


# ------------------------------------------------------------------ scan

def on_term(signum, frame):
    STOP['now'] = True


def failed_row(path, root, size, mtime, message):
    """A row for a file that could not be read or stored, so it is not tried again and again."""
    name = os.path.basename(path)
    row = {c: None for c in TRACK_COLUMNS}
    for field in TEXT_FIELDS:
        row[field] = ''
    row.update(path=path, root=root, folder=os.path.dirname(path), name=name, ext=os.path.splitext(name)[1].lower(), size=size, mtime=mtime,
               editable=0, scanned_at=time.time(), read_error=str(message)[:300], codec='', id3_version='', latin1_nonascii=0,
               id3v1_only=0, title_flags='', title_hints='', enc_flags='')
    return row


def scan(req):
    """Runs the scan; whatever goes wrong is written to the scan record and reported, never just a silent stop."""
    state = {}
    try:
        _scan(req, state)
    except SystemExit:
        raise
    except BaseException as exc:  # noqa: B902 - also errors that are not Exceptions
        sys.stderr.write(traceback.format_exc())
        message = '%s: %s' % (type(exc).__name__, exc)
        conn = state.get('conn')
        if conn is not None and state.get('scan_id'):
            try:
                conn.rollback()
                conn.execute('UPDATE scans SET finished=?, status=?, message=? WHERE id=?', (time.time(), 'failed', message[:500], state['scan_id']))
                conn.commit()
            except Exception:
                pass
        emit({'type': 'error', 'message': message})
        sys.exit(1)


def _scan(req, state):
    try:
        os.nice(10)  # a scan must not slow the music down
    except (OSError, AttributeError):
        pass
    signal.signal(signal.SIGTERM, on_term)
    signal.signal(signal.SIGINT, on_term)
    reader = load_reader()
    conn = connect(req['db'])
    roots = [r.rstrip('/') or '/' for r in req.get('roots', [])]
    full = bool(req.get('full'))
    started = time.time()
    cur = conn.execute('INSERT INTO scans (started, status, roots) VALUES (?,?,?)', (started, 'running', json.dumps(roots)))
    scan_id = cur.lastrowid
    conn.commit()
    state.update(conn=conn, scan_id=scan_id)
    errors = 0
    bad_names = []
    skipped_roots, walked_roots = [], []
    found = {}      # path -> (root, size, mtime)
    folder_data = {}  # dir -> (root, audio_count, image entries, insensitive)
    case_cache = {}
    last_emit = 0.0

    # 1. walk the music folders
    t_walk = time.time()
    for root in roots:
        if STOP['now']:
            break
        if not os.path.isdir(root):
            skipped_roots.append(root)  # not mounted: keep what the index knows about it
            continue
        try:
            if not os.listdir(root):
                skipped_roots.append(root)
                continue
        except OSError:
            skipped_roots.append(root)
            continue
        walked_roots.append(root)
        for dirpath, dirnames, _filenames in os.walk(root, followlinks=False, onerror=lambda e: None):
            if STOP['now']:
                break
            dirnames[:] = sorted(d for d in dirnames if not d.startswith('.') and d not in SKIP_DIRS)
            bad_names.extend(os.path.join(dirpath, d) for d in dirnames if not utf8_ok(d))
            dirnames[:] = [d for d in dirnames if utf8_ok(d)]
            try:
                audio, images, names = list_dir(dirpath)
            except OSError:
                errors += 1
                continue
            bad_names.extend(os.path.join(dirpath, a[0]) for a in audio if not utf8_ok(a[0]))
            audio = [a for a in audio if utf8_ok(a[0])]
            if not audio:
                continue
            if root not in case_cache:
                decision = case_insensitive(dirpath, names)
                if decision is not None:
                    case_cache[root] = decision
            folder_data[dirpath] = (root, len(audio), images)
            for name, size, mtime in audio:
                found[os.path.join(dirpath, name)] = (root, size, mtime)
            if time.time() - last_emit > 1:
                last_emit = time.time()
                emit({'type': 'progress', 'phase': 'walk', 'files': len(found)})

    walk_seconds = time.time() - t_walk

    # 2. what changed
    existing = {}
    for root in walked_roots:
        for row in conn.execute('SELECT path, size, mtime FROM tracks WHERE root = ?', (root,)):
            existing[row['path']] = (row['size'], row['mtime'])
    removed = [p for p in existing if p not in found] if not STOP['now'] else []
    todo = []
    for path, (root, size, mtime) in found.items():
        old = existing.get(path)
        if full or old is None or old[0] != size or abs((old[1] or 0) - mtime) > 0.001:
            todo.append(path)
    todo.sort()
    emit({'type': 'progress', 'phase': 'read', 'done': 0, 'total': len(todo), 'files': len(found), 'current': todo[0] if todo else ''})

    # 3. forget what is gone
    for i in range(0, len(removed), 500):
        conn.executemany('DELETE FROM tracks WHERE path = ?', [(p,) for p in removed[i:i + 500]])
    conn.commit()

    # 4. read the new and changed files, several at a time (the NAS answers one request while the next is being sent)
    t_read = time.time()
    done = 0
    abandoned = 0
    started_at = {}

    def read_file(path):
        started_at[path] = time.time()
        root, size, mtime = found[path]
        return build_row(reader, path, root, size, mtime)

    def store_failed(path, message):
        root, size, mtime = found[path]
        try:
            upsert_track(conn, failed_row(path, root, size, mtime, message))
        except Exception:
            pass

    last_commit = time.time()
    committed = 0
    pool = ThreadPoolExecutor(max_workers=SCAN_THREADS)
    pending = {}
    queue = iter(todo)
    exhausted = False
    try:
        while not STOP['now']:
            while not exhausted and len(pending) < SCAN_THREADS * 2:
                path = next(queue, None)
                if path is None:
                    exhausted = True
                    break
                pending[pool.submit(read_file, path)] = path
            if not pending:
                break
            finished, _ = wait(list(pending), timeout=0.3, return_when=FIRST_COMPLETED)
            last_path = ''
            for future in finished:
                path = pending.pop(future)
                try:
                    row = future.result()
                    if row['read_error']:
                        errors += 1
                    upsert_track(conn, row)
                except Exception as exc:  # one bad file must never end the scan
                    errors += 1
                    store_failed(path, '%s: %s' % (type(exc).__name__, exc))
                done += 1
                last_path = path
            now = time.time()
            if now - last_commit > 2 or done - committed >= 100:
                # whatever was read is saved at least every two seconds, so that saving a change in the page
                # (an exclusion, an update after saving tags) never has to wait for a long batch to end
                conn.commit()
                last_commit = now
                committed = done
            for future, path in list(pending.items()):  # a file that stalls is given up on, the scan goes on
                began = started_at.get(path)
                if began and now - began > READ_TIMEOUT and not future.done():
                    del pending[future]
                    abandoned += 1
                    errors += 1
                    done += 1
                    store_failed(path, 'timed out while reading the file')
            if now - last_emit > 1:
                last_emit = now
                emit({'type': 'progress', 'phase': 'read', 'done': done, 'total': len(todo), 'files': len(found), 'current': last_path or path})
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    conn.commit()
    read_seconds = time.time() - t_read

    # 5. folders (replaced for the folders that were walked, also when the scan was stopped early)
    if not STOP['now']:
        for root in walked_roots:
            conn.execute('DELETE FROM folders WHERE root = ?', (root,))
        for dirpath, (root, count, images) in folder_data.items():
            upsert_folder(conn, dirpath, root, count, images, bool(case_cache.get(root, False)))
        for root in walked_roots:
            conn.execute('INSERT OR REPLACE INTO rootinfo (root, insensitive) VALUES (?, ?)', (root, 1 if case_cache.get(root) else 0))
        # folders of music folders that are no longer set are forgotten
        marks = ','.join('?' for _ in roots) or "''"
        conn.execute('DELETE FROM tracks WHERE root NOT IN (%s)' % marks, roots)
        conn.execute('DELETE FROM folders WHERE root NOT IN (%s)' % marks, roots)
    status = 'cancelled' if STOP['now'] else 'finished'
    notes = []
    if skipped_roots:
        notes.append('not available (left as they were): ' + ', '.join(skipped_roots))
    if bad_names:
        notes.append('%d files or folders were skipped because their names are not valid UTF-8, for example %s' % (len(bad_names), ', '.join(repr(readable(n)) for n in bad_names[:3])))
    message = '; '.join(notes)
    conn.execute('UPDATE scans SET finished=?, status=?, scanned=?, changed=?, removed=?, errors=?, message=?, walk_seconds=?, read_seconds=?, threads=? WHERE id=?',
                 (time.time(), status, len(found), done, len(removed), errors, message, round(walk_seconds, 1), round(read_seconds, 1), SCAN_THREADS, scan_id))
    conn.commit()
    checkpoint(conn)
    emit({'type': 'done', 'status': status, 'scanned': len(found), 'changed': done, 'removed': len(removed),
          'errors': errors, 'skipped_roots': skipped_roots, 'bad_names': len(bad_names), 'seconds': round(time.time() - started, 1),
          'walk_seconds': round(walk_seconds, 1), 'read_seconds': round(read_seconds, 1), 'threads': SCAN_THREADS})
    if abandoned or STOP['now']:
        # a read that is stuck on a dead share must not keep the process alive
        sys.stdout.flush()
        sys.stderr.flush()
        os._exit(0)


# ------------------------------------------------------------------ refresh after the plugin changed files

def root_of(path, roots):
    best = ''
    for root in roots:
        if (path == root or path.startswith(root.rstrip('/') + '/')) and len(root) > len(best):
            best = root
    return best


def refresh(req):
    reader = load_reader()
    conn = connect(req['db'])
    roots = [r.rstrip('/') or '/' for r in req.get('roots', [])]
    changed, dirs = 0, set()
    move_exclusions(conn, req.get('moved', []))
    for path in req.get('removed', []):
        conn.execute('DELETE FROM tracks WHERE path = ?', (path,))
        dirs.add(os.path.dirname(path))
    for item in req.get('items', []):
        path = item['path']
        read_path = item.get('readPath') or path
        root = root_of(path, roots)
        if not root:
            continue
        try:
            st = os.stat(read_path)
        except OSError:
            conn.execute('DELETE FROM tracks WHERE path = ?', (path,))
            dirs.add(os.path.dirname(path))
            continue
        row = build_row_for_refresh(reader, path, read_path, root, st)
        upsert_track(conn, row)
        dirs.add(os.path.dirname(path))
        changed += 1
    for dirpath in dirs:
        refresh_folder(conn, dirpath, roots)
    conn.commit()
    checkpoint(conn)
    emit({'ok': True, 'changed': changed, 'removed': len(req.get('removed', []))})


def build_row_for_refresh(reader, path, read_path, root, st):
    # the file is read from read_path (which can differ from path for a second mount), stored under path
    row = build_row(reader, read_path, root, st.st_size, st.st_mtime)
    name = os.path.basename(path)
    row.update(path=path, folder=os.path.dirname(path), name=name, ext=os.path.splitext(name)[1].lower())
    return row


def refresh_folder(conn, dirpath, roots):
    root = root_of(dirpath, roots)
    if not root:
        return
    try:
        audio, images, names = list_dir(dirpath)
    except OSError:
        return
    if not audio:
        conn.execute('DELETE FROM folders WHERE path = ?', (dirpath,))
        return
    row = conn.execute('SELECT insensitive FROM rootinfo WHERE root = ?', (root,)).fetchone()
    insensitive = bool(row['insensitive']) if row else bool(case_insensitive(dirpath, names))
    upsert_folder(conn, dirpath, root, len(audio), images, insensitive)


# ------------------------------------------------------------------ checks (queries)

TRACK_SELECT = ('SELECT path, name, folder, root, ext, editable, title, artist, album, albumartist, tracknumber, discnumber, '
                'date, genre, has_art, %s AS reason FROM tracks %s ORDER BY folder, name')

TITLE_REASONS = [
    ('any', 'Any of the main checks'), ('empty', 'No title'), ('same_as_filename', 'Title is the file name'),
    ('has_track_number', 'Title starts with the track number'), ('has_extension', 'Title ends with a file extension'),
    ('has_artist_prefix', 'Title starts with the artist name'), ('placeholder', 'Placeholder such as "Track 01"'),
    ('underscores', 'Underscores in the title'), ('spaces', 'Extra spaces in the title'), ('website', 'Web address in the title'),
    ('all_caps', 'ALL CAPS (soft hint)'), ('not_in_filename', 'Title does not appear in the file name (soft hint)')
]
ENCODING_REASONS = [
    ('any', 'Any encoding problem'), ('mojibake', 'Garbled accents (like "CafÃ©")'), ('replacement_char', 'Replacement character'),
    ('control_chars', 'Control characters'), ('question_mark_in_word', 'Question mark inside a word (lost accent)'),
    ('latin1_frames', 'ID3 text stored as Latin-1 (not Unicode) with accents'), ('id3v1_only', 'Only the old ID3v1 tag (ASCII/Latin-1, 30 characters)'),
    ('ascii_folded', 'Accents lost: file name has them, the tag does not')
]
MISSING = [('artist', 'Missing artist'), ('albumartist', 'Missing album artist'), ('album', 'Missing album'), ('title', 'Missing title'),
           ('tracknumber', 'Missing track number'), ('date', 'Missing year'), ('genre', 'Missing genre')]

FOLDER_SELECT = ('SELECT f.path, f.root, f.audio_count, f.volumio_image, f.volumio_image_size, f.images, '
                 '(SELECT COUNT(*) FROM tracks t WHERE t.folder = f.path AND t.has_art = 1) AS with_cover, '
                 '(SELECT COUNT(*) FROM tracks t WHERE t.folder = f.path AND t.has_art = 0) AS without_cover '
                 'FROM folders f %s ORDER BY f.path')


def flag_query(columns, reason, options):
    """WHERE clause, parameters and the "reason" column for checks on comma-separated flag columns."""
    if reason not in [o[0] for o in options]:
        reason = 'any'
    joined = " || ',' || ".join(columns)
    if reason == 'any':
        return "WHERE %s != ''" % columns[0], [], columns[0]   # "any" means the main flags, not the soft hints
    return "WHERE (',' || %s || ',') LIKE ?" % joined, ['%,' + reason + ',%'], joined


def define_queries():
    q = []

    def titles(params):
        where, args, reason = flag_query(['title_flags', 'title_hints'], params.get('reason') or 'any', TITLE_REASONS)
        return TRACK_SELECT % (reason, where), args

    def duplicates(params):
        sql = ("SELECT t.path, t.name, t.folder, t.root, t.ext, t.editable, t.title, t.artist, t.album, t.albumartist, t.tracknumber, "
               "t.discnumber, t.date, t.genre, t.has_art, 'same title twice in this folder' AS reason FROM tracks t JOIN "
               "(SELECT folder, discnumber, lower(title) AS lt FROM tracks WHERE title != '' GROUP BY folder, discnumber, lower(title) "
               "HAVING COUNT(*) > 1) d ON d.folder = t.folder AND d.discnumber = t.discnumber AND d.lt = lower(t.title) ORDER BY t.folder, t.name")
        return sql, []

    def encoding(params):
        where, args, reason = flag_query(['enc_flags'], params.get('reason') or 'any', ENCODING_REASONS)
        return TRACK_SELECT % (reason, where), args

    def missing_factory(field, label):
        def run(params):
            return TRACK_SELECT % ("'%s'" % label.lower(), "WHERE %s = '' AND read_error = ''" % field), []
        return run

    def no_cover(params):
        return TRACK_SELECT % ("'no embedded cover'", 'WHERE has_art = 0'), []

    def folders(where, reason):
        def run(params):
            return FOLDER_SELECT % where, []
        return run

    q.append({'id': 'titles_suspect', 'group': 'Track titles', 'title': 'Possible wrong track titles', 'kind': 'tracks', 'run': titles,
              'description': 'Titles that are empty, equal to the file name, start with the track number or the artist, end with .mp3, look like a placeholder, contain underscores or a web address. Choose one reason or all.',
              'param': {'name': 'reason', 'label': 'Reason', 'options': TITLE_REASONS}})
    q.append({'id': 'titles_duplicate', 'group': 'Track titles', 'title': 'Same title twice in one folder', 'kind': 'tracks', 'run': duplicates,
              'description': 'Two tracks of the same disc with the same title in one folder: a copy, or a wrong title.'})
    q.append({'id': 'encoding_problems', 'group': 'Tag encoding', 'title': 'Tags with encoding problems', 'kind': 'tracks', 'run': encoding,
              'description': 'Garbled accents, replacement characters, accents lost (ASCII-only tags where the file name has accents), ID3 text stored as Latin-1 and files with only the old ID3v1 tag.',
              'param': {'name': 'reason', 'label': 'Problem', 'options': ENCODING_REASONS}})
    for field, label in MISSING:
        q.append({'id': 'missing_' + field, 'group': 'Missing tags', 'title': label, 'kind': 'tracks', 'run': missing_factory(field, label),
                  'description': 'Tracks without a value in the %s tag.' % field})
    q.append({'id': 'tracks_no_embedded_cover', 'group': 'Covers', 'title': 'Tracks without a cover in the tags', 'kind': 'tracks', 'run': no_cover,
              'description': 'Files (MP3, FLAC, M4A, Ogg/Opus) that have no embedded cover picture.'})

    def no_image(params):
        return FOLDER_SELECT % "WHERE f.volumio_image = ''", []

    def wrong_name(params):
        return FOLDER_SELECT % "WHERE f.volumio_image = '' AND f.images != '[]'", []

    def too_big(params):
        limit = BIG_IMAGE_MB.get(str(params.get('size') or '1'), BIG_IMAGE_MB['1'])
        return FOLDER_SELECT % ("WHERE f.volumio_image != '' AND f.volumio_image_size > %d" % limit), []

    def embedded_not_folder(params):
        return FOLDER_SELECT % ("WHERE f.volumio_image = '' AND EXISTS (SELECT 1 FROM tracks t WHERE t.folder = f.path AND t.has_art = 1)"), []

    def folder_not_embedded(params):
        return FOLDER_SELECT % ("WHERE f.volumio_image != '' AND EXISTS (SELECT 1 FROM tracks t WHERE t.folder = f.path AND t.has_art = 0)"), []

    q.append({'id': 'folders_no_image', 'group': 'Cover images in the folders', 'title': 'Folders without an image Volumio can use', 'kind': 'folders', 'run': no_image,
              'description': 'Music folders where none of the names Volumio looks for exists: ' + ', '.join(VOLUMIO_IMAGE_NAMES[:4]) + ' and cover/folder in .jpg or .png (also Cover and Folder with a capital).'})
    q.append({'id': 'folders_wrong_image_name', 'group': 'Cover images in the folders', 'title': 'Folders with an image Volumio does not recognise', 'kind': 'folders', 'run': wrong_name,
              'description': 'There is an image, but not under a name Volumio looks for (for example front.jpg, album.jpg, Cover.jpeg or COVER.jpg). Rename it to folder.jpg or cover.jpg.'})
    q.append({'id': 'folders_image_big', 'group': 'Cover images in the folders', 'title': 'Folder images that may be too big', 'kind': 'folders', 'run': too_big,
              'description': 'Volumio may ignore folder images above about 1 MB (older versions) or 5 MB (newer versions).',
              'param': {'name': 'size', 'label': 'Larger than', 'options': [('1', '1 MB'), ('5', '5 MB')]}})
    q.append({'id': 'folders_embedded_only', 'group': 'Cover images in the folders', 'title': 'Cover in the tags, but no folder image', 'kind': 'folders', 'run': embedded_not_folder,
              'description': 'Volumio does not read covers from the tags, so these albums show no cover there until the picture is saved as folder.jpg.'})
    q.append({'id': 'folders_image_not_embedded', 'group': 'Cover images in the folders', 'title': 'Folder image, but not in the tags', 'kind': 'folders', 'run': folder_not_embedded,
              'description': 'The folder has an image, but some tracks have no cover in their tags (players that read the tags show nothing).'})
    q.append({'id': 'albums_missing_tracks', 'group': 'Albums', 'title': 'Albums with missing tracks', 'kind': 'albums', 'compute': compute_missing_tracks,
              'description': 'Albums where track numbers are missing: gaps (1, 2, 4), fewer tracks than the total in the track number (7 of 12), or a number used twice. A folder with several album names is treated as several albums.',
              'param': {'name': 'reason', 'label': 'Problem', 'options': MISSING_REASONS}})
    q.append({'id': 'albums_typos', 'group': 'Albums', 'title': 'Album names that may have typos', 'kind': 'tracks', 'compute': compute_album_typos,
              'description': 'Album names that look like another album name of the same artist, or in the same folder, but are spelled a little differently ("Abbey Raod", "Dark Side Of The Moon"). Editions, numbers and Roman numerals are left out. Shows the tracks with the less used spelling.',
              'param': {'name': 'match', 'label': 'Matching', 'options': TYPO_MATCH}})
    return q


# ---- missing tracks and album names that may have typos (worked out from the index, not in SQL alone)

def ranges(numbers):
    """[3, 7, 8, 9] -> "3, 7-9"."""
    parts, start, prev = [], None, None
    for n in numbers + [None]:
        if start is None:
            start = prev = n
        elif n is not None and n == prev + 1:
            prev = n
        else:
            parts.append(str(start) if start == prev else '%d-%d' % (start, prev))
            start = prev = n
    return ', '.join(parts)


MISSING_REASONS = [('any', 'Any of these'), ('gaps', 'Numbers missing inside the album'),
                   ('incomplete', 'Fewer tracks than the total in the track number (3/12)'), ('duplicates', 'A track number used twice')]


def compute_missing_tracks(conn, params):
    reason = (params or {}).get('reason') or 'any'
    if reason not in [o[0] for o in MISSING_REASONS]:
        reason = 'any'
    out = []
    cursor = conn.execute(
        "SELECT folder, root, album, disc_no, COUNT(*) AS n, SUM(track_no IS NULL) AS unnumbered, GROUP_CONCAT(track_no) AS numbers, "
        "MAX(track_total) AS declared FROM tracks WHERE read_error = '' AND album != '' GROUP BY folder, album, disc_no ORDER BY folder, album, disc_no")
    for r in cursor:
        if not r['numbers']:
            continue
        numbers = sorted(int(x) for x in r['numbers'].split(','))
        have = set(numbers)
        low, high = min(have), max(have)
        declared = r['declared'] or 0
        top = max(high, declared)
        if top > 300:
            continue  # audio books and the like
        missing = [n for n in range(1, top + 1) if n not in have]
        if not declared:
            # without a total in the tags only gaps inside the album count, and a missing first track when the album starts at 2 or 3
            missing = [n for n in missing if n > low or (low <= 3 and r['n'] >= 3)] if r['n'] >= 2 else []
        gaps = [n for n in missing if low < n < high]
        incomplete = bool(declared) and len(have) < declared
        dupes = len(numbers) - len(have)
        wanted = {'any': bool(missing or dupes), 'gaps': bool(gaps), 'incomplete': incomplete, 'duplicates': bool(dupes)}[reason]
        if not wanted:
            continue
        parts = []
        if missing:
            parts.append('missing ' + ranges(missing) + (' (has %d of %d)' % (len(have), declared) if declared else ''))
        if dupes:
            parts.append('a track number is used twice (several discs without disc numbers?)')
        if r['unnumbered']:
            parts.append('%d tracks have no number' % r['unnumbered'])
        out.append({'path': r['folder'], 'folder': r['folder'], 'root': r['root'], 'album': r['album'], 'disc': r['disc_no'],
                    'have': len(have), 'declared': declared or None, 'missing': ranges(missing), 'reason': '; '.join(parts)})
    return out


TYPO_MATCH = [('normal', 'Normal'), ('loose', 'Loose (finds more, also more false alarms)')]
EDITION_WORDS = {'vol', 'volume', 'part', 'pt', 'disc', 'cd', 'deluxe', 'remastered', 'remaster', 'edition', 'live', 'ep', 'remix',
                 'expanded', 'anniversary', 'bonus', 'version', 'mono', 'stereo'}
ROMAN = re.compile(r'^[ivxlc]+$')
MAX_VARIANTS = 250  # an artist with more album names (Various Artists) is skipped


def album_pair(a, b, minimum):
    """'spelling' (only capitals, spaces or punctuation differ), 'typo' (a letter or two differs) or None."""
    if a == b:
        return None
    na, nb = norm(a), norm(b)
    if len(na) < 5 or len(nb) < 5:
        return None
    if na == nb:
        return 'spelling'
    if na.startswith(nb) or nb.startswith(na) or na.endswith(nb) or nb.endswith(na):
        return None  # another edition ("Album (Deluxe Edition)")
    if abs(len(na) - len(nb)) > 3 or re.findall(r'\d+', a) != re.findall(r'\d+', b):
        return None
    wa, wb = re.findall(r'[^\W_]+', fold(a)), re.findall(r'[^\W_]+', fold(b))
    for word in set(wa) ^ set(wb):
        if ROMAN.match(word) or word in EDITION_WORDS:
            return None  # Volume I and Volume II are two albums
    return 'typo' if SequenceMatcher(None, na, nb).ratio() >= minimum else None


def compute_album_typos(conn, params):
    minimum = 0.8 if (params or {}).get('match') == 'loose' else 0.88
    suspects = {}  # ('who', artist, album) or ('folder', folder, album) -> (reason, count of the likely right name)

    def compare(scope, key, variants):
        if len(variants) < 2 or len(variants) > MAX_VARIANTS:
            return
        for i in range(len(variants)):
            for j in range(i + 1, len(variants)):
                (a, na), (b, nb) = variants[i], variants[j]
                kind = album_pair(a, b, minimum)
                if not kind:
                    continue
                # the less used spelling is the suspect; with equally many tracks the one that sorts later
                if na < nb or (na == nb and a > b):
                    bad, good, ngood = a, b, nb
                else:
                    bad, good, ngood = b, a, na
                what = 'same name apart from capitals, spaces or punctuation' if kind == 'spelling' else 'differs by a letter or two'
                reason = 'album "%s" looks like "%s" (%d tracks): %s' % (bad, good, ngood, what)
                label = (scope, key, bad)
                if label not in suspects or suspects[label][1] < ngood:
                    suspects[label] = (reason, ngood)

    by_who, by_folder = {}, {}
    for r in conn.execute("SELECT COALESCE(NULLIF(albumartist, ''), artist) AS who, album, COUNT(*) AS n FROM tracks "
                          "WHERE album != '' AND read_error = '' GROUP BY who, album"):
        by_who.setdefault(r['who'] or '', []).append((r['album'], r['n']))
    for r in conn.execute("SELECT folder, album, COUNT(*) AS n FROM tracks WHERE album != '' AND read_error = '' GROUP BY folder, album"):
        by_folder.setdefault(r['folder'], []).append((r['album'], r['n']))
    for who, variants in by_who.items():
        compare('who', who, variants)
    for folder, variants in by_folder.items():
        compare('folder', folder, variants)

    columns = 'path, name, folder, root, ext, editable, title, artist, album, albumartist, tracknumber, discnumber, date, genre, has_art'
    found = {}
    for (scope, key, album), (reason, _count) in suspects.items():
        if scope == 'who':
            sql = 'SELECT %s FROM tracks WHERE COALESCE(NULLIF(albumartist, \'\'), artist) = ? AND album = ?' % columns
        else:
            sql = 'SELECT %s FROM tracks WHERE folder = ? AND album = ?' % columns
        for row in conn.execute(sql, (key, album)):
            if row['path'] not in found:
                data = dict(row)
                data['reason'] = reason
                found[row['path']] = data
    return sorted(found.values(), key=lambda d: (d['folder'], d['name']))


# ------------------------------------------------------------------ exclusions: results that are known to be fine

EXCLUDE_SCOPES = ('track', 'folder', 'tree')   # one file / the files of one folder (an album) / a folder and everything below it
ALL_CHECKS = '*'


class Exclusions:
    """What the user marked as fine. Kept in the database, so it stays after a rescan and a restart."""

    def __init__(self, rows):
        self.by_check = {}
        for row in rows:
            entry = self.by_check.setdefault(row['check_id'], {'track': set(), 'folder': set(), 'tree': set()})
            entry[row['scope']].add(row['path'])

    def excluded(self, check_id, path, folder):
        for key in (check_id, ALL_CHECKS):
            entry = self.by_check.get(key)
            if not entry:
                continue
            if path is not None and path in entry['track']:
                return True
            if folder is not None:
                if folder in entry['folder']:
                    return True
                current = folder
                while True:
                    if current in entry['tree']:
                        return True
                    parent = os.path.dirname(current)
                    if not parent or parent == current:
                        break
                    current = parent
        return False


def load_exclusions(conn):
    """The matcher, also available inside SQL as mtm_excluded(check, path, folder)."""
    matcher = Exclusions(conn.execute('SELECT scope, check_id, path FROM exclusions').fetchall())
    conn.create_function('mtm_excluded', 3, lambda check, path, folder: 1 if matcher.excluded(check, path, folder) else 0)
    return matcher


def known_check(check_id):
    return check_id == ALL_CHECKS or any(item['id'] == check_id for item in QUERIES)


def exclusion_count(conn):
    return conn.execute('SELECT COUNT(*) FROM exclusions').fetchone()[0]


def add_exclusions(conn, scope, check_id, paths):
    if scope not in EXCLUDE_SCOPES:
        fail('unknown scope: ' + str(scope))
    if not known_check(check_id):
        fail('unknown check: ' + str(check_id))
    if not isinstance(paths, list) or not paths:
        fail('nothing to exclude')
    added = 0
    for path in paths[:2000]:
        if not isinstance(path, str) or not path or '\0' in path or len(path) > 4096 or not path.startswith('/'):
            continue
        if scope != 'track' and len(path) > 1:
            path = path.rstrip('/')
        cursor = conn.execute('INSERT OR IGNORE INTO exclusions (scope, check_id, path, created) VALUES (?,?,?,?)', (scope, check_id, path, time.time()))
        added += cursor.rowcount
    conn.commit()
    return {'ok': True, 'added': added, 'count': exclusion_count(conn)}


def remove_exclusions(conn, ids):
    ids = [int(i) for i in ids if isinstance(i, (int, float)) or (isinstance(i, str) and i.isdigit())][:5000]
    for i in range(0, len(ids), 500):
        part = ids[i:i + 500]
        conn.execute('DELETE FROM exclusions WHERE id IN (%s)' % ','.join('?' for _ in part), part)
    conn.commit()
    return {'ok': True, 'count': exclusion_count(conn)}


def reset_exclusions(conn):
    removed = conn.execute('DELETE FROM exclusions').rowcount
    conn.commit()
    return {'ok': True, 'removed': removed, 'count': 0}


def list_exclusions(conn, limit, offset):
    limit = max(1, min(int(limit or 200), 1000))
    offset = max(0, int(offset or 0))
    titles = {item['id']: item['title'] for item in QUERIES}
    rows = []
    for row in conn.execute('SELECT id, scope, check_id, path, created FROM exclusions ORDER BY id DESC LIMIT ? OFFSET ?', (limit, offset)):
        data = dict(row)
        data['check_title'] = 'All checks' if data['check_id'] == ALL_CHECKS else titles.get(data['check_id'], data['check_id'])
        rows.append(data)
    return {'ok': True, 'total': exclusion_count(conn), 'offset': offset, 'limit': limit, 'rows': rows}


def move_exclusions(conn, moved):
    """A file that this plugin renamed keeps its exclusions."""
    for old, new in moved:
        if isinstance(old, str) and isinstance(new, str) and old != new:
            conn.execute("UPDATE OR IGNORE exclusions SET path = ? WHERE scope = 'track' AND path = ?", (new, old))


def row_excluded(matcher, check_id, kind, row):
    if kind == 'folders':
        return matcher.excluded(check_id, None, row.get('path'))
    if kind == 'albums':
        return matcher.excluded(check_id, None, row.get('folder'))
    return matcher.excluded(check_id, row.get('path'), row.get('folder'))


def exclude_wrap(sql, args, kind, check_id):
    """Leaves out what is excluded: the checks, their totals and their pages all go through here."""
    if kind == 'folders':
        return 'SELECT * FROM (%s) r WHERE NOT mtm_excluded(?, NULL, r.path) ORDER BY r.path' % sql, list(args) + [check_id]
    return 'SELECT * FROM (%s) r WHERE NOT mtm_excluded(?, r.path, r.folder) ORDER BY r.folder, r.name' % sql, list(args) + [check_id]


QUERIES = define_queries()


def public_queries():
    out = []
    for item in QUERIES:
        entry = {k: item[k] for k in ('id', 'group', 'title', 'kind', 'description')}
        if 'param' in item:
            entry['param'] = {'name': item['param']['name'], 'label': item['param']['label'],
                              'options': [{'value': v, 'label': l} for v, l in item['param']['options']]}
        out.append(entry)
    return out


REASON_LABELS = dict(TITLE_REASONS[1:] + ENCODING_REASONS[1:])


def format_row(item, row):
    data = dict(row)
    if item['kind'] == 'tracks':
        codes = [c for c in str(data.get('reason') or '').split(',') if c]
        data['reason'] = '; '.join(REASON_LABELS.get(c, c) for c in codes) if item['id'] in ('titles_suspect', 'encoding_problems') else data.get('reason', '')
        return data
    images = json.loads(data.get('images') or '[]')
    data['images'] = images
    total = data['audio_count']
    if item['id'] == 'folders_no_image':
        data['reason'] = ('no image Volumio uses (found: %s)' % ', '.join(i['name'] for i in images)) if images else 'no image in the folder'
    elif item['id'] == 'folders_wrong_image_name':
        data['reason'] = 'images found, none under a name Volumio uses: ' + ', '.join(i['name'] for i in images)
    elif item['id'] == 'folders_image_big':
        data['reason'] = '%s is %.1f MB' % (data['volumio_image'], data['volumio_image_size'] / 1000000.0)
    elif item['id'] == 'folders_embedded_only':
        data['reason'] = 'cover in the tags of %d of %d tracks, no folder image' % (data.get('with_cover', 0), total)
    else:
        data['reason'] = '%d of %d tracks have no cover in the tags' % (data.get('without_cover', 0), total)
    return data


def find_query(qid):
    for item in QUERIES:
        if item['id'] == qid:
            return item
    fail('unknown check: ' + str(qid))


def run_query(conn, qid, params, limit, offset):
    item = find_query(qid)
    limit = max(1, min(int(limit or 200), 1000))
    offset = max(0, int(offset or 0))
    matcher = load_exclusions(conn)
    if 'compute' in item:
        rows = [r for r in item['compute'](conn, params or {}) if not row_excluded(matcher, qid, item['kind'], r)]
        return {'id': qid, 'kind': item['kind'], 'title': item['title'], 'total': len(rows), 'offset': offset, 'limit': limit, 'rows': rows[offset:offset + limit]}
    sql, args = item['run'](params or {})
    sql, args = exclude_wrap(sql, args, item['kind'], qid)
    total = conn.execute('SELECT COUNT(*) FROM (%s)' % sql, args).fetchone()[0]
    rows = [format_row(item, r) for r in conn.execute(sql + ' LIMIT ? OFFSET ?', args + [limit, offset])]
    return {'id': qid, 'kind': item['kind'], 'title': item['title'], 'total': total, 'offset': offset, 'limit': limit, 'rows': rows}


def summary(conn):
    counts = {}
    matcher = load_exclusions(conn)
    for item in QUERIES:
        if 'compute' in item:
            counts[item['id']] = len([r for r in item['compute'](conn, {}) if not row_excluded(matcher, item['id'], item['kind'], r)])
            continue
        sql, args = item['run']({})
        sql, args = exclude_wrap(sql, args, item['kind'], item['id'])
        counts[item['id']] = conn.execute('SELECT COUNT(*) FROM (%s)' % sql, args).fetchone()[0]
    return counts


def checkpoint(conn):
    """Move everything from the write-ahead log into library.db itself, so the one file is complete."""
    try:
        conn.execute('PRAGMA wal_checkpoint(TRUNCATE)')
    except sqlite3.DatabaseError:
        pass


def status(conn, db):
    row = conn.execute('SELECT * FROM scans ORDER BY id DESC LIMIT 1').fetchone()
    history = [dict(r) for r in conn.execute('SELECT * FROM scans ORDER BY id DESC LIMIT 5')]
    tracks = conn.execute('SELECT COUNT(*) FROM tracks').fetchone()[0]
    folders = conn.execute('SELECT COUNT(*) FROM folders').fetchone()[0]
    unreadable = conn.execute("SELECT COUNT(*) FROM tracks WHERE read_error != ''").fetchone()[0]
    size = 0
    try:
        size = os.path.getsize(db)
    except OSError:
        pass
    return {'tracks': tracks, 'folders': folders, 'unreadable': unreadable, 'db_bytes': size,
            'last_scan': dict(row) if row else None, 'history': history, 'exclusions': exclusion_count(conn)}


# ------------------------------------------------------------------ main

def main():
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except (AttributeError, ValueError):
        pass
    try:
        req = json.loads(sys.stdin.buffer.read().decode('utf-8'))
    except ValueError:
        fail('unreadable request')
    op = req.get('op')
    if op == 'scan':
        scan(req)
    elif op == 'refresh':
        refresh(req)
    elif op == 'queries':
        emit({'ok': True, 'queries': public_queries()})
    elif op in ('exclude', 'unexclude', 'reset_exclusions', 'exclusions'):
        conn = connect(req['db'])
        if op == 'exclude':
            emit(add_exclusions(conn, req.get('scope'), req.get('check'), req.get('paths')))
        elif op == 'unexclude':
            emit(remove_exclusions(conn, req.get('ids') or []))
        elif op == 'reset_exclusions':
            emit(reset_exclusions(conn))
        else:
            emit(list_exclusions(conn, req.get('limit'), req.get('offset')))
    elif op in ('status', 'summary', 'query'):
        db = req['db']
        if not os.path.exists(db):
            if op == 'status':
                emit({'ok': True, 'tracks': 0, 'folders': 0, 'unreadable': 0, 'db_bytes': 0, 'last_scan': None, 'history': [], 'exclusions': 0, 'empty': True})
                return
            if op == 'summary':
                emit({'ok': True, 'counts': {}})
                return
        conn = connect(db)
        if op == 'status':
            emit(dict(status(conn, db), ok=True))
        elif op == 'summary':
            emit({'ok': True, 'counts': summary(conn)})
        else:
            emit(dict(run_query(conn, req.get('id'), req.get('params'), req.get('limit'), req.get('offset')), ok=True))
    else:
        fail('unknown operation')


if __name__ == '__main__':
    main()
