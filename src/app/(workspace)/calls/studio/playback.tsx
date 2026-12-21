"use client";
import { useEffect, useRef, useState } from "react";
import { voices, type VoiceProfile } from "@/lib/employee-brief";
import { PublicVoice } from "@/components/chat/public-voice";
import { channels } from "@/lib/operations/routing";

export function Broadcast({
  message,
  profile,
  voiceId,
}: {
  message: string;
  profile: VoiceProfile;
  voiceId?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const sample = useRef<HTMLAudioElement | null>(null);
  const fish = useRef<HTMLAudioElement | null>(null);
  const [status, setStatus] = useState("");
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  useEffect(
    () => () => {
      if (sample.current) {
        sample.current.onended = sample.current.onerror = null;
        sample.current.pause();
        sample.current = null;
      }
      if (fish.current) {
        fish.current.onended = fish.current.onerror = null;
        fish.current.pause();
        fish.current = null;
      }
      if (current.current) {
        current.current.onend = null;
        current.current.onerror = null;
        window.speechSynthesis.cancel();
      }
    },
    [],
  );
  function complete(elapsed: number) {
    const form = ref.current?.form;
    if (!form) return;
    const duration = form.elements.namedItem("seconds") as HTMLInputElement;
    duration.value = String(Math.max(1, Math.ceil(elapsed)));
    const result = form.elements.namedItem("result") as HTMLSelectElement;
    result.value = "answered";
    setStatus("Playback complete. Saving…");
    form.requestSubmit();
  }
  function playSample() {
    if (current.current || sample.current || window.speechSynthesis?.speaking) {
      setStatus("Wait for playback to finish.");
      return;
    }
    const track = new Audio("/audio/clinic-sample.wav");
    sample.current = track;
    const failed = () => {
      if (sample.current !== track) return;
      sample.current = null;
      setStatus("Sample unavailable. No delivery recorded.");
    };
    track.onerror = failed;
    track.onended = () => {
      if (sample.current !== track) return;
      sample.current = null;
      complete(track.duration);
    };
    setStatus("Playing offline sample…");
    void track.play().catch(failed);
  }
  function playDevice() {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setStatus("Playback unavailable. Use the text announcement.");
      return;
    }
    if (window.speechSynthesis.speaking || current.current || sample.current) {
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
      complete((performance.now() - started) / 1000);
    };
    line.onerror = () => {
      current.current = null;
      setStatus("No delivery recorded. Retry or choose a test outcome.");
    };
    setStatus("Playing locally…");
    window.speechSynthesis.speak(line);
  }
  function playFish(characterId: string) {
    if (current.current || sample.current || fish.current || window.speechSynthesis?.speaking) {
      setStatus("Wait for playback to finish.");
      return;
    }
    const started = performance.now();
    const stop = () => {
      const audio = fish.current;
      fish.current = null;
      if (audio) {
        audio.onended = audio.onerror = null;
        audio.pause();
        window.URL.revokeObjectURL(audio.src);
      }
    };
    setStatus("Preparing Fish Audio voice…");
    fetch("/api/voice/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: message, voice: characterId }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("tts_unavailable");
        return response.blob();
      })
      .then((blob) => {
        const audio = new Audio(window.URL.createObjectURL(blob));
        fish.current = audio;
        audio.onended = () => {
          if (fish.current !== audio) return;
          stop();
          complete((performance.now() - started) / 1000);
        };
        audio.onerror = () => {
          if (fish.current !== audio) return;
          stop();
          setStatus("Fish Audio playback failed. Retry or choose a test outcome.");
        };
        setStatus("Playing Fish Audio voice…");
        return audio.play().catch(() => {
          if (fish.current === audio) stop();
          setStatus("Fish Audio playback blocked. Retry or choose a test outcome.");
        });
      })
      .catch(() => {
        // No Fish Audio key or the request failed: fall back to the device voice.
        playDevice();
      });
  }
  function play() {
    if (voiceId) playFish(voiceId);
    else playDevice();
  }
  return (
    <>
      <button type="button" ref={ref} className="btn btn-primary btn-sm" onClick={play}>
        Play announcement
      </button>
      {message === "The clinic opens at nine tomorrow." && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={playSample}>
          Play offline sample
        </button>
      )}
      <span className="text-xs" role="status">
        {status}
      </span>
    </>
  );
}
export function MediaPreview() {
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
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
      <p>
        Test text and speech while switching video on and off. The test echoes the last message until you
        leave this panel.
      </p>
      <label className="field-label">
        Test message
        <input
          className="input"
          id="chat-message-public"
          value={draft}
          maxLength={240}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={!draft.trim()}
        onClick={() => {
          setReply(draft.trim());
          setDraft("");
        }}
      >
        Send local test
      </button>
      {reply && <p className="break-words">Local echo · {reply}</p>}
      <PublicVoice
        disabled={false}
        reply={reply}
        onText={(text) => setDraft((old) => [old, text].filter(Boolean).join(" ").slice(0, 240))}
      />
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
