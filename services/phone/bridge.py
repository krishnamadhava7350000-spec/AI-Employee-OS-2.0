"""Receive an authenticated Exotel audio stream and return spoken Brain replies."""
import asyncio
import audioop
import base64
import hmac
import io
import json
import logging
import os
import re
import time
import unicodedata
import wave
from collections import deque
from dataclasses import dataclass
from urllib.parse import urlsplit

from aiohttp import ClientConnectionError, ClientSession, ClientTimeout, FormData, WSMsgType, web


@dataclass(frozen=True)
class Config:
    account: str
    line: str
    media_signing_key: str
    bridge_key: str
    turn_url: str
    whisper_url: str
    piper_url: str
    telugu_piper_url: str | None = None
    recognition_language: str | None = None
    backup_whisper: str | None = None
    backup_piper: str | None = None
    backup_telugu: str | None = None

    @classmethod
    def load(cls):
        config = cls(os.environ["EXOTEL_ACCOUNT_SID"], os.getenv("EXOTEL_INBOUND_EXOPHONE", ""),
                     os.environ["EXOTEL_MEDIA_SIGNING_KEY"], os.environ["PHONE_SPEECH_BRIDGE_KEY"],
                     os.getenv("PHONE_TURN_URL", "http://127.0.0.1:3000/api/phone/turn"),
                     os.getenv("PHONE_WHISPER_URL", "http://127.0.0.1:8080/inference"),
                     os.getenv("PHONE_PIPER_URL", "http://127.0.0.1:5000/"),
                     os.getenv("PHONE_TELUGU_PIPER_URL") or None,
                     os.getenv("PHONE_RECOGNITION_LANGUAGE") or None,
                     os.getenv("PHONE_BACKUP_WHISPER_URL") or None,
                     os.getenv("PHONE_BACKUP_PIPER_URL") or None,
                     os.getenv("PHONE_BACKUP_TELUGU_PIPER_URL") or None)
        if (not config.account or min(len(config.media_signing_key), len(config.bridge_key)) < 32
                or config.media_signing_key == config.bridge_key):
            raise ValueError("Set the line binding and two distinct bridge credentials.")
        if config.recognition_language and not re.fullmatch(r"auto|[a-z]{2,3}", config.recognition_language):
            raise ValueError("Use a Whisper language code or auto for recognition.")
        for url in (config.turn_url, config.whisper_url, config.piper_url, config.telugu_piper_url):
            if url is None:
                continue
            parts = urlsplit(url)
            local = parts.hostname in ("127.0.0.1", "::1", "localhost")
            if (not parts.hostname or parts.username or parts.password or parts.fragment or
                    not (parts.scheme == "https" or (local and parts.scheme == "http"))):
                raise ValueError("Use HTTPS or an HTTP loopback address for bridge services.")
        for backup in (config.backup_whisper, config.backup_piper, config.backup_telugu):
            if backup:
                parts = urlsplit(backup)
                if (parts.hostname not in ("127.0.0.1", "::1", "localhost") or parts.username or
                        parts.password or parts.fragment or parts.query or parts.scheme not in ("http", "https")):
                    raise ValueError("Only explicitly configured loopback speech backups are supported.")
        return config


def resample(pcm, source_rate, target_rate):
    if source_rate == target_rate:
        return pcm
    return audioop.ratecv(pcm, 2, 1, source_rate, target_rate, None)[0]


def wav_bytes(pcm, rate):
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes(pcm)
    return output.getvalue()


class SpeechOutage(ValueError):
    pass


async def bounded_body(response, limit):
    if 500 <= response.status < 600:
        raise SpeechOutage("Speech service unavailable.")
    if not 200 <= response.status < 300:
        raise ValueError(f"Speech dependency returned HTTP {response.status}.")
    data = bytearray()
    async for chunk in response.content.iter_chunked(16384):
        data.extend(chunk)
        if len(data) > limit:
            raise ValueError("Speech service response exceeded its size limit.")
    return bytes(data)


