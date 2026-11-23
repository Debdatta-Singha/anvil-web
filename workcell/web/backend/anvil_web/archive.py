"""Episodes off the box in one download: a tar of the episodes picked, laid out as the episodes root lays them out, so
the archive unpacked is a data root `anvil.sessions` and the LeRobot export read as they read the box's.

Each file is opened as its turn comes and its header written from what was opened, so an episode compressed while the
download runs goes out whole, as it was when it was opened, and only one file is open at a time.
"""

import os
import tarfile
from collections.abc import Collection, Iterator
from pathlib import Path

from anvil.recorder import layout_path

# A tar is written in blocks of this, and ends in two empty ones.
BLOCK_BYTES = 512
# How much of a file is read and sent at a time: an episode is gigabytes, and none is held whole.
CHUNK_BYTES = 1 << 20
# What every session says about its episodes, beside them.
SESSION_FILE = "session.json"


def files(episodes: Collection[Path]) -> list[Path]:
    """What the archive of `episodes` holds, in order: each session's `session.json` once, before its first episode, and
    each episode followed by its layout, the ones not there left out."""
    listed: list[Path] = []
    for episode in sorted(episodes):
        about = episode.parent / SESSION_FILE
        if about not in listed and about.is_file():
            listed.append(about)
        listed.append(episode)
        if (layout := layout_path(episode=episode)).is_file():
            listed.append(layout)
    return listed


def stream(root: Path, paths: list[Path]) -> Iterator[bytes]:
    """The tar of `paths`, each named by where it is under `root`, a chunk at a time, leaving out one deleted before its
    turn."""
    for path in paths:
        try:
            file = path.open("rb")
        except FileNotFoundError:
            continue
        with file:
            info = tarfile.TarInfo(name=path.relative_to(root).as_posix())
            stat = os.fstat(file.fileno())
            info.size, info.mtime, info.mode = stat.st_size, int(stat.st_mtime), 0o644
            yield info.tobuf(format=tarfile.PAX_FORMAT)
            left = info.size
            while left:
                chunk = file.read(min(CHUNK_BYTES, left))
                if not chunk:
                    message = f"{path} got shorter while it was being sent; download it again"
                    raise OSError(message)
                left -= len(chunk)
                yield chunk
            if pad := -info.size % BLOCK_BYTES:
                yield bytes(pad)
    yield bytes(2 * BLOCK_BYTES)
