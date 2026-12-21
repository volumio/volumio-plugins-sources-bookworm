#!/usr/bin/env python3
"""Small probes on the audio files that need no tag library (and so no mutagen).

They read a few bytes with seeks only, so a scan of a network share never downloads the cover pictures:

    probe_file(path) -> {
        'has_art': 1 | 0 | None,        embedded cover found / not found / unknown for this format
        'id3_version': 'v2.3' | 'v2.4' | 'v2.2' | 'v1' | '',
        'latin1_nonascii': int,         ID3v2 text frames stored as Latin-1 that contain non-ASCII characters
        'id3v1_only': 0 | 1,            an MP3 with only the old ID3v1 tag (Latin-1, 30 characters per field)
    }
"""
import os

MP3 = {'.mp3'}
FLAC = {'.flac'}
MP4 = {'.m4a', '.mp4', '.m4b'}
OGG = {'.ogg', '.oga', '.opus'}

OGG_SCAN_BYTES = 512 * 1024
TEXT_PEEK = 4096
MAX_FRAMES = 5000  # a damaged tag with endless tiny frames must not keep a scan busy


def _synchsafe(b):
    return ((b[0] & 0x7f) << 21) | ((b[1] & 0x7f) << 14) | ((b[2] & 0x7f) << 7) | (b[3] & 0x7f)


def _empty():
    return {'has_art': None, 'id3_version': '', 'latin1_nonascii': 0, 'id3v1_only': 0}


# ------------------------------------------------------------------ MP3 (ID3)

def probe_mp3(path):
    out = _empty()
    with open(path, 'rb') as fh:
        head = fh.read(10)
        fh.seek(0, 2)
        size = fh.tell()
        tail = b''
        if size >= 128:
            fh.seek(size - 128)
            tail = fh.read(3)
        has_v2 = len(head) == 10 and head[:3] == b'ID3'
        if not has_v2:
            out['has_art'] = 0
            out['id3_version'] = 'v1' if tail == b'TAG' else ''
            out['id3v1_only'] = 1 if tail == b'TAG' else 0
            return out
        major = head[3]
        flags = head[5]
        tag_size = _synchsafe(head[6:10])
        out['id3_version'] = 'v2.%d' % major
        if major not in (2, 3, 4) or (major == 3 and flags & 0x80):
            return out  # unknown version, or an unsynchronised v2.3 tag: do not guess
        pos = 10
        end = 10 + tag_size
        if flags & 0x40 and major in (3, 4):  # extended header
            fh.seek(10)
            ext = fh.read(4)
            if len(ext) == 4:
                pos += (_synchsafe(ext) if major == 4 else int.from_bytes(ext, 'big') + 4)
        header_len = 6 if major == 2 else 10
        has_art = 0
        latin1 = 0
        frames = 0
        while pos + header_len <= end and frames < MAX_FRAMES:
            frames += 1
            fh.seek(pos)
            h = fh.read(header_len)
            if len(h) < header_len or h[0] == 0:
                break  # padding
            if major == 2:
                frame_id = h[:3].decode('latin-1')
                frame_size = int.from_bytes(h[3:6], 'big')
            else:
                frame_id = h[:4].decode('latin-1')
                frame_size = _synchsafe(h[4:8]) if major == 4 else int.from_bytes(h[4:8], 'big')
            body = pos + header_len
            if frame_size <= 0 or body + frame_size > end:
                break
            if frame_id in ('APIC', 'PIC'):
                has_art = 1
            elif frame_id[0] == 'T' or frame_id in ('COMM', 'COM', 'USLT', 'ULT'):
                data = fh.read(min(frame_size, TEXT_PEEK))
                if data and data[0] == 0 and any(b >= 0x80 for b in data[1:]):
                    latin1 += 1
            pos = body + frame_size
        out['has_art'] = has_art
        out['latin1_nonascii'] = latin1
    return out


# ------------------------------------------------------------------ FLAC

def probe_flac(path):
    out = _empty()
    with open(path, 'rb') as fh:
        if fh.read(4) != b'fLaC':
            return out
        out['has_art'] = 0
        while True:
            h = fh.read(4)
            if len(h) < 4:
                break
            last = h[0] & 0x80
            kind = h[0] & 0x7f
            length = int.from_bytes(h[1:4], 'big')
            if kind == 6:  # PICTURE
                out['has_art'] = 1
                break
            fh.seek(length, 1)
            if last:
                break
    return out


# ------------------------------------------------------------------ MP4 / M4A

def _atoms(fh, start, end):
    pos = start
    while pos + 8 <= end:
        fh.seek(pos)
        h = fh.read(8)
        if len(h) < 8:
            return
        size = int.from_bytes(h[:4], 'big')
        kind = h[4:8]
        header = 8
        if size == 1:
            ext = fh.read(8)
            if len(ext) < 8:
                return
            size = int.from_bytes(ext, 'big')
            header = 16
        elif size == 0:
            size = end - pos
        if size < header:
            return
        yield kind, pos + header, min(pos + size, end)
        pos += size


def probe_mp4(path):
    out = _empty()
    with open(path, 'rb') as fh:
        fh.seek(0, 2)
        total = fh.tell()
        out['has_art'] = 0
        for kind, s1, e1 in _atoms(fh, 0, total):
            if kind != b'moov':
                continue
            for k2, s2, e2 in _atoms(fh, s1, e1):
                if k2 != b'udta':
                    continue
                for k3, s3, e3 in _atoms(fh, s2, e2):
                    if k3 != b'meta':
                        continue
                    for k4, s4, e4 in _atoms(fh, s3 + 4, e3):  # "meta" starts with 4 bytes of version and flags
                        if k4 != b'ilst':
                            continue
                        for k5, _s5, _e5 in _atoms(fh, s4, e4):
                            if k5 == b'covr':
                                out['has_art'] = 1
                                return out
    return out


# ------------------------------------------------------------------ Ogg Vorbis / Opus

def probe_ogg(path):
    out = _empty()
    with open(path, 'rb') as fh:
        chunk = fh.read(OGG_SCAN_BYTES)
    out['has_art'] = 1 if b'METADATA_BLOCK_PICTURE=' in chunk.upper() else 0
    return out


def probe_file(path):
    ext = os.path.splitext(path)[1].lower()
    try:
        if ext in MP3:
            return probe_mp3(path)
        if ext in FLAC:
            return probe_flac(path)
        if ext in MP4:
            return probe_mp4(path)
        if ext in OGG:
            return probe_ogg(path)
    except (OSError, ValueError):
        pass
    return _empty()


if __name__ == '__main__':
    import json
    import sys
    for p in sys.argv[1:]:
        print(p, json.dumps(probe_file(p)))