class Speech:
    def __init__(self, http, config):
        self.http = http
        self.config = config

    async def convert(self, stage, primary, backup, convert, *args):
        # Only stateless media conversion is replayable. Never resend a Brain
        # turn, hangup, payment or tool request on an ambiguous outcome.
        try:
            return await convert(primary, *args)
        except (SpeechOutage, ClientConnectionError, TimeoutError):
            if not backup or primary == backup:
                raise
            logging.warning("Speech %s primary unavailable. Trying local backup.", stage)
            result = await convert(backup, *args)
            logging.info("Speech %s local backup succeeded.", stage)
            return result

    async def transcribe(self, pcm, rate):
        return await self.convert("transcription", self.config.whisper_url,
                                  self.config.backup_whisper, self._transcribe, pcm, rate)

    async def _transcribe(self, url, pcm, rate):
        form = FormData()
        form.add_field("file", wav_bytes(resample(pcm, rate, 16000), 16000),
                       filename="turn.wav", content_type="audio/wav")
        form.add_field("response_format", "json")
        if self.config.recognition_language:
            form.add_field("language", self.config.recognition_language)
        async with self.http.post(url, data=form, allow_redirects=False) as response:
            text = json.loads(await bounded_body(response, 16384))["text"]
            if not isinstance(text, str) or len(text.strip()) > 2000:
                raise ValueError("Invalid transcription.")
            return text.strip()

    async def reply(self, leg, turn, text=None, outbound=False):
        body = {"legId": leg, "turn": turn}
        if outbound:
            body["direction"] = "outbound"
        if turn == 0 and self.config.recognition_language == "te" and self.config.telugu_piper_url:
            body["language"] = "te"
        if text is not None:
            body["text"] = text
        headers = {"Authorization": "Bearer " + self.config.bridge_key}
        async with self.http.post(self.config.turn_url, json=body, headers=headers,
                                  allow_redirects=False) as response:
            reply = json.loads(await bounded_body(response, 65536))
            if reply.get("turn") != turn or not isinstance(reply.get("text"), str) or not reply["text"].strip():
                raise ValueError("Invalid conversation reply.")
            return reply["text"], reply.get("endCall") is True

    async def hangup(self, leg):
        headers = {"Authorization": "Bearer " + self.config.bridge_key}
        async with self.http.post(self.config.turn_url, json={"legId": leg, "hangup": True}, headers=headers,
                                  allow_redirects=False) as response:
            await bounded_body(response, 4096)

    async def synthesize(self, text, rate):
        url = self.config.piper_url
        backup = self.config.backup_piper
        if self.config.telugu_piper_url and any("ఀ" <= char <= "౿" and char.isalpha() for char in text):
            url = self.config.telugu_piper_url
            backup = self.config.backup_telugu
        return await self.convert("synthesis", url, backup, self._synthesize, text, rate)

    async def _synthesize(self, url, text, rate):
        async with self.http.post(url, json={"text": text},
                                  allow_redirects=False) as response:
            body = await bounded_body(response, 8_000_000)
        with wave.open(io.BytesIO(body), "rb") as wav:
            if (wav.getnchannels(), wav.getsampwidth()) != (1, 2) or not 8000 <= wav.getframerate() <= 48000:
                raise ValueError("Expected a mono 16-bit PCM WAV reply.")
            if not 0 < wav.getnframes() <= wav.getframerate() * 120:
                raise ValueError("Reply audio duration is outside the supported range.")
            return resample(wav.readframes(wav.getnframes()), wav.getframerate(), rate)


def needs_repeat(text, language):
    if not any(char.isalnum() for char in text) or text.strip().upper() == "[BLANK_AUDIO]":
        return True
    if language != "te":
        return False
    # Keep English product names and numbers on a Telugu line. A transcript
    # dominated by an unrelated script often means the recognizer misheard.
    letters = [char for char in text if char.isalpha()]
    unrelated = sum(not ("ఀ" <= c <= "౿" or "LATIN" in unicodedata.name(c, "")) for c in letters)
    return unrelated >= 3 and unrelated * 2 > len(letters)


def speech_key(text):
    return " ".join("".join(
        char if unicodedata.category(char)[0] in "LMN" else " "
        for char in unicodedata.normalize("NFKC", text).casefold()
    ).split())


