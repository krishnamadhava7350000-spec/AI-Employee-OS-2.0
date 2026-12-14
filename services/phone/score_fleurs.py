"""Compare local whisper.cpp output with FLEURS references through the phone audio path."""
import argparse
import asyncio
import audioop
import csv
import json
import subprocess
import tarfile
import unicodedata
from pathlib import Path
from types import SimpleNamespace

from aiohttp import ClientSession, ClientTimeout

from bridge import Speech, Utterances


def tokens(text):
    text = unicodedata.normalize("NFC", text.casefold())
    return "".join(c for c in text if c.isspace() or unicodedata.category(c)[0] in "LMN").split()


def distance(ref, hyp):
    row = list(range(len(hyp) + 1))
    for i, word in enumerate(ref, 1):
        next_row = [i]
        for j, candidate in enumerate(hyp, 1):
            next_row.append(min(row[j] + 1, next_row[-1] + 1, row[j - 1] + (word != candidate)))
        row = next_row
    return row[-1]


async def score(args):
    chosen = {}
    seen = set()
    with args.tsv.open(encoding="utf-8") as source:
        for row in csv.reader(source, delimiter="\t", quoting=csv.QUOTE_NONE):
            if row[0] not in seen:
                chosen[row[1]] = row[3]
                seen.add(row[0])
            if len(chosen) == args.count:
                break
    if len(chosen) != args.count:
        raise ValueError("Too few distinct prompts in the manifest.")
    results = []
    async with ClientSession(timeout=ClientTimeout(total=150)) as http:
        speech = Speech(http, SimpleNamespace(recognition_language=None, backup_whisper=None, whisper_url=f"http://127.0.0.1:{args.port}/inference"))
        with tarfile.open(args.archive, "r|gz") as archive:
            for entry in archive:
                filename = Path(entry.name).name
                if not entry.isfile() or filename not in chosen:
                    continue
                if entry.size > 16_000_000:
                    raise ValueError("Unexpectedly large reference recording.")
                pcm = subprocess.run(
                    ["ffmpeg", "-loglevel", "error", "-f", "wav", "-i", "pipe:0", "-ac", "1",
                     "-ar", "8000", "-f", "s16le", "pipe:1"],
                    input=archive.extractfile(entry).read(), capture_output=True, check=True, timeout=20,
                ).stdout
                decoded = audioop.ulaw2lin(audioop.lin2ulaw(pcm, 2), 2)
                capture = Utterances(8000)
                utterances = []
                padded = decoded + bytes(12800)
                for offset in range(0, len(padded), 1600):
                    for kind, samples in capture.feed(padded[offset:offset + 1600]):
                        if kind == "utterance":
                            utterances.append(await speech.transcribe(samples, 8000))
                actual = " ".join(utterances)
                ref = tokens(chosen.pop(filename))
                result = {"file": filename, "reference": " ".join(ref), "transcript": actual,
                          "word_edits": distance(ref, tokens(actual)), "words": len(ref),
                          "utterances": len(utterances)}
                results.append(result)
                print(json.dumps(result, ensure_ascii=False), flush=True)
                if not chosen:
                    break
    if chosen:
        raise ValueError("Missing recordings in the archive.")
    edits, words = sum(r["word_edits"] for r in results), sum(r["words"] for r in results)
    print(json.dumps({"recordings": len(results), "word_edits": edits, "reference_words": words,
                      "wer_percent": round(100 * edits / words, 1),
                      "empty_transcripts": sum(not r["transcript"] for r in results)}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tsv", type=Path)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--count", default=8, type=int)
    parser.add_argument("--port", default=8080, type=int)
    args = parser.parse_args()
    if args.count < 1 or not 1 <= args.port <= 65535:
        parser.error("Supply a positive sample size and a valid loopback port.")
    asyncio.run(score(args))
