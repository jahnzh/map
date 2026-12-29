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


def finishing_filters():
    # Film seconds, with each change in a natural gap. Keep the full breaths
    # and the original room tone. No gating or compression between words.
    def during(start, end, *filters):
        return [f"{effect}:enable='between(t,{start},{end})'" for effect in filters]

    return ",".join([
        "highpass=f=55",
        # Meet the firmer E entrance halfway from H's quieter excavation.
        *during(143.7, 148.91, "volume=0.65dB", "equalizer=f=510:t=q:w=1.1:g=0.9"),
        *during(149, 161.68, "equalizer=f=490:t=q:w=1:g=-2.4",
                "equalizer=f=192:t=q:w=0.85:g=2", "equalizer=f=3500:t=q:w=0.67:g=3"),
        *during(149, 150.35, "volume=-2.45dB"),
        *during(150.35, 152.7, "volume=-0.85dB"),
        *during(161.7, 170.3, "equalizer=f=500:t=q:w=1:g=-1",
                "equalizer=f=3100:t=q:w=0.67:g=1.6"),
        # Keep the intake before the Yangtze and the stress on “years”.
        *during(245.27, 249.14, "volume=-1.55dB"),
        *during(245.27, 263.99, "equalizer=f=185:t=q:w=1:g=1.35",
                "equalizer=f=2300:t=q:w=0.75:g=-0.85"),
        "afade=out:st=299.2:d=0.55",
        "alimiter=limit=0.76:level=false:latency=true",
    ])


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
        "-af", finishing_filters(),
        "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "80k", str(OUT),
    ], input=track, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--takes", type=Path, default=WORK)
    mix(parser.parse_args().takes)