class Utterances:
    """Use 20 ms linear-PCM frames independent of carrier packet boundaries."""
    def __init__(self, rate):
        self.frame_size = rate // 50 * 2
        self.remainder = bytearray()
        self.leading = deque(maxlen=8)
        self.frames = []
        self.silence = self.voiced = 0

    def feed(self, pcm):
        self.remainder.extend(pcm)
        while len(self.remainder) >= self.frame_size:
            frame = bytes(self.remainder[:self.frame_size])
            del self.remainder[:self.frame_size]
            loud = audioop.rms(frame, 2) >= 280
            if not self.frames and not loud:
                self.leading.append(frame)
                continue
            if not self.frames:
                self.frames.extend(self.leading)
                self.leading.clear()
            self.frames.append(frame)
            self.voiced += int(loud)
            self.silence = 0 if loud else self.silence + 1
            if loud and self.voiced == 8:
                yield "speech", None
            if self.silence >= 30 or len(self.frames) >= 1000:
                if self.voiced >= 8:
                    yield "utterance", b"".join(self.frames)
                self.frames.clear()
                self.silence = self.voiced = 0


async def at_stage(stage, operation):
    try:
        return await operation
    except Exception as error:
        logging.warning("Phone audio failed during %s (%s)", stage, type(error).__name__)
        raise


async def stream(ws, leg, config, speech, outbound=False):
    async def read_event():
        item = await ws.receive()
        if item.type not in (WSMsgType.TEXT, WSMsgType.BINARY):
            raise ValueError("Stream closed before start.")
        return json.loads(item.data)

    async with asyncio.timeout(8):
        start = await read_event()
        if start.get("event") == "connected":
            start = await read_event()
    details = start["start"]
    sid = details["stream_sid"]
    fmt = details["media_format"]
    rate = int(fmt["sample_rate"])
    encoding = fmt["encoding"].split(";", 1)[0].lower()
    mulaw = encoding in ("audio/x-mulaw", "mulaw")
    if (start.get("event") != "start" or not isinstance(sid, str) or not 0 < len(sid) <= 128
            or start.get("stream_sid", sid) != sid or details.get("account_sid") != config.account
            or (not outbound and (not config.line or details.get("to") != config.line)) or rate not in (8000, 16000, 24000)
            or (encoding not in ("raw", "audio/x-raw") and not (mulaw and rate == 8000))):
        raise ValueError("Stream binding or format mismatch.")

    queue = asyncio.Queue(maxsize=2)
    capture = Utterances(rate)
    generation = 0
    playback = None
    last_spoken = ("", 0.0)
    closing = False
    playback_finished = asyncio.Event()

    async def send(event, **fields):
        await ws.send_json({"event": event, "stream_sid": sid, **fields})

    async def play(reply, revision, label):
        nonlocal playback, last_spoken
        if revision != generation:
            return
        pcm = await at_stage("synthesis", speech.synthesize(reply, rate))
        data = audioop.lin2ulaw(pcm, 2) if mulaw else pcm
        silence = b"\xff" if mulaw else b"\0"
        spoken_key = speech_key(reply)
        # Exotel requires outbound packets of at least 3,200 bytes.
        for offset in range(0, len(data), 3200):
            if revision != generation:
                break
            playback = label
            packet = data[offset:offset + 3200].ljust(3200, silence)
            await send("media", media={"payload": base64.b64encode(packet).decode("ascii")})
            last_spoken = (spoken_key, time.monotonic())
            await asyncio.sleep(3200 / (rate * (1 if mulaw else 2)))
        if playback and revision == generation:
            await send("mark", mark={"name": playback})
        else:
            playback_finished.set()

    async def answer():
        nonlocal closing
        turn = 0
        revision = 0
        asked_to_repeat = False
        while True:
            text = None
            if turn:
                revision, pcm, possible_echo = await queue.get()
                if revision != generation:
                    continue
                text = await at_stage("transcription", speech.transcribe(pcm, rate))
                if revision != generation or (possible_echo and speech_key(text) == possible_echo):
                    continue
                if needs_repeat(text, config.recognition_language):
                    if not asked_to_repeat:
                        prompt = ("క్షమించండి, మళ్లీ చెబుతారా?" if config.recognition_language == "te" and config.telugu_piper_url
                                  else "Could you say that again?")
                        await play(prompt, revision, f"repeat-{revision}")
                        asked_to_repeat = True
                    continue
                asked_to_repeat = False
            reply, end_call = await at_stage("conversation", speech.reply(leg, turn, text, outbound))
            if end_call:
                closing = True
                playback_finished.clear()
                await play(reply, generation, f"turn-{turn}")
                try:
                    await asyncio.wait_for(playback_finished.wait(), timeout=2)
                except TimeoutError:
                    pass
                if outbound:
                    await at_stage("hangup", speech.hangup(leg))
                return
            await play(reply, revision, f"turn-{turn}")
            turn += 1

    async def listen():
        nonlocal generation, playback, last_spoken
        possible_echo = ""
        async for item in ws:
            if item.type not in (WSMsgType.TEXT, WSMsgType.BINARY):
                break
            event = json.loads(item.data)
            if event.get("stream_sid") != sid:
                raise ValueError("Unexpected stream ID.")
            kind = event["event"]
            if kind == "stop":
                return
            if kind == "mark" and event["mark"]["name"] == playback:
                playback = None
                last_spoken = (last_spoken[0], time.monotonic())
                playback_finished.set()
            if kind != "media" or closing:
                continue
            media = event["media"]
            if media.get("track") in ("outbound", "outbound_track"):
                continue
            data = base64.b64decode(media["payload"], validate=True)
            if not 0 < len(data) <= 100000 or (not mulaw and len(data) % 2):
                raise ValueError("Invalid audio packet.")
            for action, pcm in capture.feed(audioop.ulaw2lin(data, 2) if mulaw else data):
                if action == "speech":
                    spoken_key, spoken_at = last_spoken
                    possible_echo = spoken_key if len(spoken_key.split()) >= 3 and (
                        playback or time.monotonic() - spoken_at <= 1.5
                    ) else ""
                    generation += 1
                    if playback:
                        await send("clear")
                        playback = None
                else:
                    if queue.full():
                        queue.get_nowait()
                    queue.put_nowait((generation, pcm, possible_echo))

    tasks = [asyncio.create_task(listen()), asyncio.create_task(answer())]
    try:
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        for task in done:
            task.result()
    finally:
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


