import unittest
from benchmark import evaluate, simulate


class BenchmarkTests(unittest.TestCase):
    def test_synthetic_timing(self):
        report = simulate()
        self.assertEqual(report["interrupt"]["interruption_ms"]["p50"], 160)
        self.assertEqual(report["interrupt"]["end_to_segment_ms"]["p95"], 600)
        self.assertGreater(report["degraded"]["interruption_ms"]["p95"], 160)
        self.assertEqual(report["noise"]["failures"], 0)

    def test_review_math_uses_invented_inputs_only(self):
        row = dict(locale="te-en", adapter="synthetic", reference="రేపు ticket 150",
                   transcript="రేపు ticket 15", entities=["150"], consent=True,
                   native_review=True, clarity=4, voice_consistency=3, task_success=False,
                   first_audible_ms=871, end_of_speech_ms=100)
        r = evaluate([row])[0]
        self.assertEqual(r["wer"], 1/3)
        self.assertEqual(r["entity_accuracy"], 0)
        self.assertEqual(r["response_ms"]["p95"], 771)
        self.assertNotIn("ticket", str(r))
        for field in ["consent", "native_review"]:
            with self.assertRaises(ValueError):
                evaluate([{**row, field: False}])
