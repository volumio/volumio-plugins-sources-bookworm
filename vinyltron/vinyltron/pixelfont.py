"""Bitmap fonts: BDF loading, with no hardware dependencies."""
from typing import Dict, NamedTuple, Tuple


class Glyph(NamedTuple):
    rows: Tuple[int, ...]
    width: int
    height: int
    advance: int


class PixelFont(NamedTuple):
    name: str
    glyphs: Dict[str, Glyph]
    height: int
    trim_right: int = 1


def _load_bdf_font(path: str, name: str) -> PixelFont:
    glyphs = {}
    current = None
    in_bitmap = False
    bitmap = []
    font_ascent = None
    font_descent = None
    cap_height = None

    with open(path, 'r', encoding='ascii', errors='ignore') as f:
        for raw_line in f:
            line = raw_line.strip()
            if not line:
                continue
            parts = line.split()

            if parts[0] == 'FONT_ASCENT' and len(parts) > 1:
                font_ascent = int(parts[1])
            elif parts[0] == 'FONT_DESCENT' and len(parts) > 1:
                font_descent = int(parts[1])
            elif parts[0] == 'CAP_HEIGHT' and len(parts) > 1:
                cap_height = int(parts[1])
            elif parts[0] == 'STARTCHAR':
                current = {
                    'encoding': None,
                    'advance': 0,
                    'bbx': (0, 0, 0, 0),
                }
                bitmap = []
                in_bitmap = False
            elif current is not None and parts[0] == 'ENCODING' and len(parts) > 1:
                current['encoding'] = int(parts[1])
            elif current is not None and parts[0] == 'DWIDTH' and len(parts) > 1:
                current['advance'] = int(parts[1])
            elif current is not None and parts[0] == 'BBX' and len(parts) >= 5:
                current['bbx'] = tuple(int(part) for part in parts[1:5])
            elif current is not None and parts[0] == 'BITMAP':
                in_bitmap = True
            elif current is not None and parts[0] == 'ENDCHAR':
                encoding = current['encoding']
                if encoding is not None and 32 <= encoding <= 126:
                    glyph = _bdf_glyph(current, bitmap, font_ascent)
                    glyphs[chr(encoding)] = glyph
                current = None
                in_bitmap = False
            elif current is not None and in_bitmap:
                bitmap.append(line)

    if ' ' not in glyphs:
        glyphs[' '] = Glyph(rows=tuple(), width=0, height=0, advance=3)
    if not glyphs:
        raise ValueError("BDF font contains no ASCII glyphs")

    height_candidates = [glyph.height for glyph in glyphs.values()]
    if cap_height:
        height = max(cap_height, max(height_candidates))
    elif font_ascent is not None and font_descent is not None:
        height = font_ascent + font_descent
    else:
        height = max(height_candidates)
    return PixelFont(name=name, glyphs=glyphs, height=height, trim_right=1)


def _bdf_glyph(current, bitmap, font_ascent) -> Glyph:
    width, height, x_offset, y_offset = current['bbx']
    advance = current['advance'] or width + 1
    if width <= 0 or height <= 0:
        return Glyph(rows=tuple(), width=0, height=0, advance=max(1, advance))

    if font_ascent is None:
        top_padding = 0
        glyph_height = height
    else:
        top_padding = max(0, font_ascent - y_offset - height)
        glyph_height = max(height + top_padding, font_ascent)

    rows = [0] * glyph_height
    for src_y, hex_row in enumerate(bitmap[:height]):
        bits = int(hex_row, 16) if hex_row else 0
        total_bits = len(hex_row) * 4
        dst_y = top_padding + src_y
        row = 0
        for x in range(width):
            if bits & (1 << (total_bits - 1 - x)):
                dst_x = x + max(0, x_offset)
                if 0 <= dst_x < max(width + max(0, x_offset), advance):
                    row |= 1 << dst_x
        if 0 <= dst_y < len(rows):
            rows[dst_y] = row

    return Glyph(
        rows=tuple(rows),
        width=max(width + max(0, x_offset), advance),
        height=glyph_height,
        advance=max(1, advance),
    )
