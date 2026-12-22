"use client";

import { voices, type VoiceProfile } from "@/lib/employee-brief";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";

declare global {
  interface Window {
    openRouterTtsState?: { enabled: boolean };
  }
}

const OPENROUTER_TTS_URL = "/api/voice/tts";
const OPENROUTER_PCM_SAMPLE_RATE = 44_100;
type OpenRouterTtsFailure = "rate_limited" | "language_unsupported" | "unavailable";
type OpenRouterTtsResult = { blob: Blob } | { error: OpenRouterTtsFailure };

// HeyGen returns 16-bit mono PCM. Wrap it in a WAV header so an <audio> element can play it.
function pcmToWavBlob(pcm: ArrayBuffer): Blob {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  const bytesPerSample = 2;
  const channels = 1;
  const dataSize = pcm.byteLength;
  const byteRate = OPENROUTER_PCM_SAMPLE_RATE * channels * bytesPerSample;
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, OPENROUTER_PCM_SAMPLE_RATE, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);
  return new Blob([header, pcm], { type: "audio/wav" });
}

import { watchForSpeech } from "./speech-interruption";
import {
  findVoice,
  getDictationLanguages,
  getSpeechRecognition,
  voiceSamples,
  type Recognition,
  type RecognitionConstructor,
} from "@/lib/browser-speech";
import { voicesForLanguage } from "@/lib/voice-catalog";

function languageName(code: string) {
  return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code;
}

export type PlaybackControl = { toggle: (id: string, text: string) => void };
export type PlaybackPosition = { id: string; start: number; end: number };

