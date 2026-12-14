import asyncio
import audioop
import base64
import io
import hmac
import time
import os
import unittest
import wave

from aiohttp import WSMsgType, web, WSServerHandshakeError, encode_basic_auth
from aiohttp.test_utils import TestClient, TestServer

from bridge import Config, application, wav_bytes


class BridgeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.turns = []
        self.input_wavs = []
        self.synthesis_paths = []
        self.transcript = "How much is the bus?"
        self.answer = "The bus costs six lakhs."
        self.end_call = False
        self.reply_wave = wav_bytes(b"\x00\x20" * 1600, 16000)
        self.password = "fixture-media-password".ljust(32, "-")
        self.secret = "fixture-bridge-key".ljust(32, "-")
        services = web.Application()

        async def turn(request):
            self.assertEqual(request.headers["Authorization"], "Bearer " + self.secret)
            body = await request.json()
            self.turns.append(body)
            if body.get("hangup"):
                return web.Response(status=204)
            reply = "Hello, I am Aria." if body["turn"] == 0 else self.answer
            if body.get("language") == "te":
                reply = "నమస్కారం. నా పేరు ఆరియా."
            return web.json_response({"turn": body["turn"], "text": reply,
                                      "endCall": self.end_call and body["turn"] > 0})

        async def transcribe(request):
            form = await request.post()
            with wave.open(form["file"].file, "rb") as wav:
                self.input_wavs.append((wav.getframerate(), wav.getnchannels(), wav.getsampwidth(), wav.getnframes()))
            return web.json_response({"text": self.transcript})

        async def synthesize(request):
            self.assertTrue((await request.json())["text"])
            self.synthesis_paths.append(request.path)
            return web.Response(body=self.reply_wave, content_type="audio/wav")

        async def unavailable(request):
            return web.Response(status=503)

        services.router.add_post("/unavailable", unavailable)
        services.router.add_post("/turn", turn)
        services.router.add_post("/inference", transcribe)
        services.router.add_post("/speak", synthesize)
        services.router.add_post("/telugu", synthesize)
        self.services = TestServer(services)
        await self.services.start_server()
        self.addAsyncCleanup(self.services.close)
        self.client = await self.make_client(str(self.services.make_url("/inference")),
                                             str(self.services.make_url("/speak")))

    async def make_client(self, whisper, piper, telugu=None, language=None):
        config = Config("account", "line", self.password, self.secret,
                        str(self.services.make_url("/turn")), whisper, piper, telugu, language)
        client = TestClient(TestServer(application(config)))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        return client

    async def connect(self, client, to="line", encoding="audio/x-raw", outbound=False):
        expires = int(time.time()) + 120
        scope = "\noutbound" if outbound else ""
        signature = hmac.digest(self.password.encode(), f"account\nfixture-leg\n{expires}{scope}".encode(), "sha256").hex()
        auth = encode_basic_auth("exotel", f"{expires}.{signature}")
        path = "/media/fixture-leg?direction=outbound" if outbound else "/media/fixture-leg"
        ws = await client.ws_connect(path, headers={"Authorization": auth})
        await ws.send_json({"event": "connected"})
        await ws.send_json({"event": "start", "stream_sid": "stream",
                            "start": {"account_sid": "account", "stream_sid": "stream", "to": to,
                                      "call_sid": "different-carrier-call-id",
                                      "media_format": {"encoding": encoding, "sample_rate": "8000"}}})
        return ws

    async def playback(self, ws, turn):
        audio = bytearray()
        async with asyncio.timeout(60):
            while True:
                frame = await ws.receive_json()
                self.assertEqual(frame["stream_sid"], "stream")
                if frame["event"] == "mark":
                    self.assertEqual(frame["mark"]["name"], turn if isinstance(turn, str) else f"turn-{turn}")
                    self.assertTrue(any(audio))
                    await ws.send_json(frame)
                    return audio
                self.assertEqual(frame["event"], "media")
                data = base64.b64decode(frame["media"]["payload"], validate=True)
                self.assertEqual(len(data), 3200)
                audio.extend(data)

    async def send_audio(self, ws, pcm):
        for index in range(0, len(pcm), 1600):
            await ws.send_json({"event": "media", "stream_sid": "stream",
                                "media": {"payload": base64.b64encode(pcm[index:index + 1600]).decode()}})

    async def test_local_media_failover_preserves_turns(self):
        url = lambda path: str(self.services.make_url(path))
        config = Config("account", "line", self.password, self.secret, url("/turn"),
                        url("/unavailable"), url("/unavailable"),
                        backup_whisper=url("/inference"), backup_piper=url("/speak"))
        client = TestClient(TestServer(application(config)))
        await client.start_server()
        self.addAsyncCleanup(client.close)
        with self.assertLogs(level="INFO") as captured:
            ws = await self.connect(client)
            await self.playback(ws, 0)
            await self.send_audio(ws, b"\x00\x20" * 2400 + bytes(11200))
            await self.playback(ws, 1)
            await ws.close()
        self.assertEqual([v["turn"] for v in self.turns], [0, 1])
        self.assertEqual(len(self.input_wavs), 1)
        self.assertEqual(self.synthesis_paths, ["/speak", "/speak"])
        messages = " ".join(captured.output)
        self.assertIn("synthesis local backup succeeded", messages)
        self.assertIn("transcription local backup succeeded", messages)
        self.assertNotIn(self.transcript, messages)

    async def test_audio_round_trip_and_hangup(self):
        ws = await self.connect(self.client)
        await self.playback(ws, 0)
        await self.send_audio(ws, b"\x00\x20" * 2400 + bytes(11200))
        await self.playback(ws, 1)
        self.assertEqual(self.turns, [{"turn": 0, "legId": "fixture-leg"},
                                      {"turn": 1, "legId": "fixture-leg", "text": "How much is the bus?"}])
        self.assertEqual(self.input_wavs[0][:3], (16000, 1, 2))
        await ws.send_json({"event": "stop", "stream_sid": "stream"})
        self.assertEqual((await ws.receive()).type, WSMsgType.CLOSE)

    async def test_outbound_decline_plays_goodbye_before_requesting_hangup(self):
        self.end_call = True
        self.answer = "Thank you for your time."
        self.transcript = "No thanks."
        ws = await self.connect(self.client, to="callee", outbound=True)
        await self.playback(ws, 0)
        await self.send_audio(ws, b"\x00\x20" * 2400 + bytes(11200))
        await self.playback(ws, 1)
        self.assertEqual((await ws.receive(timeout=5)).type, WSMsgType.CLOSE)
        self.assertEqual(self.turns, [
            {"legId": "fixture-leg", "turn": 0, "direction": "outbound"},
            {"legId": "fixture-leg", "turn": 1, "direction": "outbound", "text": "No thanks."},
            {"legId": "fixture-leg", "hangup": True},
        ])

    async def test_telugu_reply_uses_the_configured_telugu_voice(self):
        self.answer = "బస్సు ధర ఆరు లక్షల రూపాయలు."
        client = await self.make_client(*(str(self.services.make_url(path))
                                          for path in ("/inference", "/speak", "/telugu")))
        ws = await self.connect(client)
        await self.playback(ws, 0)
        await self.send_audio(ws, b"\x00\x20" * 2400 + bytes(11200))
        await self.playback(ws, 1)
        self.assertEqual(self.synthesis_paths, ["/speak", "/telugu"])
        await ws.close()

    async def test_ignores_playback_echo_and_keeps_the_next_caller_turn(self):
        ws = await self.connect(self.client, to="callee", outbound=True)
        await self.playback(ws, 0)
        self.transcript = "Hello, I am Aria."
        pcm = b"\x00\x20" * 3200 + bytes(12800)
        await self.send_audio(ws, pcm)
        async with asyncio.timeout(4):
            while not self.input_wavs:
                await asyncio.sleep(0.01)
        self.assertEqual(len(self.turns), 1)
        self.transcript = "Yes, what does the bus cost?"
        await self.send_audio(ws, pcm)
        await self.playback(ws, 1)
        self.transcript = "Can it seat six people?"
        await self.send_audio(ws, pcm)
        await self.playback(ws, 2)
        self.assertEqual([turn.get("text") for turn in self.turns], [
            None, "Yes, what does the bus cost?", "Can it seat six people?",
        ])
        await ws.close()

    async def test_inbound_closes_the_media_stream_after_a_single_goodbye(self):
        self.end_call = True
        self.transcript = "Goodbye."
        self.answer = "Thanks for calling. Goodbye."
        ws = await self.connect(self.client)
        await self.playback(ws, 0)
        await self.send_audio(ws, b"\x00\x20" * 3200 + bytes(12800))
        await self.playback(ws, 1)
        self.assertEqual((await ws.receive()).type, WSMsgType.CLOSE)
        self.assertEqual([turn.get("turn") for turn in self.turns], [0, 1])

    async def test_unusable_telugu_transcript_reprompts_without_creating_a_turn(self):
        client = await self.make_client(*(str(self.services.make_url(path))
                                          for path in ("/inference", "/speak", "/telugu")), language="te")
        ws = await self.connect(client)
        await self.playback(ws, 0)
        pcm = b"\x00\x20" * 2400 + bytes(11200)
        self.transcript = "غلط رسم الخط"
        await self.send_audio(ws, pcm)
        await self.playback(ws, "repeat-1")
        self.assertEqual(self.turns, [{"legId": "fixture-leg", "turn": 0, "language": "te"}])
        self.assertEqual(self.synthesis_paths, ["/telugu", "/telugu"])
        self.transcript = "Model X200 ధర ఎంత?"
        await self.send_audio(ws, pcm)
        await self.playback(ws, 1)
        self.assertEqual(self.turns[-1], {"legId": "fixture-leg", "turn": 1, "text": self.transcript})
        await ws.close()

    async def test_speech_interrupts_queued_playback(self):
        self.reply_wave = wav_bytes(b"\x00\x20" * 32000, 16000)
        ws = await self.connect(self.client)
        self.assertEqual((await ws.receive_json())["event"], "media")
        await self.send_audio(ws, b"\x00\x20" * 2400)
        self.assertEqual((await ws.receive_json())["event"], "clear")
        await ws.send_json({"event": "stop", "stream_sid": "stream"})
        self.assertEqual((await ws.receive()).type, WSMsgType.CLOSE)
        self.assertEqual(len(self.turns), 1)

    async def test_rejects_wrong_credentials_and_line(self):
        with self.assertRaises(WSServerHandshakeError) as denied:
            await self.client.ws_connect("/media/fixture-leg")
        self.assertEqual(denied.exception.status, 401)
        for signed_leg, ttl in [("other-leg", 60), ("fixture-leg", -1)]:
            expires = int(time.time()) + ttl
            signature = hmac.digest(self.password.encode(), f"account\n{signed_leg}\n{expires}".encode(), "sha256").hex()
            headers = {"Authorization": encode_basic_auth("exotel", f"{expires}.{signature}")}
            with self.assertRaises(WSServerHandshakeError) as denied:
                await self.client.ws_connect("/media/fixture-leg", headers=headers)
            self.assertEqual(denied.exception.status, 401)
        ws = await self.connect(self.client, to="another-line")
        self.assertEqual((await ws.receive()).type, WSMsgType.CLOSE)
        self.assertEqual(self.turns, [])

    async def send_synthetic_speech(self, ws, piper, text):
        from aiohttp import ClientSession
        from bridge import resample

        async with ClientSession() as http:
            async with http.post(piper, json={"text": text, "noise_scale": 0, "noise_w_scale": 0}) as response:
                response.raise_for_status()
                with wave.open(io.BytesIO(await response.read())) as wav:
                    pcm = resample(wav.readframes(wav.getnframes()), wav.getframerate(), 8000)
        await self.send_audio(ws, audioop.lin2ulaw(pcm + bytes(12800), 2))

    @unittest.skipUnless(os.getenv("PHONE_TEST_REAL_SPEECH") == "1", "requires local English speech engines")
    async def test_local_speech_engines(self):
        piper = loopback("PHONE_TEST_PIPER_PORT", 5000, "/")
        whisper = loopback("PHONE_TEST_WHISPER_PORT", 8080, "/inference")
        client = await self.make_client(whisper, piper)
        ws = await self.connect(client, encoding="audio/x-mulaw")
        await self.playback(ws, 0)
        await self.send_synthetic_speech(ws, piper, "How much does the bus cost?")
        reply_audio = await self.playback(ws, 1)
        self.assertIn("bus", self.turns[1]["text"].lower())
        self.assertGreater(len(reply_audio), 8000)
        await ws.close()

    @unittest.skipUnless(os.getenv("PHONE_TEST_TELUGU") == "1", "requires local Telugu speech engines")
    async def test_local_telugu_speech_engines(self):
        piper = loopback("PHONE_TEST_TELUGU_PIPER_PORT", 5001, "/")
        whisper = loopback("PHONE_TEST_TELUGU_ASR_PORT", 8081, "/inference")
        self.answer = "ధన్యవాదాలు."
        client = await self.make_client(whisper, piper, piper, "te")
        ws = await self.connect(client, encoding="audio/x-mulaw")
        await self.playback(ws, 0)
        phrases = (
            "ఎరుపు చీర ధర రెండు వందల రూపాయలు",
            "బస్సు ధర ఆరు లక్షల రూపాయలు",
            "నీలం చొక్కా ధర మూడు వందల రూపాయలు",
        )
        for turn, phrase in enumerate(phrases, 1):
            await self.send_synthetic_speech(ws, piper, phrase + ".")
            reply_audio = await self.playback(ws, turn)
            with self.subTest(phrase=phrase):
                self.assertEqual(self.turns[turn]["text"].rstrip("."), phrase)
                self.assertGreater(len(reply_audio), 3200)
        await ws.close()


def loopback(port_name, default, path):
    port = int(os.getenv(port_name, str(default)))
    return f"http://127.0.0.1:{port}{path}"
