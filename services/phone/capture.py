"""Measure single-turn, calibrated stereo PCM captures locally, without uploading audio."""
import argparse
import audioop
import collections
import json
import wave
from pathlib import Path

from benchmark import distribution


def boundaries(path, threshold):
    """First and last sustained signal, in 10 ms frames. Ignore transients shorter than 30 ms."""
    with wave.open(str(path), "rb") as wav:
        rate = wav.getframerate()
        if (wav.getnchannels() != 2 or wav.getsampwidth() != 2 or rate not in (8000, 16000, 24000, 44100, 48000)
                or not 0 < wav.getnframes() <= 60 * rate):
            raise ValueError("Expected up to 60 seconds of uncompressed stereo 16-bit PCM")
        run = [0, 0]
        end = start = None
        window = rate // 100
        for frame in range(wav.getnframes() // window):
            packet = wav.readframes(window)
            if len(packet) != 4 * window:
                raise ValueError("Truncated audio")
            for channel in (0, 1):
                mono = audioop.tomono(packet, 2, 1 - channel, channel)
                run[channel] = run[channel] + 1 if audioop.rms(mono, 2) >= threshold else 0
                if run[channel] >= 3:
                    if channel == 0:
                        end = (frame + 1) * 10
                    elif start is None:
                        start = (frame - 2) * 10
        return end, start


def analyze(directory, records, threshold):
    if not isinstance(records, list) or not records or type(threshold) is not int or not 1 <= threshold <= 32767:
        raise ValueError("Supply captures and a calibrated threshold")
    paths, conditions = set(), set()
    root = directory.resolve()
    # Validate the entire manifest before decoding any audio.
    for row in records:
        if (not isinstance(row, dict) or row.get("consent") is not True or
                any(not isinstance(row.get(k), str) or not row[k].strip()
                    for k in ("consent_ref", "condition", "file"))):
            raise ValueError("Consent, reference and capture conditions are required")
        name = row["file"]
        path = root / name
        conditions.add(row["condition"])
        if (name != Path(name).name or path.suffix.lower() != ".wav" or path.is_symlink()
                or not path.is_file() or path in paths or len(conditions) != 1):
            raise ValueError("Use unique local WAV files under one condition")
        paths.add(path)
    failures = collections.Counter()
    samples = []
    for path in sorted(paths):
        end, start = boundaries(path, threshold)
        if end is None:
            failures["missing_caller"] += 1
        elif start is None:
            failures["missing_reply"] += 1
        elif end > start:
            failures["overlap"] += 1
        else:
            samples.append(start - end)
    return {"runs": len(paths), "measured": len(samples), "failures": dict(failures),
            "threshold_rms": threshold, "resolution_ms": 10, "response_ms": distribution(samples)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--threshold", type=int, required=True, help="Calibrated 16-bit RMS floor")
    args = parser.parse_args()
    try:
        report = analyze(args.manifest.parent, json.loads(args.manifest.read_text(encoding="utf-8")), args.threshold)
    except (OSError, EOFError, ValueError, wave.Error):
        parser.error("Check consent, conditions, file names, stereo PCM format and threshold.")
    print(json.dumps(report, indent=2))