export function PlaygroundVoice({
  voiceProfile,
  disabled,
  endAfterReply = false,
  reply,
  replyId,
  playbackControl,
  onPlaybackChange,
  onPlaybackPosition,
  sendButton,
  onCaptureChange,
  onTranscript,
  onVoiceTurn,
}: {
  voiceProfile?: VoiceProfile;
  disabled: boolean;
  endAfterReply?: boolean;
  reply?: string;
  replyId?: string;
  playbackControl: Ref<PlaybackControl>;
  onPlaybackChange: (id: string | null) => void;
  onPlaybackPosition: (position: PlaybackPosition | null) => void;
  sendButton: ReactNode;
  onCaptureChange: (active: boolean) => void;
  onTranscript: (text: string) => void;
  onVoiceTurn: (text: string) => void;
}) {
  const [recognitionType, setRecognitionType] = useState<RecognitionConstructor>();
  const [languages, setLanguages] = useState<string[]>([]);
  const [language, setLanguage] = useState("en-IN");
  const [browserLanguage, setBrowserLanguage] = useState("");
  const [voiceId, setVoiceId] = useState("");
  const [canPlay, setCanPlay] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [openRouterEnabled, setOpenRouterEnabled] = useState(false);
  const [listening, setListening] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const playing = playingId !== null;
  const [voiceSession, setVoiceSession] = useState(false);
  const playback = useRef<SpeechSynthesisUtterance | { kind: "openrouter"; audio: HTMLAudioElement; objectUrl: string } | null>(null);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [status, setStatus] = useState("");
  const recognition = useRef<Recognition | null>(null);

  const stopInterruption = useRef<(() => void) | undefined>(undefined);
  const lastReplyId = useRef(replyId);
  const submitVoiceTurn = useRef(onVoiceTurn);
  const listenForTurn = useRef<() => void>(() => {});

  useEffect(() => {
    submitVoiceTurn.current = onVoiceTurn;
  }, [onVoiceTurn]);

  useEffect(() => {
    setRecognitionType(() => getSpeechRecognition());
    setLanguages(getDictationLanguages());
    setBrowserLanguage(navigator.language);
    setCanPlay(Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance));
    if (window.openRouterTtsState) {
      setOpenRouterEnabled(!!window.openRouterTtsState?.enabled);
    }
    const loadVoices = () => setAvailableVoices(window.speechSynthesis?.getVoices() ?? []);
    loadVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", loadVoices);

    return () => {
      window.speechSynthesis?.removeEventListener("voiceschanged", loadVoices);
      window.openRouterTtsState = undefined;
      stopInterruption.current?.();
      const active = recognition.current;
      recognition.current = null;
      active?.abort();
      if (playback.current) {
        playback.current = null;
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function startRecognition(automatic = voiceSession) {
    if (!recognitionType || disabled || recognition.current) return;

    stopPlayback();

    const capture = new recognitionType();
    capture.continuous = !automatic;
    capture.interimResults = automatic;
    setLiveTranscript("");
    if (language) capture.lang = language;
    let finalTranscript = "";
    let failed = false;
    recognition.current = capture;
    capture.onresult = ({ resultIndex, results }) => {
      if (recognition.current !== capture) return;
      const segments = Array.from(results);
      if (automatic) {
        setLiveTranscript(segments.map((result) => result[0]?.transcript.trim()).filter(Boolean).join(" "));
      }
      const transcript = segments
        .slice(resultIndex)
        .filter((result) => result.isFinal)
        .map((result) => result[0]?.transcript.trim())
        .filter(Boolean)
        .join(" ");
      if (transcript) {
        finalTranscript = [finalTranscript, transcript].filter(Boolean).join(" ");
        if (!automatic) onTranscript(transcript);
      }
    };
    capture.onerror = ({ error }) => {
      if (recognition.current !== capture) return;
      failed = true;
      setStatus(error === "not-allowed"
        ? "Microphone permission was denied. You can still type."
        : error === "no-speech"
        ? "No speech detected. Click the microphone to try again."
        : "Dictation is unavailable. You can still type.");
    };
    capture.onend = () => {
      if (recognition.current !== capture) return;
      recognition.current = null;
      setListening(false);
      setStopping(false);
      setLiveTranscript("");
      onCaptureChange(false);
      if (automatic && finalTranscript) {
        if (failed) onTranscript(finalTranscript);
        else {
          setStatus("Voice turn captured.");
          submitVoiceTurn.current(finalTranscript);
        }
        return;
      }
      setStatus((current) => {
        if (current !== "Listening…" && current !== "Finishing dictation…") return current;
        return finalTranscript ? "Review your transcript before sending." : "Dictation ended.";
      });
    };
    try {
      capture.start();
      setListening(true);
      onCaptureChange(true);
      setStatus("Listening…");
    } catch {
      recognition.current = null;
      setStatus("Couldn't start dictation. You can still type.");
    }
  }

  useEffect(() => {
    listenForTurn.current = () => startRecognition(true);
  });

  function stopRecognition() {
    const active = recognition.current;
    if (!active || stopping) return;
    setStopping(true);
    setStatus("Finishing dictation…");
    active.stop();
  }

  function cancelRecognition() {
    const active = recognition.current;
    if (!active) return;
    recognition.current = null;
    active.abort();
    setListening(false);
    setStopping(false);
    setLiveTranscript("");
    onCaptureChange(false);
    setStatus("Dictation cancelled.");
  }

  const stopPlayback = useCallback(() => {
    stopInterruption.current?.();
    stopInterruption.current = undefined;
    if (!playback.current) {
      window.speechSynthesis.cancel();
      setPlayingId(null);
      onPlaybackChange(null);
      onPlaybackPosition(null);
      return;
    }
    if ("kind" in playback.current && playback.current.kind === "openrouter") {
      playback.current.audio.pause();
      window.URL.revokeObjectURL(playback.current.objectUrl);
      playback.current = null;
      setPlayingId(null);
      onPlaybackChange(null);
      onPlaybackPosition(null);
      return;
    }
    playback.current = null;
    window.speechSynthesis.cancel();
    setPlayingId(null);
    onPlaybackChange(null);
    onPlaybackPosition(null);
  }, [onPlaybackChange, onPlaybackPosition]);

  const applyVoice = useCallback((utterance: SpeechSynthesisUtterance, lang: string) => {
    const profile = voices[voiceProfile ?? "default"];
    utterance.rate = profile.rate;
    utterance.pitch = profile.pitch;
    if (lang) utterance.lang = lang;
    const matched = findVoice(window.speechSynthesis.getVoices(), lang || navigator.language);
    if (matched) utterance.voice = matched;
  }, [voiceProfile]);

  const activeLanguage = language || browserLanguage;
  const voiceChoices = activeLanguage ? voicesForLanguage(activeLanguage) : [];

  function openRouterTtsAudio(text: string, languageCode?: string, characterId?: string): Promise<OpenRouterTtsResult> {
    return fetch(OPENROUTER_TTS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: text, response_format: "pcm", language: languageCode, voice: characterId || undefined }),
    })
      .then(async (r): Promise<OpenRouterTtsResult> => {
        if (!r.ok) {
          const data = (await r.json().catch(() => null)) as { error?: string } | null;
          if (data?.error === "tts_rate_limited") return { error: "rate_limited" };
          if (data?.error === "tts_language_unsupported") return { error: "language_unsupported" };
          return { error: "unavailable" };
        }
        const buffer = await r.arrayBuffer();
        const type = r.headers.get("content-type") ?? "";
        if (type.includes("mpeg") || type.includes("mp3")) {
          return { blob: new Blob([buffer], { type: "audio/mpeg" }) };
        }
        return { blob: pcmToWavBlob(buffer) };
      })
      .catch((): OpenRouterTtsResult => ({ error: "unavailable" }));
  }

  const stopOpenRouterPlayback = useCallback(() => {
    setPlayingId(null);
    onPlaybackChange(null);
    onPlaybackPosition(null);
  }, [onPlaybackChange, onPlaybackPosition]);

  const playBrowserReply = useCallback((id: string, text: string, resumeListening: boolean) => {
    const lang = language || navigator.language;
    const utterance = new SpeechSynthesisUtterance(text);
    applyVoice(utterance, lang);
    playback.current = utterance;
    const finish = (event: Event) => {
      if (playback.current !== utterance) return;
      stopInterruption.current?.();
      stopInterruption.current = undefined;
      playback.current = null;
      setPlayingId(null);
      onPlaybackChange(null);
      onPlaybackPosition(null);
      if (event.type === "error") setStatus("Playback is unavailable. You can still read the reply.");
      else if (resumeListening) listenForTurn.current();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    utterance.onboundary = ({ name, charIndex, charLength }) => {
      if (playback.current !== utterance || name !== "word" || charIndex >= text.length) return;
      const word = text.slice(charIndex).match(/^\S+/)?.[0];
      const end = Math.min(text.length, charIndex + (charLength || word?.length || 1));
      onPlaybackPosition({ id, start: charIndex, end });
    };
    setStatus("");
    setPlayingId(id);
    onPlaybackChange(id);
    window.speechSynthesis.speak(utterance);
    if (resumeListening) {
      stopInterruption.current = watchForSpeech(
        () => {
          if (playback.current === utterance) listenForTurn.current();
        },
        () => {
          if (playback.current === utterance) {
            setStatus("Automatic interruption is unavailable. Use Interrupt and speak.");
          }
        },
      );
    }
  }, [applyVoice, language, onPlaybackChange, onPlaybackPosition]);

  const playReply = useCallback((id: string, text: string, resumeListening = false) => {
    if (!text.trim() || recognition.current) return;
    stopPlayback();

    const lang = language || navigator.language;

    if (openRouterEnabled) {
      setStatus("");
      setPlayingId(id);
      onPlaybackChange(id);
      onPlaybackPosition(null);
      const fallback = (message: string) => {
        stopOpenRouterPlayback();
        playBrowserReply(id, text, resumeListening);
        setStatus(message);
      };
      openRouterTtsAudio(text, lang, voiceId)
        .then((result) => {
          if ("error" in result || !window.URL) {
            fallback("Fish Audio voice is unavailable. Using the browser voice.");
            return;
          }
          const objectUrl = window.URL.createObjectURL(result.blob);
          const audio = new Audio(objectUrl);
          playback.current = { kind: "openrouter", audio, objectUrl };
          audio.onended = () => {
            if (!playback.current || !("kind" in playback.current) || playback.current.kind !== "openrouter") return;
            window.URL.revokeObjectURL(objectUrl);
            playback.current = null;
            setPlayingId(null);
            onPlaybackChange(null);
            onPlaybackPosition(null);
            if (resumeListening) listenForTurn.current();
          };
          audio.onerror = () => {
            if (!playback.current || !("kind" in playback.current) || playback.current.kind !== "openrouter") return;
            window.URL.revokeObjectURL(objectUrl);
            playback.current = null;
            fallback("Fish Audio playback failed. Using the browser voice.");
          };
          audio.play().catch(() => {
            if (playback.current && "kind" in playback.current && playback.current.kind === "openrouter") {
              window.URL.revokeObjectURL(objectUrl);
              playback.current = null;
            }
            fallback("Fish Audio playback is blocked. Using the browser voice.");
          });
        })
        .catch(() => {
          fallback("Fish Audio voice is unavailable. Using the browser voice.");
        });
      return;
    }

    playBrowserReply(id, text, resumeListening);
  }, [language, onPlaybackChange, onPlaybackPosition, openRouterEnabled, playBrowserReply, stopOpenRouterPlayback, stopPlayback, voiceId]);

  useEffect(() => {
    if (lastReplyId.current === replyId) return;
    lastReplyId.current = replyId;
    if (voiceSession && canPlay && replyId && reply) playReply(replyId, reply, !endAfterReply);
  }, [canPlay, endAfterReply, playReply, reply, replyId, voiceSession]);

  useImperativeHandle(playbackControl, () => ({
    toggle(id, text) {
      if (!canPlay) {
        setStatus("Audio playback is unavailable in this browser.");
        return;
      }
      if (playingId === id) stopPlayback();
      else playReply(id, text);
    },
  }), [canPlay, playReply, playingId, stopPlayback]);



  function testVoice() {
    if (!canPlay || listening) return;
    stopPlayback();

    const lang = language || navigator.language;
    const sampleText: string = voiceSamples[lang] ?? voiceSamples["en-IN"] ?? "Hello. This is a test.";
    const playBrowserSample = (message: string) => {
      window.speechSynthesis.cancel();
      const sample = new SpeechSynthesisUtterance(sampleText);
      applyVoice(sample, lang);
      window.speechSynthesis.speak(sample);
      setStatus(message);
    };

    if (openRouterEnabled) {
      setStatus("");
      openRouterTtsAudio(sampleText, lang, voiceId)
        .then((result) => {
          if ("error" in result || !window.URL) {
            playBrowserSample("Fish Audio voice is unavailable. Using the browser voice for the test.");
            return;
          }
          const objectUrl = window.URL.createObjectURL(result.blob);
          const audio = new Audio(objectUrl);
          playback.current = { kind: "openrouter", audio, objectUrl };
          audio.onended = () => {
            if (!playback.current || !("kind" in playback.current) || playback.current.kind !== "openrouter") return;
            window.URL.revokeObjectURL(objectUrl);
            playback.current = null;
            setStatus("Test voice finished.");
          };
          audio.onerror = () => {
            if (!playback.current || !("kind" in playback.current) || playback.current.kind !== "openrouter") return;
            window.URL.revokeObjectURL(objectUrl);
            playback.current = null;
            playBrowserSample("Fish Audio test failed. Using the browser voice.");
          };
          audio.play().catch(() => {
            if (playback.current && "kind" in playback.current && playback.current.kind === "openrouter") {
              window.URL.revokeObjectURL(objectUrl);
              playback.current = null;
            }
            playBrowserSample("Fish Audio test is blocked. Using the browser voice.");
          });
        })
        .catch(() => {
          playBrowserSample("Fish Audio voice is unavailable. Using the browser voice for the test.");
        });
      return;
    }

    playBrowserSample("");
  }

  function toggleVoiceSession() {
    if (voiceSession) {
      cancelRecognition();
      stopPlayback();
      setVoiceSession(false);
      setStatus("Voice session ended.");
    } else {
      setVoiceSession(true);
      startRecognition(true);
    }
  }

  return (
    <div className="space-y-2 text-xs text-muted">
      {recognitionType && canPlay && (
        <section aria-label="Voice conversation" className="playground-voice-console" data-active={voiceSession} data-tts={openRouterEnabled ? "openrouter" : undefined}>
          <div className="playground-voice-stage" aria-hidden="true">
            <span className="playground-voice-orb" />
            <span className="playground-voice-orbit" />
          </div>
          <div className="min-w-0">
          <h3 className="mb-2 text-sm font-semibold text-ink">Voice conversation</h3>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              className="btn btn-primary min-h-12 gap-2"
              disabled={disabled || listening}
              onClick={voiceSession ? () => startRecognition(true) : toggleVoiceSession}
            >
              <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4" />
              </svg>
              {voiceSession ? playing ? "Interrupt and speak" : "Speak" : "Start voice conversation"}
            </button>
            {voiceSession && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={toggleVoiceSession}>
                End voice session
              </button>
            )}
          </div>
          <p className="mt-2">Spoken messages send automatically. Speak during a reply to interrupt, or use Interrupt and speak.</p>
                      {voiceSession && playing && (
              <p role="status" className="mt-2">
                {openRouterEnabled
                  ? "Speaking the reply with Fish Audio…"
                  : "Speaking the reply…"}
              </p>
            )}
          {voiceSession && liveTranscript && (
            <p className="mt-2 break-words text-sm text-ink">You’re saying: {liveTranscript}</p>
          )}
          </div>
        </section>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
      {recognitionType && (listening ? (
        <>
          {!stopping && (
            <span aria-hidden="true" className="flex h-5 items-center gap-0.5 text-accent">
              {[6, 13, 9, 17, 8].map((height, index) => (
                <span key={height} className="w-0.5 rounded-full bg-current motion-safe:animate-pulse" style={{ height, animationDelay: `${index * 120}ms` }} />
              ))}
            </span>
          )}
          <button type="button" className="btn btn-ghost btn-sm" aria-label="Cancel dictation" title="Cancel dictation" onClick={cancelRecognition}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
          <button type="button" className="btn btn-ghost btn-sm" disabled={stopping} onClick={stopRecognition}>
            Stop dictation
          </button>
        </>
      ) : !voiceSession && (
        <button type="button" className="btn btn-ghost btn-sm" aria-label="Dictate" title="Dictate" disabled={disabled} onClick={() => startRecognition()}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-3 0h6" />
          </svg>
        </button>
      ))}
      {sendButton}
      </div>
      <p>{recognitionType ? "Dictation may send audio to your browser’s speech service." : "Dictation is unavailable in this browser."}</p>
      {recognitionType && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2">
            Voice language
            <select
              className="rounded border border-line bg-raised px-2 py-1 text-ink"
              value={language}
              disabled={listening}
              onChange={(event) => {
                setLanguage(event.target.value);
                setVoiceId("");
              }}
            >
              {languages.map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </select>
          </label>
          {voiceChoices.length > 0 && (
            <label className="inline-flex items-center gap-2">
              Voice character
              <select
                className="rounded border border-line bg-raised px-2 py-1 text-ink"
                value={voiceId}
                disabled={listening}
                onChange={(event) => {
                  setVoiceId(event.target.value);
                }}
              >
                {voiceChoices.map((voice) => (
                  <option key={voice.id} value={voice.role === "main" ? "" : voice.id}>
                    {voice.role === "main" ? "Main" : voice.gender === "male" ? "Male" : "Female"} · {voice.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canPlay && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={listening} onClick={testVoice}>
              {openRouterEnabled ? "Test Fish Audio voice" : "Test voice"}
            </button>
          )}
        </div>
      )}
      {language && !findVoice(availableVoices, language) && !openRouterEnabled && (
        <p>
          No {languageName(language)} voice is installed on this device. It will use the default voice. Install the {languageName(language)} voice pack in your system speech settings to hear it.
        </p>
      )}
      {language && openRouterEnabled && (
        <p>
          Using Fish Audio TTS for {languageName(language)} replies with the {voiceChoices.find((voice) => (voice.role === "main" ? "" : voice.id) === voiceId)?.name ?? voiceChoices[0]?.name} voice. Turn it off to use only the device voices you have installed.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="inline-flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            className="rounded border-line bg-raised text-ink"
            checked={openRouterEnabled}
            disabled={listening}
            onChange={(event) => {
              setOpenRouterEnabled(event.target.checked);
              if (!event.target.checked) {
                setStatus("");
              }
            }}
          />
          Fish Audio TTS
          <span className="text-muted">(uses your Fish Audio key)</span>
        </label>
        {openRouterEnabled && (
          <p className="text-xs text-muted">
            Fish Audio TTS enabled. Replies will use the Fish Audio voice for the selected language.
          </p>
        )}
      </div>
      <p role="status">{status}</p>
    </div>
  );
}
