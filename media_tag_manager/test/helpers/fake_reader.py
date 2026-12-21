"""A stand-in for tagtool.py in the tests: the "audio" files contain JSON that describes their tags.

    {"tags": {"title": "...", "artist": "..."}, "has_art": 1, "latin1_nonascii": 0, "id3v1_only": 0}
An empty file has no tags; BROKEN raises an error; SLOW waits a little; HANG waits 30 seconds; CRASH raises something
that is not an Exception.
"""
import json
import time


def read_deep(path):
    with open(path, 'rb') as fh:
        raw = fh.read()
    if raw.startswith(b'BROKEN'):
        raise RuntimeError('cannot read this file')
    if raw.startswith(b'CRASH'):
        raise GeneratorExit('this is not an Exception')
    if raw.startswith(b'HANG'):
        time.sleep(30)
    if raw.startswith(b'SLOW'):
        time.sleep(0.05)
        return {'tags': {}, 'info': {}, 'has_art': 0}
    if not raw.strip():
        return {'tags': {}, 'info': {'codec': 'FLAC'}, 'has_art': 0}
    data = json.loads(raw.decode('utf-8'))
    data.setdefault('info', {'codec': 'FLAC', 'length': 200.5, 'bitrate': 900000, 'sampleRate': 44100})
    data.setdefault('has_art', 1)
    return data
