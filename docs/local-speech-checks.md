# Local speech checks · 14 December 2026

Revision `342b095` adds optional Telugu recording to **Employees → New employee**. It keeps typed input and browser dictation available. No service is provisioned automatically. The measurements below used invented speech and isolated services. There were no human speakers or customer records. The [measurement file](continuation/synthetic-speech.json) records model hashes, per-prompt counts and timing results.

## Use the optional recorder

Run the recognizer and Next.js on the same trusted machine. It needs Python 3.12, the [phone dependencies](../services/phone/requirements-telugu.txt), a compatible Telugu CTC model and matching vocabulary. Check the model licence before distribution. This rehearsal used the public [AI4Bharat IndicConformer Telugu INT8 export](https://github.com/vimora-studio/voice-models/releases/tag/sherpa-onnx-indicconformer-te-ctc-int8). Keep the model and all audio outside the repository. These PowerShell commands use a separate local folder and verify both downloaded files against the tested SHA-256 digests. The commands are for Windows. The recorded rehearsal ran on Linux.

```powershell
$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'AIOS-Telugu'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$base = 'https://github.com/vimora-studio/voice-models/releases/download/sherpa-onnx-indicconformer-te-ctc-int8'
$files = @{
  'model.int8.onnx' = 'fa4094fb05121afec8f3a227097f6fc7bd13fd442bdad4c998804e986d2e433b'
  'tokens.txt' = 'dc0b7bbb9eca8d3c8aebf1eb86e3144c90d692b4008cf5a32d46437b942b23ac'
}
foreach ($name in $files.Keys) {
  $file = Join-Path $folder $name
  if (!(Test-Path $file)) { Invoke-WebRequest -Uri "$base/$name" -OutFile $file }
  if ((Get-FileHash $file -Algorithm SHA256).Hash -ne $files[$name]) { throw "Check $name before continuing" }
}
py -3.12 -m venv "$folder/venv"
if ($LASTEXITCODE) { throw 'Python 3.12 is required' }
$python = Join-Path $folder 'venv/Scripts/python.exe'
& $python -m pip install -r services/phone/requirements-telugu.txt
if ($LASTEXITCODE) { throw 'Dependency installation failed' }
$env:PHONE_TELUGU_MODEL_PATH = Join-Path $folder 'model.int8.onnx'
$env:PHONE_TELUGU_TOKENS_PATH = Join-Path $folder 'tokens.txt'
$env:PHONE_TELUGU_ASR_PORT = '8081'
& $python services/phone/telugu_recognizer.py
```

In another PowerShell window in the configured development checkout, set `$env:BRIEF_TELUGU_ASR_PORT = '8081'` and start the app with `npm run dev`. On Linux use the same three recognizer settings with paths to the downloaded files, run `python services/phone/telugu_recognizer.py`, then start Next.js with `BRIEF_TELUGU_ASR_PORT=8081 npm run dev`. Leave the setting blank to disable this path. Do not expose the recognizer port publicly.

1. In a test workspace, sign in as owner or admin. Open **Employees → New employee → Record Telugu brief**. Use HTTPS or localhost. The separate **Voice dictation** control may use the browser vendor's speech service.
2. Speak an invented brief such as “బుకింగ్ కోసం పేరు మరియు తేదీ అడగండి.” Choose **Stop and review** within 18 seconds. Listen or discard. Audio stays in browser memory until you choose **Send for transcription**.
3. After sending, review the editable text. Replace తేదీ with సమయం and choose **Build draft**. Confirm **Preferred time** replaces **Preferred date**. Apply to the form and check the fields without saving an employee.
4. Keep any real recording private. A consenting speaker still needs to check a physical device. Record the device, browser version, errors, and whether the edited text and form agreed.

The authenticated route checks the request origin, active workspace, role, rate limit and audio size. It forwards mono PCM as a WAV only to the configured loopback port. It refuses redirects. No audio or transcript is persisted by the new route. The rate limiter records a user bucket. Cancelling after sending cannot recall already transmitted bytes.

## What ran locally

The browser test used Piper-generated Telugu played through Chromium's virtual microphone and its MediaRecorder. The test discarded a take without sending audio, recorded another, reviewed it at 375 px, submitted it through the authenticated route and used the actual recognizer. It verified Telugu text, edited the date to time at 1440 px and checked the applied fields. No speech results were injected into this test. This is separate from the existing browser speech API stub.

To reproduce on a clean Linux checkout, build with `npm run check:release`. Use a synthetic, mono 48 kHz WAV of the sentence above, starting at 400 ms, with the phrase ending before four seconds and silence to seven seconds. Start the recognizer first. Supply `JOURNEY_TELUGU_WAV` and `JOURNEY_TELUGU_PORT` together to `npm run check:journey`. Without those inputs the journey checks the disabled path. The cloud computer used the documented Docker health probe workaround.

The phone suite passed 18 tests with both speech flags enabled. English used Sherpa ONNX Whisper Base.en and Piper Lessac low. Telugu used the project recognizer with the verified export and Piper Padmavathi medium. The three original price sentences passed exact comparisons through the 8 kHz bridge. A first attempt with eSpeak NG and Omnilingual ASR 300M v2 failed all three. The test assertions did not change. The better result applies to this model pair and these prompts only.

## Reply timing

Use the loopback speech ports in [the phone guide](../services/phone/README.md). Run `python services/phone/measure_loopback.py en --runs 10` and repeat with `te`. This uses the test conversation endpoint, local speech engines and real WebSocket traffic. A generated bus question is repeated. The recognizer must return the expected keyword. The timing probe sends 20 ms packets and looks for three consecutive 10 ms bins at or above RMS 500. It measures from the last sustained input to the first sustained reply sample on a simulated output timeline, using a monotonic clock. Failures are counted separately. The two language runs overlapped on the same cloud machine during other tests.

| Language | Measured | Keyword hits | Mean | p50 | p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| English | 10/10 | 10 | 1,689 ms | 1,442 ms | 2,909 ms |
| Telugu | 10/10 | 10 | 1,700 ms | 1,265 ms | 2,654 ms |

The fixed reply omits real model reasoning, carrier delay, device playback and acoustic measurement. With ten samples the observed p95 is the largest sample. OP-011 still requires [calibrated captures](external-verification.md#measure-audible-responses-for-op-011).

## Broader language results

One synthetic appointment question per [worksheet](voice-review.html) option went through 8 kHz μ-law, the phone utterance detector and local recognition. Telugu used Piper. The other questions used eSpeak NG with the base language, including for mixed phrases. The English voice was generic. IndicConformer used language-specific INT8 models for nine languages, including the base language for mixed phrases. English used Whisper Base.en. Odia and Assamese used Omnilingual ASR 300M v2. The tiny sample, synthesized pronunciations and model selection all affect the result.

| Prompt | Word edits | Reference words |
| --- | ---: | ---: |
| Telugu | 2 | 6 |
| Hindi | 8 | 9 |
| Tamil | 6 | 6 |
| Marathi | 7 | 7 |
| Kannada | 6 | 6 |
| Malayalam | 6 | 6 |
| English | 2 | 11 |
| Telugu and English | 7 | 7 |
| Hindi and English | 7 | 8 |
| Bengali | 7 | 8 |
| Gujarati | 6 | 6 |
| Punjabi | 8 | 9 |
| Odia | 7 | 7 |
| Assamese | 10 | 6 |
| **Total** | **89** | **102** |

The pooled word error rate was **87.25%**. It counts insertions, substitutions and deletions after the existing token normalization in `score_fleurs.py`. Only English reproduced the literal token “10”. Spoken number words and joined words can differ in form while conveying the correct meaning. Native interpretation, intelligibility, task success and voice consistency are unknown. Do not enable or advertise multilingual service based on these samples. Repeat with consenting speakers and verify names, dates and amounts before any customer use.
