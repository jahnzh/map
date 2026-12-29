"""Remix the selected Sound takes. See docs/kaifeng-story.md for provenance."""

import argparse
from hashlib import sha256
import os
from pathlib import Path
import subprocess

OUT = Path("public/beneath-kaifeng/narration-en.mp3")
WORK = Path("pipelines/tmp/kaifeng-narration")
FFMPEG = os.getenv("FFMPEG", "ffmpeg")

# Original 48 kHz WAVs. Gain in dB, then retained intervals in seconds.
# Edits inside F, H and G remove room tone only, leaving the breaths intact.
TAKES = [
    ("F", "780b51f963d1fedd0704a5c34aa091272eef79305c8d429546d765ae06a5a0f0",
     8.7, [(0.10, 33.30), (33.75, 42.96), (43.81, 52.27), (52.69, 70.06)]),
    ("H", "6f4ebf0e1d32ed2cc913635fcd2152a1522e0a6d49360da702d8cf8ed6273564",
     9.4, [(0, 7.89), (9.56, 36.34), (37.08, 83.15)]),
    ("E", "ae6d644a1bce7d742bd078e4750773e3b2535a1218b0c644066bd1d2db5af64d",
     7.8, [(0.20, 70.25)]),
    ("G", "998a2d29338c82a0051663c19376201aa035c742b4bfbaad2c647f9b19d5a12e",
     7.8, [(0, 58.65), (59.18, 81.50)]),
]


def mix(directory):
    track = bytearray()
    for name, digest, gain, intervals in TAKES:
        path = directory / f"{name}.wav"
        if sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Different performance in {path}. Recheck edit points and captions.")
        for start, end in intervals:
            seconds = round(end - start, 2)
            filters = (f"volume={gain}dB,afade=in:d=0.008,"
                       f"afade=out:st={seconds - .008:.3f}:d=0.008")
            track.extend(subprocess.check_output([
                FFMPEG, "-v", "error", "-ss", str(start), "-i", str(path),
                "-t", str(seconds), "-af", filters, "-ac", "1", "-f", "f32le", "-",
            ]))
    if len(track) != 300 * 48000 * 4:
        raise ValueError("Unexpected master length")
    subprocess.run([
        FFMPEG, "-v", "error", "-y", "-f", "f32le", "-ar", "48000", "-ac", "1", "-i", "-",
        "-af", "highpass=f=55,afade=out:st=299.2:d=0.55,alimiter=limit=0.76:level=false:latency=true",
        "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "80k", str(OUT),
    ], input=track, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--takes", type=Path, default=WORK)
    mix(parser.parse_args().takes)
