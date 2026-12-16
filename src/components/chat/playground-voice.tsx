"use client";

import { voices, type VoiceProfile } from "@/lib/employee-brief";

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { watchForSpeech } from "./speech-interruption";
import {
  findVoice,
  getDictationLanguages,
  getSpeechRecognition,
  voiceSamples,
  type Recognition,
  type RecognitionConstructor,
} from "@/lib/browser-speech";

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
  const [language, setLanguage] = useState("");
  const [canPlay, setCanPlay] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [listening, setListening] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const playing = playingId !== null;
  const [voiceSession, setVoiceSession] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState("");
  const [status, setStatus] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const playback = useRef<SpeechSynthesisUtterance | null>(null);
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
    setCanPlay(Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance));
    const loadVoices = () => setAvailableVoices(window.speechSynthesis?.getVoices() ?? []);
    loadVoices();
    window.speechSynthesis?.addEventListener("voiceschanged", loadVoices);

    return () => {
      window.speechSynthesis?.removeEventListener("voiceschanged", loadVoices);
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
    if (!playback.current) return;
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

  const playReply = useCallback((id: string, text: string, resumeListening = false) => {
    if (!text.trim() || recognition.current) return;
    stopPlayback();
    const utterance = new SpeechSynthesisUtterance(text);
    applyVoice(utterance, language);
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
  }, [applyVoice, language, onPlaybackChange, onPlaybackPosition, stopPlayback]);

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
    window.speechSynthesis.cancel();
    const sample = new SpeechSynthesisUtterance(voiceSamples[language] ?? voiceSamples["en-IN"]);
    applyVoice(sample, language);
    window.speechSynthesis.speak(sample);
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
        <section aria-label="Voice conversation" className="playground-voice-console" data-active={voiceSession}>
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
          {voiceSession && playing && <p role="status" className="mt-2">Aria is speaking…</p>}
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
              onChange={(event) => setLanguage(event.target.value)}
            >
              <option value="">Browser default</option>
              {languages.map((code) => (
                <option key={code} value={code}>
                  {languageName(code)}
                </option>
              ))}
            </select>
          </label>
          {canPlay && (
            <button type="button" className="btn btn-ghost btn-sm" disabled={listening} onClick={testVoice}>
              Test voice
            </button>
          )}
        </div>
      )}
      {language && !findVoice(availableVoices, language) && (
        <p>
          No {languageName(language)} voice is installed on this device. It will use the default voice. Install the {languageName(language)} voice pack in your system speech settings to hear it.
        </p>
      )}
      <p role="status">{status}</p>
    </div>
  );
}
