"use client";

import { useEffect, useRef, useState } from "react";

type Recognition = {
  start(): void;
  abort(): void;
  onresult: ((event: {
    resultIndex: number;
    results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
  }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type RecognitionConstructor = new () => Recognition;

export function PlaygroundVoice({
  disabled,
  reply,
  onTranscript,
}: {
  disabled: boolean;
  reply?: string;
  onTranscript: (text: string) => void;
}) {
  const [recognitionType, setRecognitionType] = useState<RecognitionConstructor>();
  const [canPlay, setCanPlay] = useState(false);
  const [listening, setListening] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState("");
  const recognition = useRef<Recognition | null>(null);
  const playback = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    const browser = window as Window & {
      SpeechRecognition?: RecognitionConstructor;
      webkitSpeechRecognition?: RecognitionConstructor;
    };
    const constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    setRecognitionType(() => constructor);
    setCanPlay(Boolean(window.speechSynthesis && window.SpeechSynthesisUtterance));

    return () => {
      const active = recognition.current;
      recognition.current = null;
      active?.abort();
      if (playback.current) {
        playback.current = null;
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function toggleRecognition() {
    const active = recognition.current;
    if (active) {
      recognition.current = null;
      active.abort();
      setListening(false);
      setStatus("Dictation cancelled.");
      return;
    }
    if (!recognitionType || disabled) return;

    if (playback.current) {
      playback.current = null;
      window.speechSynthesis.cancel();
      setPlaying(false);
    }

    const capture = new recognitionType();
    recognition.current = capture;
    capture.onresult = ({ resultIndex, results }) => {
      if (recognition.current !== capture) return;
      const transcript = Array.from(results)
        .slice(resultIndex)
        .filter((result) => result.isFinal)
        .map((result) => result[0]?.transcript.trim())
        .filter(Boolean)
        .join(" ");
      if (transcript) {
        onTranscript(transcript);
        setStatus("Review your transcript before sending.");
      }
    };
    capture.onerror = ({ error }) => {
      if (recognition.current !== capture) return;
      setStatus(error === "not-allowed"
        ? "Microphone permission was denied. You can still type."
        : "Dictation is unavailable. You can still type.");
    };
    capture.onend = () => {
      if (recognition.current !== capture) return;
      recognition.current = null;
      setListening(false);
      setStatus((current) => current === "Listening…" ? "Dictation ended." : current);
    };
    try {
      capture.start();
      setListening(true);
      setStatus("Listening…");
    } catch {
      recognition.current = null;
      setStatus("Couldn't start dictation. You can still type.");
    }
  }

  function togglePlayback() {
    if (playback.current) {
      playback.current = null;
      window.speechSynthesis.cancel();
      setPlaying(false);
      return;
    }
    if (!reply || listening) return;

    const utterance = new SpeechSynthesisUtterance(reply);
    playback.current = utterance;
    const finish = (event: Event) => {
      if (playback.current !== utterance) return;
      playback.current = null;
      setPlaying(false);
      if (event.type === "error") setStatus("Playback is unavailable. You can still read the reply.");
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    setStatus("");
    setPlaying(true);
    window.speechSynthesis.speak(utterance);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs text-muted">
      {recognitionType && (
        <button type="button" className="btn btn-ghost btn-sm" disabled={disabled && !listening} onClick={toggleRecognition}>
          {listening ? "Cancel dictation" : "Dictate"}
        </button>
      )}
      {canPlay && (reply || playing) && (
        <button type="button" className="btn btn-ghost btn-sm" disabled={listening} onClick={togglePlayback}>
          {playing ? "Stop playback" : "Read latest reply"}
        </button>
      )}
      <p>{recognitionType ? "Dictation may send audio to your browser’s speech service." : "Dictation is unavailable in this browser."}</p>
      <p role="status">{status}</p>
    </div>
  );
}
