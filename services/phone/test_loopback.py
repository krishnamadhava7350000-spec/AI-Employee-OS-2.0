"""Unit checks for the streaming timing probe. No microphone or speech models."""
import audioop
import base64
import unittest
from unittest.mock import patch

from measure_loopback import receive, signal_times


class Stream:
    def __init__(self, frames, label="turn-1"):
        self.frames = [{"event": "media", "media": {"payload": base64.b64encode(f).decode()}}
                       for f in frames] + [{"event": "mark", "mark": {"name": label}}]
        self.sent = []

    async def receive_json(self):
        return self.frames.pop(0)

    async def send_json(self, data):
        self.sent.append(data)


class TimingTests(unittest.IsolatedAsyncioTestCase):
    loud = audioop.lin2ulaw(b"\x00\x20" * 80, 2)
    quiet = b"\xff" * 80

    def test_ten_ms_bins(self):
        self.assertEqual(list(signal_times(self.quiet + self.loud, 0)), [(0, False), (0.01, True)])

    async def test_ignores_clicks_and_preserves_sustained_signal_across_packets(self):
        ws = Stream([self.loud + self.quiet * 37 + self.loud * 2, self.loud * 40])
        with patch("measure_loopback.asyncio.get_running_loop") as loop:
            loop.return_value.time.return_value = 10
            self.assertAlmostEqual(await receive(ws, 1), 10.38)
        self.assertEqual(ws.sent[0]["mark"]["name"], "turn-1")

    async def test_silence_and_repeat_cannot_count_as_reply(self):
        self.assertIsNone(await receive(Stream([self.quiet * 40]), 1))
        with self.assertRaises(ValueError):
            await receive(Stream([self.loud * 40], "repeat-1"), 1)
