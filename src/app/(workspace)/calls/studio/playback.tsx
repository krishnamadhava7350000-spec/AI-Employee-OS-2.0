"use client";
import { useEffect, useRef, useState } from "react";
import { voices, type VoiceProfile } from "@/lib/employee-brief";
import { channels } from "@/lib/operations/routing";

export function Broadcast({ message, profile }: { message: string; profile: VoiceProfile }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [status, setStatus] = useState("");
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (current.current) {
        current.current.onend = null;
        current.current.onerror = null;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );
  function play() {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus("Playback unavailable. Use the text announcement.");
      return;
    }
    if (window.speechSynthesis.speaking || current.current) {
      setStatus("Wait for playback to finish.");
      return;
    }
    const line = new SpeechSynthesisUtterance(message);
    current.current = line;
    line.rate = voices[profile].rate;
    line.pitch = voices[profile].pitch;
    const started = performance.now();
    line.onend = () => {
      current.current = null;
      const form = ref.current?.form;
      if (!form) return;
      const duration = form.elements.namedItem("seconds") as HTMLInputElement;
      duration.value = String(Math.max(1, Math.ceil((performance.now() - started) / 1000)));
      const result = form.elements.namedItem("result") as HTMLSelectElement;
      result.value = "answered";
      setStatus("Playback complete. Saving…");
      form.requestSubmit();
    };
    line.onerror = () => {
      current.current = null;
      setStatus("No delivery recorded. Retry or choose a test outcome.");
    };
    setStatus("Playing locally…");
    window.speechSynthesis.speak(line);
  }
  return (
    <>
      <button type="button" ref={ref} className="btn btn-primary btn-sm" onClick={play}>
        Play announcement
      </button>
      <span className="text-xs" role="status">
        {status}
      </span>
    </>
  );
}
export function MediaPreview() {
  const [quota, setQuota] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const media = channels(enabled, Number(quota));
  const target = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const element = target.current;
    if (!media.video || !element) return;
    const frame = document.createElement("canvas");
    frame.width = 480;
    frame.height = 120;
    const ctx = frame.getContext("2d");
    if (!frame.captureStream || !ctx) {
      setError(true);
      return;
    }
    const stream = frame.captureStream(20);
    element.srcObject = stream;
    const timer = setInterval(() => {
      ctx.fillStyle = "#0d2530";
      ctx.fillRect(0, 0, 480, 120);
      ctx.fillStyle = "#69dec1";
      for (let i = 0; i < 60; i++) {
        const height = 14 + 60 * Math.pow(Math.sin(Date.now() / 480 + i / 6), 2);
        ctx.fillRect(i * 8, 60 - height / 2, 4, height);
      }
    }, 50);
    return () => {
      clearInterval(timer);
      stream.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
    };
  }, [media.video]);
  return (
    <div className="space-y-2 text-sm">
      <label className="block">
        <input type="checkbox" checked={quota} onChange={(e) => setQuota(e.target.checked)} /> Assign one test
        video slot
      </label>
      <label className="block">
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enable
        synthetic video
      </label>
      {media.video && !error ? (
        <video
          ref={target}
          muted
          autoPlay
          playsInline
          className="w-full rounded-xl"
          aria-label="Test stream"
        />
      ) : (
        <p>Video off · Text and voice remain available</p>
      )}
      <p className="text-xs text-muted">This local stream uses generated frames. It never opens a camera.</p>
    </div>
  );
}
