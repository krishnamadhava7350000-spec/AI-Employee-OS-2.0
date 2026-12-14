"""Offline audio-path and consented review measurements. Never send audio to a provider."""
import argparse
import audioop
import json
import math
import random
import statistics
import struct
from pathlib import Path

from bridge import Utterances
from score_fleurs import distance, tokens


def distribution(values):
    if not values:
        return {"mean": None, "p50": None, "p95": None}
    ordered = sorted(values)
    return {"mean": round(statistics.mean(ordered), 2),
            "p50": ordered[math.ceil(.5 * len(values)) - 1],
            "p95": ordered[math.ceil(.95 * len(values)) - 1]}


def simulate():
    """Virtual time to VAD boundaries, excluding speech engines and speaker hardware."""
    reports = {}
    for name, noise, jitter, loss in [
            ("interrupt", 0, 0, 0), ("noise", 400, 0, 0), ("degraded", 250, 80, .15)]:
        detected, finalized = [], []
        for seed in range(40):
            rng = random.Random(seed)
            detector = Utterances(8000)
            last = 0
            first, end = None, None
            for i in range(70):
                # 400 ms of voiced 20 ms frames, followed by one second of silence.
                tone = 5000 if i < 20 else 0
                frame = struct.pack("<160h", *(int(tone * math.sin(2 * math.pi * n / 16)) +
                                               rng.randint(-noise, noise) for n in range(160)))
                if rng.random() < loss:
                    frame = bytes(320)
                packet = audioop.ulaw2lin(audioop.lin2ulaw(frame, 2), 2)
                last = max(last, 20 * (i + 1) + rng.randint(0, jitter))
                for label, _ in detector.feed(packet):
                    if label == "speech" and first is None:
                        first = last
                    if label == "utterance":
                        end = last
            if first is not None and end is not None:
                detected.append(first)
                finalized.append(end - 400)
        reports[name] = {"runs": 40, "failures": 40 - len(detected),
                         "interruption_ms": distribution(detected),
                         "end_to_segment_ms": distribution(finalized)}
    return reports


def evaluate(records):
    """One report per language and adapter. Never include transcripts in output."""
    grouped = {}
    for row in records:
        if row.get("consent") is not True or row.get("native_review") is not True:
            raise ValueError("Each recording needs consent and a native review.")
        lang, adapter = row["locale"], row["adapter"]
        if not all(isinstance(x, str) and x and len(x) < 50 for x in [lang, adapter]):
            raise ValueError("Missing locale or adapter")
        expected, actual = tokens(row["reference"]), tokens(row["transcript"])
        ratings = [row[k] for k in ("clarity", "voice_consistency")]
        latency = row["first_audible_ms"] - row["end_of_speech_ms"]
        if (not expected or not math.isfinite(latency) or latency < 0 or
                any(type(v) is not int or not 1 <= v <= 5 for v in ratings)
                or type(row["task_success"]) is not bool):
            raise ValueError("Incomplete timing, ratings or task result")
        entities = row["entities"]
        if not isinstance(entities, list) or any(not tokens(e) for e in entities):
            raise ValueError("Entity list required")
        bucket = grouped.setdefault((lang, adapter), dict(words=0, errors=0, entities=0, hits=0,
                                    clarity=[], consistency=[], latency=[], outcomes=[]))
        bucket["words"] += len(expected)
        bucket["errors"] += distance(expected, actual)
        for entity in entities:
            phrase = tokens(entity)
            if not any(expected[i:i+len(phrase)] == phrase for i in range(len(expected))):
                raise ValueError("Entity absent from reference")
            bucket["entities"] += 1
            bucket["hits"] += int(any(actual[i:i+len(phrase)] == phrase for i in range(len(actual))))
        bucket["clarity"].append(ratings[0])
        bucket["consistency"].append(ratings[1])
        bucket["outcomes"].append(row["task_success"])
        bucket["latency"].append(latency)
    return [{"locale": lang, "adapter": adapter, "samples": len(b["latency"]),
             "wer": b["errors"]/b["words"], "entity_accuracy": b["hits"]/b["entities"] if b["entities"] else None,
             "task_success": statistics.mean(b["outcomes"]), "clarity": statistics.mean(b["clarity"]),
             "voice_consistency": statistics.mean(b["consistency"]), "response_ms": distribution(b["latency"])}
            for (lang, adapter), b in grouped.items()]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reviews", type=Path)
    args = parser.parse_args()
    print(json.dumps(evaluate(json.loads(args.reviews.read_text())) if args.reviews else simulate(), indent=2))
