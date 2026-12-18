"""Builds small audio files by hand (and with ffmpeg, when it is installed) and prints what probes.py finds."""
import json
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
import probes  # noqa: E402

tmp = tempfile.mkdtemp(prefix='probes-')
AUDIO = b'\xff\xfb\x90\x00' + b'\0' * 600
out = {}


def synchsafe(n):
    return bytes([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f])


def frame(major, fid, body, flags=b'\0\0'):
    if major == 2:
        return fid.encode() + len(body).to_bytes(3, 'big') + body
    size = synchsafe(len(body)) if major == 4 else len(body).to_bytes(4, 'big')
    return fid.encode() + size + flags + body


def id3(major, frames, padding=0, flags=0, ext=b''):
    body = ext + b''.join(frames) + b'\0' * padding
    return b'ID3' + bytes([major, 0, flags]) + synchsafe(len(body)) + body


def v1_tag():
    return b'TAG' + b'Old'.ljust(30, b'\0') + b'Artist'.ljust(30, b'\0') + b'Album'.ljust(30, b'\0') + b'2001' + b'c'.ljust(28, b'\0') + b'\0\x01\x11'


def save(name, data):
    path = os.path.join(tmp, name)
    with open(path, 'wb') as fh:
        fh.write(data)
    return path


def probe(name, data):
    out[name] = probes.probe_file(save(name, data))


APIC = b'\x00image/jpeg\x00\x03\x00' + b'\xff\xd8' + b'J' * 3000
# ---- MP3
probe('mp3_v23_utf16_no_cover.mp3', id3(3, [frame(3, 'TIT2', b'\x01\xff\xfeC\x00a\x00f\x00\xe9\x00')]) + AUDIO)
probe('mp3_v23_latin1_accent.mp3', id3(3, [frame(3, 'TIT2', b'\x00Caf\xe9')]) + AUDIO)
probe('mp3_v23_latin1_ascii.mp3', id3(3, [frame(3, 'TIT2', b'\x00Cafe')]) + AUDIO)
probe('mp3_v24_cover_and_latin1.mp3', id3(4, [frame(4, 'TPE1', b'\x00Beyonc\xe9'), frame(4, 'APIC', APIC), frame(4, 'TALB', b'\x03Album')], padding=64) + AUDIO)
probe('mp3_v22.mp3', id3(2, [frame(2, 'TT2', b'\x00Caf\xe9'), frame(2, 'PIC', b'\x00JPG\x03\x00' + b'J' * 100)]) + AUDIO)
probe('mp3_v23_unsynchronised.mp3', id3(3, [frame(3, 'TIT2', b'\x00Caf\xe9')], flags=0x80) + AUDIO)
probe('mp3_truncated_frame.mp3', id3(3, [b'TIT2' + (9999).to_bytes(4, 'big') + b'\0\0' + b'\x00ab']) + AUDIO)
probe('mp3_v24_extended_header.mp3', id3(4, [frame(4, 'APIC', APIC)], flags=0x40, ext=synchsafe(6) + b'\x01\x00') + AUDIO)
probe('mp3_v23_comment_latin1.mp3', id3(3, [frame(3, 'COMM', b'\x00eng\x00\x00Caf\xe9')]) + AUDIO)
# a damaged tag with very many tiny frames: only the first 5000 are looked at, the scan is not held up
tiny = [frame(3, 'TIT2', b'\x00a') for _ in range(5000)] + [frame(3, 'TIT2', b'\x00Caf\xe9') for _ in range(20000)]
probe('mp3_many_tiny_frames.mp3', id3(3, tiny) + AUDIO)
probe('mp3_v1_only.mp3', AUDIO + v1_tag())
probe('mp3_v2_and_v1.mp3', id3(3, [frame(3, 'TIT2', b'\x00Song')]) + AUDIO + v1_tag())
probe('mp3_no_tags.mp3', AUDIO)
probe('mp3_empty.mp3', b'')

