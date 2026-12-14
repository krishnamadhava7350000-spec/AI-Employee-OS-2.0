"""Offline fixtures only. These are not human speech benchmark results."""
import struct
import tempfile
import unittest
import wave
from pathlib import Path

from capture import analyze


class CaptureTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)

    def sample(self, name, gap, caller=True):
        with wave.open(str(self.folder / name), "wb") as wav:
            wav.setparams((2, 2, 8000, 0, "NONE", "PCM"))
            for ms in range(1200):
                # Loud isolated clicks should never be treated as speech.
                left = 2000 if caller and 100 <= ms < 300 else 1
                right = 3000 if ms == 0 or gap is not None and 300 + gap <= ms < 400 + gap else 2
                wav.writeframesraw(struct.pack("<hh", left, right) * 8)
        return dict(file=name, consent=True, consent_ref="private-" + name, condition="fixed")

    def test_reports_distribution_and_every_failure_without_private_fields(self):
        rows = [self.sample("a.wav", 320), self.sample("b.wav", 120),
                self.sample("lost.wav", None), self.sample("overlap.wav", -70),
                self.sample("absent.wav", 200, False)]
        result = analyze(self.folder, rows, 500)
        self.assertEqual(result["response_ms"], dict(mean=220, p50=120, p95=320))
        self.assertEqual(result["failures"], dict(missing_reply=1, overlap=1, missing_caller=1))
        self.assertEqual(result["runs"], 5)
        self.assertNotIn("private", str(result))
        self.assertNotIn(".wav", str(result))

    def test_rejects_unconsented_or_duplicate_clips_and_mixed_conditions(self):
        clip = self.sample("ok.wav", 200)
        for change in [dict(consent=False), dict(consent_ref=""), dict(file="../other.wav")]:
            with self.assertRaises(ValueError):
                analyze(self.folder, [{**clip, **change}], 500)
        other = self.sample("other.wav", 100)
        for second in [clip, {**other, "condition": "different"}]:
            with self.assertRaises(ValueError):
                analyze(self.folder, [clip, second], 500)
        with self.assertRaises(ValueError):
            analyze(self.folder, [], 500)
        self.assertIsNone(analyze(self.folder, [self.sample("mute.wav", None)], 500)["response_ms"]["mean"])
