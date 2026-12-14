"use client";

import { useEffect, useRef, useState } from "react";

async function samples(clip: Blob) {
  const context = new OfflineAudioContext(1, 1, 16000);
  const audio = await context.decodeAudioData(await clip.arrayBuffer());
  if (audio.length < 1600 || audio.length > 320000) throw Error();
  const pcm = new DataView(new ArrayBuffer(audio.length * 2));
  for (let i = 0; i < audio.length; i++) {
    let value = 0;
    for (let c = 0; c < audio.numberOfChannels; c++) value += audio.getChannelData(c)[i]!;
    pcm.setInt16(
      i * 2,
      Math.max(-32768, Math.min(32767, Math.round((32768 * value) / audio.numberOfChannels))),
      true,
    );
  }
  return pcm.buffer;
}

type Step = "idle" | "permission" | "recording" | "review" | "sending";

export function TeluguBrief({
  organizationId,
  disabled,
  onBusy,
  onText,
}: {
  organizationId: string;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onText: (value: string) => void;
}) {
  const [step, setStep] = useState<Step>("idle");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState("");
  const current = useRef<AbortController | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const clip = useRef<Blob | null>(null);
  useEffect(
    () => () => {
      current.current?.abort();
    },
    [],
  );
  function finish(message = "") {
    current.current?.abort();
    current.current = null;
    recorder.current = null;
    clip.current = null;
    setPreview("");
    setStep("idle");
    onBusy(false);
    setError(message);
  }
  function stop() {
    if (recorder.current?.state === "recording") recorder.current.stop();
  }
  async function start() {
    if (disabled || current.current) return;
    const controller = new AbortController();
    current.current = controller;
    const { signal } = controller;
    setError("");
    setStep("permission");
    onBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      const release = () => stream.getTracks().forEach((t) => t.stop());
      if (signal.aborted) {
        release();
        return;
      }
      signal.addEventListener("abort", release, { once: true });
      const rec = new MediaRecorder(stream);
      recorder.current = rec;
      const parts: Blob[] = [];
      const timer = window.setTimeout(stop, 18000);
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
      rec.ondataavailable = (e) => {
        if (!signal.aborted) parts.push(e.data);
      };
      rec.onerror = () => {
        if (!signal.aborted) finish("Recording failed. You can still type.");
      };
      rec.onstop = () => {
        clearTimeout(timer);
        release();
        if (signal.aborted) return;
        const blob = new Blob(parts, { type: rec.mimeType });
        if (!blob.size) {
          finish("No audio captured. Try again.");
          return;
        }
        clip.current = blob;
        const url = URL.createObjectURL(blob);
        signal.addEventListener("abort", () => URL.revokeObjectURL(url), { once: true });
        setPreview(url);
        setStep("review");
      };
      rec.start();
      setStep("recording");
    } catch {
      if (!signal.aborted) finish("Could not record. Check microphone access or type your brief.");
    }
  }
  async function send() {
    const signal = current.current?.signal;
    if (!signal || !clip.current || step !== "review") return;
    setStep("sending");
    try {
      const body = await samples(clip.current);
      if (signal.aborted) return;
      const result = await fetch("/api/employees/brief-speech", {
        method: "POST",
        signal,
        body,
        redirect: "error",
        headers: { "Content-Type": "application/octet-stream", "X-Workspace-Id": organizationId },
      });
      if (signal.aborted) return;
      if (result.status === 429) return finish("Too many recordings. Try again in one minute.");
      if (result.status === 422)
        return finish("No clear Telugu speech detected. Try again or type the brief.");
      if (!result.ok) throw Error();
      const { text } = await result.json();
      if (signal.aborted) return;
      onText(text);
      finish();
    } catch {
      if (!signal.aborted)
        finish("Transcription failed. Your existing brief is unchanged. Try again or type.");
    }
  }
  return (
    <div className="mt-4 space-y-2 border-t pt-3">
      <strong>Telugu recording · తెలుగు</strong>
      <p>
        Record up to 18 seconds on this device. Review it before sending it to your workspace server for
        transcription. Use only your own voice and leave out private details.
      </p>
      <div role="status">
        {step === "permission"
          ? "Waiting for microphone permission…"
          : step === "recording"
            ? "Recording…"
            : step === "sending"
              ? "Transcribing…"
              : null}
      </div>
      {step === "review" && (
        <audio
          aria-label="Review your Telugu recording"
          className="w-full max-w-full"
          controls
          src={preview}
        />
      )}
      <div className="flex flex-wrap gap-2">
        {step === "idle" && (
          <button className="btn btn-ghost btn-sm" type="button" disabled={disabled} onClick={start}>
            Record Telugu brief
          </button>
        )}
        {step === "recording" && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={stop}>
            Stop and review
          </button>
        )}
        {step === "review" && (
          <button className="btn btn-primary btn-sm" type="button" onClick={send}>
            Send for transcription
          </button>
        )}
        {step !== "idle" && (
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => finish()}>
            {step === "sending" ? "Cancel transcription" : "Discard recording"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="notice notice-error">
          {error}
        </p>
      )}
    </div>
  );
}
