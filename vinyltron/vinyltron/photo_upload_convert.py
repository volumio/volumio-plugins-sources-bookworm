#!/usr/bin/env python3
import argparse
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, UnidentifiedImageError

# A Raspberry Pi 3B has under 1 GB for Volumio, the daemon and this converter together. A photo
# that has to be decoded in full takes about 13 bytes a pixel at its peak, so the pixel limit
# is what keeps a big upload from making the system kill something. JPEGs are decoded at a
# fraction of their size and may be larger. The photo manager passes its configured limit in
# VINYLTRON_MAX_MEGAPIXELS (see [photo_manager] in config.toml).
DEFAULT_MAX_MEGAPIXELS = 24
JPEG_SIZE_FACTOR = 4
# Whatever a photo turns out to need, the converter (and heif-convert under it) may not map
# more memory than this: it then fails with an error instead of the system killing Volumio.
MEMORY_CEILING_MB = 600
# A Pi 3B takes about 30 s for a 12-megapixel HEIC and 60 s for a 24-megapixel one. Less than
# the photo manager allows the whole conversion (CONVERSION_TIMEOUT_MS in plugin/index.js).
HEIF_TIMEOUT = 150
JPEG_FORMATS = ('JPEG', 'MPO')  # MPO is how some phones' JPEGs open
READ_FORMATS = ('JPEG', 'PNG', 'GIF', 'BMP', 'WEBP', 'TIFF')  # an MPO opens as a JPEG


class ImageTooLarge(ValueError):
    """A photo with more pixels than this player can safely handle."""


def max_pixels():
    try:
        megapixels = float(os.environ.get('VINYLTRON_MAX_MEGAPIXELS', ''))
    except ValueError:
        megapixels = DEFAULT_MAX_MEGAPIXELS
    return int(max(1.0, megapixels) * 1_000_000)


def limit_memory():
    """Cap this process and its children. Only the command-line entry points call it."""
    try:
        import resource
        ceiling = MEMORY_CEILING_MB * 1024 * 1024
        _, hard = resource.getrlimit(resource.RLIMIT_AS)
        if hard != resource.RLIM_INFINITY:
            ceiling = min(ceiling, hard)
        resource.setrlimit(resource.RLIMIT_AS, (ceiling, hard))
    except (ImportError, OSError, ValueError):
        pass  # not every system allows it (macOS); the pixel limit still applies


def check_size(pixels, limit):
    if pixels > limit:
        raise ImageTooLarge('this photo is %.0f megapixels; the limit is %.0f (see [photo_manager] max_megapixels)'
                            % (pixels / 1e6, limit / 1e6))


def prepare_decoding(img):
    """Refuse a photo that is too big before any of it is decoded; decode JPEGs small.

    A JPEG is normally decoded at 1/2, 1/4 or 1/8 of its size, so it may have more pixels than
    other photos. That does not hold for a progressive JPEG, which needs its full size in
    memory, nor for a very long, thin one, which cannot be reduced: what will really be
    decoded is checked again.
    """
    small_decode = img.format in JPEG_FORMATS and not (
        img.info.get('progressive') or img.info.get('progression'))
    check_size(img.size[0] * img.size[1], max_pixels() * (JPEG_SIZE_FACTOR if small_decode else 1))
    img.original_size = img.size
    if small_decode:
        img.draft('RGB', (512, 512))  # never below 512 px on either side
        check_size(img.size[0] * img.size[1], max_pixels())


def heif_pixels(path):
    """The largest picture a HEIC file declares, read from its headers without decoding it."""
    data = Path(path).read_bytes()
    largest, at = 0, data.find(b'ispe', 4)
    while at != -1:
        if at + 16 <= len(data):
            length, _, version, width, height = struct.unpack('>I4sIII', data[at - 4:at + 16])
            # The name also turns up by chance in the compressed picture. A real size box has
            # a small length before it (20, or a little more if padded) and zeros after it.
            if 20 <= length <= 255 and version == 0:
                largest = max(largest, width * height)
        at = data.find(b'ispe', at + 4)
    return largest


_UPRIGHT = {2: Image.FLIP_LEFT_RIGHT, 3: Image.ROTATE_180, 4: Image.FLIP_TOP_BOTTOM,
            5: Image.TRANSPOSE, 6: Image.ROTATE_270, 7: Image.TRANSVERSE, 8: Image.ROTATE_90}


