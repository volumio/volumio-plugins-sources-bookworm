#!/usr/bin/env python3
"""Tag helper for the Media Tag Manager plugin.

Reads one JSON request on stdin and writes one JSON reply on stdout.
Operations: read, write, art.  Uses python3-mutagen (installed by install.sh).
"""
import base64
import json
import os
import sys

try:
    import mutagen
    from mutagen.easyid3 import EasyID3
    from mutagen.flac import FLAC, Picture
    from mutagen.id3 import APIC, COMM
    from mutagen.mp3 import MP3
    from mutagen.mp4 import MP4, MP4Cover
except ImportError as exc:  # pragma: no cover
    sys.stdout.write(json.dumps({"fatal": "python3-mutagen is not installed: %s" % exc}))
    sys.exit(0)

FIELDS = [
    "title", "artist", "album", "albumartist", "composer",
    "genre", "date", "tracknumber", "discnumber", "comment",
]
EDITABLE = {".mp3", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".mp4", ".m4b"}


# EasyID3 has no "comment" key out of the box: map it to the COMM frame.
def _comm_get(id3, key):
    return [t for frame in id3.getall("COMM") for t in frame.text]


def _comm_set(id3, key, value):
    id3.delall("COMM")
    id3.add(COMM(encoding=3, lang="eng", desc="", text=value))


def _comm_del(id3, key):
    id3.delall("COMM")


EasyID3.RegisterKey("comment", _comm_get, _comm_set, _comm_del)


def _text(value):
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return "; ".join(str(v) for v in value)
    return str(value)


def _get(tags, key):
    try:
        return _text(tags.get(key))
    except Exception:
        return ""


def _save(audio):
    if isinstance(audio, MP3):
        audio.save(v2_version=3)  # ID3v2.3 is the most widely understood
    else:
        audio.save()


# ---------------------------------------------------------------- read

def read_one(path):
    ext = os.path.splitext(path)[1].lower()
    out = {"path": path, "editable": ext in EDITABLE, "tags": {}, "info": {}}
    try:
        audio = mutagen.File(path, easy=True)
    except Exception as exc:
        out["error"] = str(exc)
        return out
    if audio is None:
        out["error"] = "unreadable"
        return out
    if audio.tags is not None:
        for field in FIELDS:
            value = _get(audio.tags, field)
            if value:
                out["tags"][field] = value
    info = getattr(audio, "info", None)
    for attr, name in (
        ("length", "length"), ("bitrate", "bitrate"), ("sample_rate", "sampleRate"),
        ("channels", "channels"), ("bits_per_sample", "bits"),
    ):
        value = getattr(info, attr, None)
        if value:
            out["info"][name] = round(value, 2) if isinstance(value, float) else value
    out["info"]["codec"] = type(audio).__name__
    return out


# ---------------------------------------------------------------- deep read (library index)

def read_deep(path):
    """Tags and audio info as in read_one, plus the embedded-cover and ID3 details of probes.py."""
    import probes
    info = read_one(path)
    info.update(probes.probe_file(path))
    return info


# ---------------------------------------------------------------- cover art

def get_art(path):
    audio = mutagen.File(path)
    if audio is None:
        return None
    if isinstance(audio, MP3) or (audio.tags is not None and hasattr(audio.tags, "getall")):
        frames = audio.tags.getall("APIC") if audio.tags is not None else []
        if frames:
            front = [f for f in frames if f.type == 3] or frames
            return {"mime": front[0].mime, "data": base64.b64encode(front[0].data).decode("ascii")}
    elif isinstance(audio, FLAC):
        if audio.pictures:
            front = [p for p in audio.pictures if p.type == 3] or audio.pictures
            return {"mime": front[0].mime, "data": base64.b64encode(front[0].data).decode("ascii")}
    elif isinstance(audio, MP4):
        covers = (audio.tags or {}).get("covr") or []
        if covers:
            mime = "image/png" if covers[0].imageformat == MP4Cover.FORMAT_PNG else "image/jpeg"
            return {"mime": mime, "data": base64.b64encode(bytes(covers[0])).decode("ascii")}
    return None


def set_art(path, art):
    audio = mutagen.File(path)
    if audio is None:
        raise ValueError("unsupported file")
    remove = bool(art.get("remove"))
    data = b"" if remove else base64.b64decode(art["data"])
    mime = art.get("mime", "image/jpeg")
    if isinstance(audio, MP3):
        if audio.tags is None:
            audio.add_tags()
        audio.tags.delall("APIC")
        if not remove:
            audio.tags.add(APIC(encoding=3, mime=mime, type=3, desc="Cover", data=data))
    elif isinstance(audio, FLAC):
        audio.clear_pictures()
        if not remove:
            pic = Picture()
            pic.type = 3
            pic.mime = mime
            pic.desc = "Cover"
            pic.data = data
            audio.add_picture(pic)
    elif isinstance(audio, MP4):
        if audio.tags is None:
            audio.add_tags()
        if remove:
            if "covr" in audio.tags:
                del audio.tags["covr"]
        else:
            fmt = MP4Cover.FORMAT_PNG if mime == "image/png" else MP4Cover.FORMAT_JPEG
            audio.tags["covr"] = [MP4Cover(data, imageformat=fmt)]
    else:
        raise ValueError("cover art is not supported for this format")
    _save(audio)


# ---------------------------------------------------------------- write

def write_one(item):
    path = item["path"]
    res = {"path": path, "ok": False, "before": {}, "warnings": []}
    try:
        changes = item.get("tags") or {}
        if changes:
            audio = mutagen.File(path, easy=True)
            if audio is None:
                raise ValueError("unsupported file")
            if audio.tags is None:
                audio.add_tags()
            tags = audio.tags
            touched = False
            for key, value in changes.items():
                if key not in FIELDS:
                    continue
                previous = _get(tags, key) or None
                try:
                    if value is None or value == "":
                        if key in tags:
                            del tags[key]
                    else:
                        tags[key] = [value]
                    res["before"][key] = previous
                    touched = True
                except Exception as exc:
                    res["warnings"].append("%s: %s" % (key, exc))
            if touched:
                _save(audio)
        art = item.get("art")
        if art:
            set_art(path, art)
        res["ok"] = True
    except Exception as exc:
        res["error"] = str(exc)
    return res


# ---------------------------------------------------------------- main

def main():
    request = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    op = request.get("op")
    if op == "read":
        reply = {"files": [read_one(p) for p in request.get("paths", [])]}
    elif op == "write":
        reply = {"results": [write_one(i) for i in request.get("items", [])]}
    elif op == "art":
        try:
            reply = {"art": get_art(request["path"])}
        except Exception as exc:
            reply = {"art": None, "error": str(exc)}
    else:
        reply = {"fatal": "unknown operation"}
    sys.stdout.buffer.write(json.dumps(reply, ensure_ascii=False).encode("utf-8"))


if __name__ == "__main__":
    main()
