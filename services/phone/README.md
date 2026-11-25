# Inbound phone audio

This optional worker handles one inbound Exotel leg per WebSocket. It sends the
opening greeting, transcribes caller speech after a pause, passes the text to
the existing employee conversation, and plays the reply. New speech clears
buffered playback. Hang-up cancels local work and discards queued audio. An
already-submitted Brain turn can still finish at the application server.

## Local setup

Use Python 3.12, whisper.cpp's HTTP inference server, and the Piper HTTP server.
Run both speech engines on loopback. Select a Whisper model and a Piper voice
appropriate for the languages served. Piper uses its configured voice for every
turn. The local English test used whisper.cpp v1.8.2 with the multilingual
Base model configured for English, and Piper 1.4.2 with en_US-lessac-low.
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
The turn endpoint in this check supplies a fixture reply.

To start the bridge, supply its server-side environment and run
`services/phone/.venv/bin/python services/phone/bridge.py`. It binds to
127.0.0.1:8765 by default. Set `PHONE_MEDIA_PORT` to change the port.
`PHONE_TURN_URL`, `PHONE_WHISPER_URL`, and `PHONE_PIPER_URL` default to
the Next.js turn endpoint on port 3000, whisper.cpp's /inference on port
8080, and Piper's / on port 5000, respectively. The worker reads process
environment variables. It does not load Next.js environment files.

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
