# A stand-in for mutagen, only to check that libindex.py and tagtool.py work together (no real tag reading).
import os
class _Info:
    length = 1.0; bitrate = 128000; sample_rate = 44100; channels = 2
class _Audio:
    info = _Info()
    def __init__(self, path): self.tags = {'title': ['Title of ' + os.path.basename(path)], 'artist': ['Fake Artist']}
class FLAC(_Audio): pass
def File(path, easy=False):
    return FLAC(path)
