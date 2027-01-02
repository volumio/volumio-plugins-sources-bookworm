"""Scrolling track information: what to show and where it is in its pass.

No threads, timers or display here, so it can be tested on its own. The daemon calls
`step()` and draws what it gets back.
"""
import unicodedata
from typing import Dict, Optional, Tuple

SPEEDS = {'slow': 12, 'medium': 20, 'fast': 32}  # pixels per second
MODES = ('off', 'webradio', 'radio', 'all')
# what the radio plugin sends as the album when it has no song to name
RADIO_FILLERS = ('fm radio', 'hd radio')
SEPARATOR = ' / '
CHANGE_GAP_SECONDS = 2.0  # least rest between a pass and the next one for changed text
IDLE_SECONDS = 0.25

# letters and marks that do not decompose into ASCII
_PLAIN = str.maketrans({
    '‘': "'", '’': "'", '“': '"', '”': '"', '–': '-', '—': '-',
    'ß': 'ss', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE',
    'ø': 'o', 'Ø': 'O', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D',
})


def plain_text(value) -> str:
    """ASCII form of a metadata value, accents removed, spaces collapsed."""
    if value is None:
        return ''
    text = unicodedata.normalize('NFKD', str(value).translate(_PLAIN))
    text = text.encode('ascii', 'ignore').decode('ascii')
    text = ' '.join(text.split())
    return '' if text.lower() in ('undefined', 'null', 'none') else text


def compose(state: Dict) -> str:
    """Title, artist and album on one line, without blanks or repeats."""
    parts = []
    for key in ('title', 'artist', 'album'):
        text = plain_text(state.get(key))
        if key == 'album' and state.get('service') == 'rtlsdr_radio' and text.lower() in RADIO_FILLERS:
            continue
        if text and text.lower() not in (part.lower() for part in parts):
            parts.append(text)
    return SEPARATOR.join(parts)


def fit_to_font(text: str, glyphs) -> str:
    """The text in the characters a font has; a capitals-only font gets capitals."""
    if 'a' not in glyphs:
        text = text.upper()
    return ' '.join(''.join(ch for ch in text if ch in glyphs).split())


class Scroller:
    """One line passing right to left, a pause, and again."""

    def __init__(self):
        self.reset()

    def reset(self):
        self._text = None       # the text of the pass under way
        self._x = 0
        self._shown = None      # (identity, text) of the last pass started
        self._ended_at = None

    def step(self, now: float, identity: str, text: str, width_of, cols: int,
             speed: int, pause: float, may_start: bool) -> Tuple[Optional[Tuple[str, int]], float]:
        """Advance by one frame.

        identity names what is playing: when it changes, the new text starts at once. Text
        that changes under the same identity (radio) waits for the pass under way.
        may_start: whether a new pass may begin; one under way always finishes.
        Returns ((text, x) to draw, or None for nothing) and the seconds until the next call.
        """
        if self._shown is not None and identity != self._shown[0]:
            self.reset()
        if self._text is None:
            if not text or not may_start:
                return None, IDLE_SECONDS
            if self._ended_at is not None:
                changed = self._shown != (identity, text)
                rest = min(pause, CHANGE_GAP_SECONDS) if changed else pause
                left = self._ended_at + rest - now
                if left > 0:
                    return None, min(left, IDLE_SECONDS)
            self._text, self._x, self._shown = text, cols, (identity, text)
        self._x -= 1
        if self._x + width_of(self._text) <= 0:
            self._text, self._ended_at = None, now
            return None, 0.0 if pause <= 0 else IDLE_SECONDS
        return (self._text, self._x), 1.0 / speed