def upright_square(img, target=64):
    """The photo turned upright, cropped square and reduced well below its size, as RGB.

    Shrinks before anything else, so a big photo is never copied whole several times over.
    Needs the photo's own EXIF (for its orientation), so call it on the opened image.
    """
    orientation = img.getexif().get(0x0112, 1)
    if img.mode not in ('RGB', 'L'):
        img = img.convert('RGB')
    width, height = img.size
    side = min(width, height)
    if side <= 0:
        raise ValueError("image has invalid dimensions")
    box = ((width - side) // 2, (height - side) // 2)
    box += (box[0] + side, box[1] + side)
    factor = side // (target * 8)  # keeps at least 8x the final size
    img = img.reduce(factor, box=box) if factor > 1 else img.crop(box)
    if orientation in _UPRIGHT:
        img = img.transpose(_UPRIGHT[orientation])
    return img.convert('RGB')


def safe_stem(name):
    stem = Path(name or "photo").stem.lower()
    stem = re.sub(r"[^a-z0-9_-]+", "-", stem).strip("-_")
    return stem or "photo"


def unique_destination(destination, source_name, digest):
    base = "%s-%s" % (safe_stem(source_name), digest[:8])
    path = destination / ("%s.png" % base)
    if not path.exists():
        return path

    for index in range(2, 1000):
        candidate = destination / ("%s-%d.png" % (base, index))
        if not candidate.exists():
            return candidate
    raise RuntimeError("could not allocate unique destination filename")


def open_source_image(source, source_name):
    try:
        img = Image.open(source, formats=READ_FORMATS)
        try:
            prepare_decoding(img)
            img.load()
        except Exception:
            img.close()
            raise
        return img
    except UnidentifiedImageError:
        suffix = Path(source_name or source.name).suffix.lower()
        if suffix not in (".heic", ".heif"):
            raise
        return open_heic_with_heif_convert(source)


def open_heic_with_heif_convert(source):
    heif_convert = shutil.which("heif-convert")
    if not heif_convert:
        raise RuntimeError(
            "HEIC/HEIF photos require heif-convert (apt install libheif-examples)"
        )

    check_size(heif_pixels(source), max_pixels())
    # Beside the upload, so that whoever cleans up the upload also removes these.
    beside = str(Path(source).parent) if os.access(Path(source).parent, os.W_OK) else None
    with tempfile.TemporaryDirectory(prefix="vinyltron-heic-", dir=beside) as tmp:
        converted = Path(tmp) / "converted.png"
        result = subprocess.run(
            [heif_convert, str(source), str(converted)],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            timeout=HEIF_TIMEOUT,
        )
        if result.returncode != 0:
            raise RuntimeError(
                "heif-convert failed (exit %d): %s"
                % (result.returncode, result.stderr.decode("utf-8", "replace").strip())
            )

        # heif-convert appends "-1", "-2", ... to the output stem for
        # multi-image containers (e.g. iPhone "Live Photo" HEIC files with an
        # embedded thumbnail). Prefer the plain name, else the first numbered one.
        if not converted.exists():
            numbered = sorted(converted.parent.glob(converted.stem + "-*" + converted.suffix))
            if not numbered:
                raise RuntimeError("heif-convert did not produce an output file")
            converted = numbered[0]

        with Image.open(converted) as img:
            prepare_decoding(img)
            img.load()
            copy = img.copy()
            copy.original_size = img.original_size
            return copy


def convert_image(source, destination, source_name, size):
    data = source.read_bytes()
    digest = hashlib.sha1(data).hexdigest()
    output = unique_destination(destination, source_name or source.name, digest)

    with open_source_image(source, source_name) as img:
        original_size = getattr(img, 'original_size', img.size)
        img = upright_square(img, size)
        img = img.resize((size, size), Image.LANCZOS)
        destination.mkdir(parents=True, exist_ok=True)
        img.save(output, format="PNG", optimize=True)

    return {
        "filename": output.name,
        "path": str(output),
        "source_name": source_name or source.name,
        "source_size": list(original_size),
        "size": [size, size],
        "sha1": digest,
    }


def main():
    parser = argparse.ArgumentParser(description="Convert one uploaded Vinyltron idle photo.")
    parser.add_argument("source", help="Temporary uploaded source image")
    parser.add_argument("destination", help="Idle image destination folder")
    parser.add_argument("--source-name", default="", help="Original upload filename")
    parser.add_argument("--size", type=int, default=64, help="Output square size in pixels")
    args = parser.parse_args()
    limit_memory()

    if args.size <= 0:
        raise SystemExit("--size must be greater than zero")

    result = convert_image(
        Path(args.source).expanduser().resolve(),
        Path(args.destination).expanduser().resolve(),
        args.source_name,
        args.size,
    )
    print(json.dumps(result))


if __name__ == "__main__":
    main()
