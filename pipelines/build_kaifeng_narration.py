"""Render the English cut locally. See docs/kaifeng-story.md for inputs and rights.

Run from the repository root. Only the finished MP3 goes in public/.
"""

import argparse
import json
from pathlib import Path
import subprocess

import imageio_ffmpeg
from kokoro_onnx import Kokoro
import numpy as np
import onnxruntime as rt
import soundfile as sf

RATE = 24000
OUT = Path("public/beneath-kaifeng/narration-en.mp3")
WORK = Path("pipelines/tmp/kaifeng-narration")
READINGS = {
    "1471": "fourteen seventy-one",
    "1642": "sixteen forty-two",
    "1695": "sixteen ninety-five",
    "1855": "eighteen fifty-five",
    "1931": "nineteen thirty-one",
    "1938": "nineteen thirty-eight",
    "1947": "nineteen forty-seven",
    "2003": "two thousand three",
    "June 9": "June ninth",
}
# English approximations. Apply after phonemization, leaving captions untouched.
PHONES = {
    "kaɪfˈɛŋ": "kˈaɪfˌʌŋ",
    "tʃˈɛŋɡduː": "tʃˌʌŋdˈuː",
    "hˈɛnən": "hə nˈɑːn",
    "ʃˈændɑːŋ": "ʃˈɑːndˌʊŋ",
    "bˈoʊhaɪ": "bˌoʊhˈaɪ",
    "wˈuːhæn": "wuːhˈɑːn",
    "zˈaɪ kˈaɪənmˌaʊ": "ʃjˈɛ tʃjˈɛnmˌaʊ",
    "hˈæŋkuː": "hˈɑːnkˌoʊ",
    "tʃjˈæŋ kˈaɪʃˈɛk": "tʃjˈɑːŋ kˈaɪ ʃˈɛk",
    "hjˈuːeɪjˌuːɐŋkˌuː": "hwˌɑː jwˈɛnkˌoʊ",
}


def script():
    code = ("import {chapters} from './src/specials/beneath-kaifeng/story.ts';"
            "console.log(JSON.stringify(chapters))")
    return json.loads(subprocess.check_output(["node", "--input-type=module", "-e", code]))


def render(chapters, models):
    options = rt.SessionOptions()
    options.intra_op_num_threads = 3
    session = rt.InferenceSession(str(models / "kokoro-v1.0.onnx"), options)
    model = Kokoro.from_session(session, str(models / "voices-v1.0.bin"))
    voice = .57 * model.voices["am_michael"] + .43 * model.voices["am_onyx"]
    for i, cue in enumerate(c for chapter in chapters for c in chapter["cues"]):
        text = cue["text"]
        for key, replacement in READINGS.items():
            text = text.replace(key, replacement)
        phones = model.tokenizer.phonemize(text, "en-us")
        for key, replacement in PHONES.items():
            phones = phones.replace(key, replacement)
        audio, rate = model.create(phones, voice, .91, is_phonemes=True)
        print(i, round(len(audio) / rate, 3), phones, flush=True)
        sf.write(WORK / f"{i}.wav", audio, rate, subtype="FLOAT")


def mix(chapters, directory):
    track = np.zeros(round(RATE * sum(c["duration"] for c in chapters)))
    start = i = 0
    for chapter in chapters:
        cues = chapter["cues"]
        for cue, following in zip(cues, cues[1:] + [{"offset": chapter["duration"]}]):
            samples, rate = sf.read(directory / f"{i}.wav")
            if rate != RATE or samples.ndim != 1:
                raise ValueError(f"Expected mono {RATE} Hz in take {i}")
            # Leave speech at its natural speed. Reject cuts without room to breathe.
            pos = round((start + cue["offset"] + .26) * rate)
            end = round((start + following["offset"]) * rate)
            if pos + len(samples) > end - .2 * rate:
                raise ValueError(f"Extend the window for take {i}")
            gain = min(.09 / np.sqrt(np.mean(samples**2)), .81 / abs(samples).max())
            track[pos:pos + len(samples)] = samples * gain
            i += 1
        start += chapter["duration"]
    master = WORK / "master.wav"
    sf.write(master, track, RATE, subtype="PCM_24")
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-y",
                    "-i", master, "-b:a", "80k", OUT], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--models", type=Path, help="Kokoro ONNX and voice bank directory")
    inputs.add_argument("--takes", type=Path, help="Remix existing numbered WAVs")
    args = parser.parse_args()
    WORK.mkdir(parents=True, exist_ok=True)
    chapters = script()
    if args.models:
        render(chapters, args.models)
    mix(chapters, args.takes or WORK)
