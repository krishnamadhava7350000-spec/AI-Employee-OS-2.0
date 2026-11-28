# Inbound phone audio

This optional worker handles one inbound Exotel leg per WebSocket. It sends the
opening greeting, transcribes caller speech after a pause, passes the text to
the existing employee conversation, and plays the reply. New speech clears
buffered playback. Hang-up cancels local work and discards queued audio. An
already-submitted Brain turn can still finish at the application server.

The bridge drops carrier frames marked as outbound and ignores an exact
transcription of a recent spoken reply during playback or its short echo
window. It asks the caller to repeat once until it hears usable speech.
For a caller-requested close, it plays the final reply once, then closes the
inbound media stream or requests the existing outbound carrier hangup.

## Local setup

Use Python 3.12, whisper.cpp's HTTP inference server, and the Piper HTTP server.
Run both speech engines on loopback. Select a Whisper model and a Piper voice
appropriate for the languages served. The local English test used whisper.cpp
v1.8.2 with multilingual Base and `-l en -nt -nc -nf`, and Piper 1.4.2 with
en_US-lessac-low. A prior Base run heard “boss” instead of “bus”.
Model files are installed separately.

From the repository root:

```sh
python3.12 -m venv services/phone/.venv
services/phone/.venv/bin/pip install -r services/phone/requirements.txt
services/phone/.venv/bin/python -m unittest discover -s services/phone -v
```

The default tests use local HTTP fixtures and a real loopback WebSocket. To also
exercise real speech engines, start whisper-server on 127.0.0.1:8080 and Piper
on 127.0.0.1:5000, then run the suite with `PHONE_TEST_REAL_SPEECH=1`.
Optional `PHONE_TEST_WHISPER_PORT` and `PHONE_TEST_PIPER_PORT` select other
loopback ports. This check sends a synthetic question through 8 kHz μ-law,
recognizes the bus question, and verifies reply audio on the same stream.
The turn endpoint supplies a fixture reply during these tests. To run the
Telugu phrase checks through the same WebSocket, set `PHONE_TEST_TELUGU=1`.
Set `PHONE_TEST_TELUGU_ASR_PORT` and `PHONE_TEST_TELUGU_PIPER_PORT` to the
loopback ports for the Telugu engines. The defaults are 8081 and 5001.

To start the bridge, supply its server-side environment and run
`services/phone/.venv/bin/python services/phone/bridge.py`. It binds to
127.0.0.1:8765 by default. Set `PHONE_MEDIA_PORT` to change the port.
`PHONE_TURN_URL`, `PHONE_WHISPER_URL`, and `PHONE_PIPER_URL` default to
the Next.js turn endpoint on port 3000, whisper.cpp's /inference on port
8080, and Piper's / on port 5000, respectively. The worker reads process
environment variables. It does not load Next.js environment files.

## Telugu recognition with IndicConformer

The optional local recognizer uses the Telugu IndicConformer 600M INT8 model
with sherpa-onnx. On a Telugu line, it can replace whisper.cpp while Piper
continues to generate speech. Install the optional dependencies and download
`indicconformer-te.int8.onnx` and `indicconformer-tokens.txt` from the model
repository. The model file is about 659 MB.

```sh
services/phone/.venv/bin/pip install -r services/phone/requirements-telugu.txt
PHONE_TELUGU_MODEL_PATH=/path/to/indicconformer-te.int8.onnx \
PHONE_TELUGU_TOKENS_PATH=/path/to/indicconformer-tokens.txt \
services/phone/.venv/bin/python services/phone/telugu_recognizer.py
```

Set `PHONE_WHISPER_URL=http://127.0.0.1:8081/inference` in the bridge process
and `PHONE_RECOGNITION_LANGUAGE=te`. This model is configured for Telugu and
needs separate evaluation for conversations that switch between languages.