def application(config):
    app = web.Application()
    active = set()


    async def resources(app):
        async with ClientSession(timeout=ClientTimeout(total=60), trust_env=False) as http:
            app[speech_key] = Speech(http, config)
            yield

    speech_key = web.AppKey("speech", Speech)
    app.cleanup_ctx.append(resources)

    async def media(request):
        leg = request.match_info["leg"]
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", leg):
            raise web.HTTPBadRequest()
        direction = request.query.get("direction", "inbound")
        if direction not in ("inbound", "outbound"):
            raise web.HTTPBadRequest()
        outbound = direction == "outbound"
        scope = "\noutbound" if outbound else ""
        auth = request.headers.get("Authorization", "")
        try:
            scheme, encoded = auth.split(" ", 1)
            credential = base64.b64decode(encoded, validate=True).decode("ascii")
            match = re.fullmatch(r"exotel:([0-9]{10})\.([0-9a-f]{64})", credential)
            if not match or scheme.lower() != "basic":
                raise ValueError
            expires, signature = match.groups()
            now = int(time.time())
            expected = hmac.digest(config.media_signing_key.encode(),
                                   f"{config.account}\n{leg}\n{expires}{scope}".encode(), "sha256").hex()
            if not now <= int(expires) <= now + 150 or not hmac.compare_digest(signature, expected):
                raise ValueError
        except (UnicodeError, ValueError):
            raise web.HTTPUnauthorized() from None
        if leg in active or len(active) >= 8:
            raise web.HTTPServiceUnavailable()
        active.add(leg)
        ws = web.WebSocketResponse(max_msg_size=150000, heartbeat=20, receive_timeout=60, compress=False)
        try:
            await ws.prepare(request)
            try:
                async with asyncio.timeout(3600):
                    await stream(ws, leg, config, app[speech_key], outbound)
            except Exception:
                # Keep caller audio, transcripts, upstream URLs and credentials out of logs.
                await ws.close(code=1011, message=b"Stream unavailable")
            return ws
        finally:
            active.discard(leg)

    app.router.add_get("/media/{leg}", media)
    return app


if __name__ == "__main__":
    web.run_app(application(Config.load()), host="127.0.0.1", port=int(os.getenv("PHONE_MEDIA_PORT", "8765")),
                access_log=None)
