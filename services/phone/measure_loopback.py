"""Time synthetic phone turns up to the output stream. No carrier, speaker or real Brain."""
import argparse
import asyncio
import audioop
import base64
import io
import json
import wave

from aiohttp import ClientSession

from benchmark import distribution
from bridge import resample
from test_bridge import BridgeTests, loopback

# This deliberately uses the disposable test conversation and never the configured call service.
PROMPTS = {
    "en": ("How much does the bus cost?", "bus", "The bus costs six lakhs."),
    "te": ("బస్సు ధర ఆరు లక్షల రూపాయలు.", "బస్సు", "ధన్యవాదాలు."),
}


def signal_times(packet, start):
    """10 ms bins at 8 kHz. Ignore isolated clicks shorter than three bins."""
    pcm = audioop.ulaw2lin(packet, 2)
    for offset in range(0, len(pcm) - 159, 160):
        yield start + offset / 16000, audioop.rms(pcm[offset:offset + 160], 2) >= 500


async def send_paced(harness, ws, speech):
    now = asyncio.get_running_loop().time
    start = now()
    end = None
    run = 0
    padded = speech + b"\xff" * (8000 + (-len(speech) % 160))
    for i in range(0, len(padded), 160):
        packet = padded[i:i+160]
        # Submit each 20 ms chunk when its last sample would be available.
        await asyncio.sleep(max(0, start + (i + 160) / 8000 - now()))
        for t, loud in signal_times(packet, now() - 0.020):
            run = run + 1 if loud else 0
            if run >= 3:
                end = t + 0.010
        await harness.send_audio(ws, packet)
    return end


async def receive(ws, expected):
    first = None
    run = 0
    cursor = 0
    while True:
        event = await ws.receive_json()
        if event["event"] == "mark":
            await ws.send_json(event)
            if event["mark"]["name"] != f"turn-{expected}":
                raise ValueError("Unexpected reply or repeat request")
            return first
        if event["event"] != "media":
            raise ValueError("Playback interrupted")
        data = base64.b64decode(event["media"]["payload"], validate=True)
        cursor = max(cursor, asyncio.get_running_loop().time())
        for t, loud in signal_times(data, cursor):
            run = run + 1 if loud else 0
            if run == 3 and first is None:
                first = t - 0.020
        cursor += len(data) / 8000


async def run(harness, language, count):
    te = language == "te"
    asr = loopback("PHONE_TEST_TELUGU_ASR_PORT" if te else "PHONE_TEST_WHISPER_PORT",
                   8081 if te else 8080, "/inference")
    tts = loopback("PHONE_TEST_TELUGU_PIPER_PORT" if te else "PHONE_TEST_PIPER_PORT",
                   5001 if te else 5000, "/")
    prompt, keyword, harness.answer = PROMPTS[language]
    async with ClientSession() as http:
        async with http.post(tts, json={"text": prompt, "noise_scale": 0, "noise_w_scale": 0},
                             allow_redirects=False, timeout=30) as response:
            response.raise_for_status()
            with wave.open(io.BytesIO(await response.read())) as wav:
                pcm = resample(wav.readframes(wav.getnframes()), wav.getframerate(), 8000)
                speech = audioop.lin2ulaw(pcm, 2)
    client = await harness.make_client(asr, tts, tts if te else None, language if te else None)
    measured = []
    hits = 0
    failures = {}
    for _ in range(count):
        try:
            async with asyncio.timeout(35):
                ws = await harness.connect(client, encoding="audio/x-mulaw")
                try:
                    await harness.playback(ws, 0)
                    async with asyncio.TaskGroup() as group:
                        sender = group.create_task(send_paced(harness, ws, speech))
                        receiver = group.create_task(receive(ws, 1))
                    end, first = sender.result(), receiver.result()
                    if first is None or end is None or first < end:
                        raise ValueError("Missing signal or overlapping output")
                    measured.append(round(1000*(first-end), 1))
                    hits += int(keyword in harness.turns[-1].get("text", "").lower())
                finally:
                    await ws.close()
        except Exception as exc:
            name = type(exc).__name__
            failures[name] = failures.get(name, 0) + 1
    return {"language": language, "runs": count, "measured": len(measured),
            "failures": failures, "keyword_hits": hits, "stream_response_ms": distribution(measured)}


class Measurement(BridgeTests):
    async def measure(self):
        self.summary = await run(self, self.language, self.repetitions)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("language", choices=PROMPTS)
    parser.add_argument("--runs", type=int, default=10, choices=range(1, 101), metavar="1..100")
    args = parser.parse_args()
    case = Measurement("measure")
    case.language, case.repetitions = args.language, args.runs
    result = case.run()
    if not result.wasSuccessful():
        raise SystemExit("Cannot run local measurements. Check the speech engines and fixture services.")
    print(json.dumps(case.summary, indent=2))
    if case.summary["failures"] or case.summary["keyword_hits"] != args.runs:
        raise SystemExit(1)