# ---- FLAC
streaminfo = bytes([0x00]) + (34).to_bytes(3, 'big') + b'\0' * 34
streaminfo_last = bytes([0x80]) + (34).to_bytes(3, 'big') + b'\0' * 34
vorbis = bytes([0x04]) + (20).to_bytes(3, 'big') + b'\0' * 20
picture_last = bytes([0x86]) + (200).to_bytes(3, 'big') + b'\0' * 200
picture = bytes([0x06]) + (200).to_bytes(3, 'big') + b'\0' * 200
probe('flac_no_picture.flac', b'fLaC' + streaminfo_last + AUDIO)
probe('flac_picture.flac', b'fLaC' + streaminfo + picture_last + AUDIO)
probe('flac_picture_after_comments.flac', b'fLaC' + streaminfo + vorbis + picture_last + AUDIO)
probe('flac_blocks_without_picture.flac', b'fLaC' + streaminfo + bytes([0x84]) + (20).to_bytes(3, 'big') + b'\0' * 20 + AUDIO)
probe('flac_not_flac.flac', b'RIFF' + AUDIO)


# ---- MP4 / M4A
def atom(kind, body):
    return (len(body) + 8).to_bytes(4, 'big') + kind + body


ftyp = atom(b'ftyp', b'M4A \0\0\0\0M4A isom')
mdat = atom(b'mdat', b'\0' * 500)
name_item = atom(b'\xa9nam', atom(b'data', b'\0\0\0\1\0\0\0\0Song'))
cover_item = atom(b'covr', atom(b'data', b'\0\0\0\x0d\0\0\0\0' + b'J' * 300))
hdlr = atom(b'hdlr', b'\0' * 24)


def moov(items):
    meta = atom(b'meta', b'\0\0\0\0' + hdlr + atom(b'ilst', b''.join(items)))
    return atom(b'moov', atom(b'udta', meta))


probe('m4a_cover.m4a', ftyp + moov([name_item, cover_item]) + mdat)
probe('m4a_cover_moov_last.m4a', ftyp + mdat + moov([cover_item]))
probe('m4a_no_cover.m4a', ftyp + moov([name_item]) + mdat)
probe('m4a_no_tags.m4a', ftyp + atom(b'moov', b'\0' * 40) + mdat)

# ---- Ogg Vorbis / Opus
probe('ogg_picture.opus', b'OggS' + b'\0' * 40 + b'vorbis\x03' + b'TITLE=x\0METADATA_BLOCK_PICTURE=AAAA' + b'\0' * 100)
probe('ogg_picture_lowercase.ogg', b'OggS' + b'\0' * 40 + b'metadata_block_picture=AAAA' + b'\0' * 100)
probe('ogg_no_picture.ogg', b'OggS' + b'\0' * 40 + b'TITLE=x\0ARTIST=y' + b'\0' * 100)

# ---- other formats and files that are not there
probe('wave.wav', b'RIFF' + AUDIO)
out['missing.mp3'] = probes.probe_file(os.path.join(tmp, 'does-not-exist.mp3'))

# ---- real files from ffmpeg
real = {'skipped': True}
if shutil.which('ffmpeg'):
    real = {}
    cover = os.path.join(tmp, 'cover.jpg')
    subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=300x300:d=1', '-frames:v', '1', cover], check=True)
    base = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1']

    def make(name, args, with_cover):
        path = os.path.join(tmp, name)
        cmd = base + (['-i', cover, '-map', '0', '-map', '1'] if with_cover else []) + args + [path]
        subprocess.run(cmd, check=True)
        real[name] = probes.probe_file(path)

    make('real_v23_no_cover.mp3', ['-c:a', 'libmp3lame', '-id3v2_version', '3', '-metadata', 'title=Plain'], False)
    make('real_v24_cover.mp3', ['-c:a', 'libmp3lame', '-c:v', 'mjpeg', '-id3v2_version', '4', '-metadata', 'title=Cover'], True)
    make('real_no_cover.flac', ['-c:a', 'flac'], False)
    make('real_cover.flac', ['-c:a', 'flac', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic'], True)
    make('real_no_cover.m4a', ['-c:a', 'aac'], False)
    make('real_cover.m4a', ['-c:a', 'aac', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic'], True)
    make('real_no_cover.opus', ['-c:a', 'libopus'], False)
out['real'] = real
shutil.rmtree(tmp, ignore_errors=True)
print(json.dumps(out))
