"""Serve a local Telugu IndicConformer model over the speech bridge's HTTP contract."""

import asyncio
import io
import os
import wave

import numpy as np
import sherpa_onnx
from aiohttp import web

SAMPLE_RATE = 16000
MAX_FRAMES = SAMPLE_RATE * 20


def application(recognizer):
    queue = asyncio.Lock()
    app = web.Application(client_max_size=MAX_FRAMES * 2 + 16384)

    def decode(samples):
        stream = recognizer.create_stream()
        stream.accept_waveform(SAMPLE_RATE, samples)
        recognizer.decode_stream(stream)
        text = stream.result.text.strip()
        if len(text) > 2000:
            raise ValueError("Transcript exceeds the response limit.")
        return text

    async def transcribe(request):
        if request.content_type != "multipart/form-data":
            raise web.HTTPUnsupportedMediaType()
        try:
            parts = await request.multipart()
            fields = {}
            async for part in parts:
                if part.name not in ("file", "language", "response_format") or part.name in fields:
                    raise ValueError("Unexpected multipart field.")
                limit = MAX_FRAMES * 2 + 4096 if part.name == "file" else 32
                content = bytearray()
                while chunk := await part.read_chunk():
                    content.extend(chunk)
                    if len(content) > limit:
                        raise web.HTTPRequestEntityTooLarge(max_size=limit, actual_size=len(content))
                fields[part.name] = content
            audio = fields.get("file")
            if fields.get("language") not in (None, b"te") or not audio:
                raise ValueError("Expected a Telugu WAV file.")
        except (AssertionError, ValueError) as error:
            raise web.HTTPBadRequest(text="Supply a Telugu WAV file.") from error
        try:
            with wave.open(io.BytesIO(audio), "rb") as recording:
                if (recording.getframerate(), recording.getnchannels(), recording.getsampwidth()) != (SAMPLE_RATE, 1, 2):
                    raise ValueError("Unexpected audio format.")
                frames = recording.getnframes()
                if not 0 < frames <= MAX_FRAMES:
                    raise ValueError("Unexpected audio length.")
                pcm = recording.readframes(frames)
                if len(pcm) != frames * 2:
                    raise ValueError("Incomplete audio.")
        except (wave.Error, EOFError, ValueError) as error:
            raise web.HTTPBadRequest(text="Expected up to 20 seconds of mono 16 kHz, 16-bit PCM WAV.") from error

        samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
        async with queue:
            # Keep the lock until native inference returns, even if the client disconnects.
            text = await asyncio.to_thread(decode, samples)
        return web.json_response({"text": text})

    app.router.add_post("/inference", transcribe)
    return app


if __name__ == "__main__":
    recognizer = sherpa_onnx.OfflineRecognizer.from_nemo_ctc(
        model=os.environ["PHONE_TELUGU_MODEL_PATH"],
        tokens=os.environ["PHONE_TELUGU_TOKENS_PATH"],
        num_threads=3,
        decoding_method="greedy_search",
    )
    web.run_app(application(recognizer), host="127.0.0.1",
                port=int(os.getenv("PHONE_TELUGU_ASR_PORT", "8081")), access_log=None,
                handler_cancellation=False)