[IndicConformer Telugu INT8 files](https://huggingface.co/Docglasses-AI/indic-conformer-600m-sherpa-onnx-int8/tree/9fa6d9a76a863c4449935086f56155d3bc3994c1)

## Telugu speech evaluation

Set `PHONE_RECOGNITION_LANGUAGE=te` for a Telugu line and point
`PHONE_TELUGU_PIPER_URL` at a Piper server with a Telugu voice. The bridge
requests a Telugu greeting and sends Telugu-script replies to that voice.
A blank or predominantly unrelated script prompts the caller to repeat.
English product names and numbers can still pass through. This check catches
some obvious errors. Correct-script errors in prices and names can still pass.

To repeat the recognition benchmark, use the Telugu test manifest and audio
archive from FLEURS revision `70bb2e84b976b7e960aa89f1c648e09c59f894dd`.
Start the recognizer on loopback. When using whisper.cpp, pass `-l te`. Run the
following command with FFmpeg on PATH.

```sh
python services/phone/score_fleurs.py test.tsv test.tar.gz --port 8080
```

The first eight distinct prompts contained 156 words after normalization.
Recordings were passed through 8 kHz μ-law and the bridge’s pause detector.

| Model | Word edits | Word error rate |
| --- | ---: | ---: |
| Whisper Base | 187 | 119.9% |
| Telugu Small Q8 | 156 | 100.0% |
| Whisper Large v3 Turbo Q5 | 152 | 97.4% |
| Vasista Telugu Base | 101 | 64.7% |
| Vasista Telugu Base with `-nt -nc -nf` | 84 | 53.8% |
| IndicConformer Telugu INT8 | 42 | 26.9% |

The error rate includes inserted words and can exceed 100%. In three synthetic
checks with Telugu Piper speech, Vasista Base lost the price on the red sari,
distorted the bus name while preserving six lakhs, and preserved the blue shirt
price of three hundred rupees. The tuned setup correctly transcribed all three
phrases in a second synthetic run, though Piper generated new audio for that
run. The exact WebSocket check missed the spelling for “six” on one run and
passed all three phrases on the next. The human-recording results remain the
stronger evidence for recognition quality.
IndicConformer correctly transcribed all three price phrases through the same
WebSocket test. On the first 32 distinct human-recorded prompts, it made 118
word edits over 551 reference words for a 21.4% word error rate. Errors remain,
and live conversations with noise, interruptions, and mixed Telugu and English
still need carrier testing. The recordings and model files stay outside the
repository.

[Google FLEURS](https://huggingface.co/datasets/google/fleurs/tree/70bb2e84b976b7e960aa89f1c648e09c59f894dd/data/te_in) ·
[Telugu Base](https://huggingface.co/vasista22/whisper-telugu-base) ·
[Piper Telugu voice](https://huggingface.co/rhasspy/piper-voices/tree/main/te/te_IN/padmavathi/medium)

## Carrier setup for an approved pilot

Apply the phone migrations in order, through
`20261125120000_inbound_audio_start.sql`. Configure the inbound ExoPhone and
webhook as described in the project README. Keep the account ID, exact
incoming line, `PHONE_SPEECH_BRIDGE_KEY`, and `EXOTEL_MEDIA_SIGNING_KEY`
consistent between Next.js and the worker. Use two distinct random keys
of at least 32 characters. The carrier API credentials belong only in Next.js.

Provide a TLS WebSocket reverse proxy for the worker's /media/ path. In
Next.js, set `EXOTEL_MEDIA_WSS_ORIGIN` to that wss:// origin. Set
`EXOTEL_ENABLE_INBOUND_AUDIO=true` only when live carrier use is approved.
The media URL contains a short-lived, leg-specific Basic credential. Keep it
out of proxy logs. Exotel must pass the credential at upgrade and send the
configured account and called line in its start frame. The bridge supports
raw mono PCM at 8, 16, and 24 kHz and 8 kHz μ-law. The Legs API request
selects μ-law. No customer audio recording is written by the worker.

A transport failure during stream creation can leave an unknown outcome.
Check the carrier leg before any manual recovery. Duplicate answered callbacks
do not launch another stream. The pilot still needs a real line to verify
carrier authentication, codec negotiation, speech quality and latency.

[Exotel Legs API stream actions](https://developer.exotel.com/docs/agentstream/bot-stream-legs-api) ·
[Exotel WebSocket messages](https://developer.exotel.com/docs/agentstream/websocket-protocol)
