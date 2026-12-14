"use client";
import { useEffect, useRef, useState } from "react";
import { getSpeechRecognition, type Recognition } from "@/lib/browser-speech";
export function PublicVoice({
  disabled,
  onText,
  reply,
}: {
  disabled: boolean;
  onText: (text: string) => void;
  reply?: string;
}) {
  const capture = useRef<Recognition | null>(null);
  const [info, setInfo] = useState(
    "Your browser may use its speech service. Review dictation before sending.",
  );
  const [listening, setListening] = useState(false);
  const speaking = useRef(false);
  useEffect(
    () => () => {
      const c = capture.current;
      capture.current = null;
      c?.abort();
      if (speaking.current) window.speechSynthesis?.cancel();
    },
    [],
  );
  function dictate() {
    if (capture.current) {
      capture.current.abort();
      return;
    }
    const Engine = getSpeechRecognition();
    const fallback = () => {
      capture.current = null;
      setListening(false);
      setInfo("Microphone unavailable. You can still type.");
      document.getElementById("chat-message-public")?.focus();
    };
    if (!Engine) {
      fallback();
      return;
    }
    try {
      if (speaking.current) window.speechSynthesis.cancel();
      const c = new Engine();
      capture.current = c;
      c.continuous = false;
      c.interimResults = false;
      c.lang = navigator.language;
      c.onerror = () => {
        if (capture.current === c) fallback();
      };
      c.onend = () => {
        if (capture.current === c) {
          capture.current = null;
          setListening(false);
          setInfo("Review the text before sending.");
        }
      };
      c.onresult = (e) => {
        if (capture.current === c) {
          const item = e.results[e.resultIndex];
          if (item?.isFinal && item[0]) onText(item[0].transcript);
        }
      };
      setListening(true);
      setInfo("Listening…");
      c.start();
    } catch {
      fallback();
    }
  }
  function read() {
    if (!window.speechSynthesis || !reply) {
      setInfo("Audio unavailable. Read the reply above.");
      return;
    }
    if (speaking.current) {
      window.speechSynthesis.cancel();
      speaking.current = false;
      return;
    }
    const line = new SpeechSynthesisUtterance(reply);
    line.onend = () => {
      speaking.current = false;
      setInfo("Playback finished.");
    };
    line.onerror = () => {
      speaking.current = false;
      setInfo("Playback stopped. Text is available above.");
    };
    speaking.current = true;
    window.speechSynthesis.speak(line);
  }
  return (
    <div className="flex flex-wrap items-center gap-2 px-4 pt-2">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={disabled && !listening}
        onClick={dictate}
      >
        {listening ? "Stop microphone" : "Dictate message"}
      </button>
      {reply && (
        <button type="button" className="btn btn-ghost btn-sm" disabled={listening} onClick={read}>
          Read reply aloud
        </button>
      )}
      <span className="text-xs text-muted" role="status">
        {info}
      </span>
    </div>
  );
}
