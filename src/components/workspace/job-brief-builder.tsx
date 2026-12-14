"use client";

import { TeluguBrief } from "./telugu-brief";
import { useEffect, useRef, useState } from "react";
import { getSpeechRecognition, type Recognition } from "@/lib/browser-speech";
import { draftFromBrief, fields, voices, type BriefDraft } from "@/lib/employee-brief";

const example = "Create a calm receptionist named Anika for our clinic. Handle appointments in Telugu and English. Ask for name, phone number and preferred date.";

export function JobBriefBuilder({ onApply, localOrganization }: { localOrganization?: string; onApply: (draft: BriefDraft) => void }) {
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<BriefDraft>();
  const [error, setError] = useState("");
  const [language, setLanguage] = useState("te-IN");
  const [listening, setListening] = useState(false);
  const [recordingBrief, setRecordingBrief] = useState(false);
  const busy = listening || recordingBrief;
  const active = useRef<Recognition | null>(null);

  useEffect(() => () => {
    const recording = active.current;
    active.current = null;
    recording?.abort();
  }, []);

  function change(value: string) {
    setText(value);
    setError("");
    setPreview(undefined);
  }

  function appendTranscript(transcript: string) {
    const next = [text, transcript].filter(Boolean).join(" ");
    if (next.length > 1200) setError("That recording exceeds the limit. Try a shorter brief.");
    else change(next);
  }

  function dictate() {
    setError("");
    if (active.current) {
      const recording = active.current;
      active.current = null;
      setListening(false);
      recording.abort();
      return;
    }
    const RecognitionApi = getSpeechRecognition();
    if (!RecognitionApi) {
      setError("This browser does not support dictation. Type the brief instead.");
      return;
    }
    try {
      const recording = new RecognitionApi();
      recording.lang = language;
      recording.interimResults = false;
      recording.continuous = false;
      recording.onresult = (event) => {
        if (active.current !== recording) return;
        const transcript = event.results[event.resultIndex]?.[0]?.transcript.trim();
        if (!transcript) return;
        appendTranscript(transcript);
      };
      recording.onerror = () => {
        if (active.current !== recording) return;
        setError("Dictation failed. Check microphone access or type the brief.");
        active.current = null;
        setListening(false);
      };
      recording.onend = () => {
        if (active.current !== recording) return;
        active.current = null;
        setListening(false);
      };
      active.current = recording;
      setListening(true);
      recording.start();
    } catch {
      active.current = null;
      setListening(false);
      setError("Dictation is unavailable. Type the brief instead.");
    }
  }

  return (
    <section className="workspace-feature p-4 sm:p-6" aria-labelledby="brief-heading">
      <h2 className="text-lg font-semibold" id="brief-heading">Describe the job</h2>
      <p className="mt-1 text-sm text-muted">Try appointments, reception, sales or support. The builder matches keywords on this device. Leave out private details.</p>
      <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <label className="field-label" htmlFor="job-brief">Job brief</label>
          <textarea id="job-brief" className="input min-h-[132px] resize-y" maxLength={1200}
            value={text} onChange={(event) => change(event.target.value)} readOnly={busy}
            placeholder="Describe the role, languages, voice and details to ask for." />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy}
              onClick={() => {
                try { setPreview(draftFromBrief(text)); setError(""); }
                catch (e) { setError((e as Error).message); }
              }}>Build draft</button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => change(example)}>Use example</button>
          </div>
          <details open={listening || undefined} className="text-sm">
            <summary className="cursor-pointer font-medium">Voice dictation</summary>
            <p className="my-2 text-muted">Your browser may send audio to its speech service. Allow microphone access only if you agree.</p>
            <div className="flex flex-wrap items-center gap-2">
              <select className="input max-w-40" aria-label="Dictation language" disabled={busy}
                value={language} onChange={(event) => setLanguage(event.target.value)}>
                <option value="te-IN">తెలుగు</option>
                <option value="en-IN">English (India)</option>
                <option value="hi-IN">हिन्दी</option>
              </select>
              <button type="button" className="btn btn-ghost btn-sm" disabled={recordingBrief} onClick={dictate}>
                {listening ? "Cancel recording" : "Dictate brief"}
              </button>
            </div>
          </details>
          {localOrganization && <TeluguBrief organizationId={localOrganization} disabled={listening}
            onBusy={setRecordingBrief} onText={appendTranscript} />}
          {error && <p role="alert" className="notice notice-error">{error}</p>}
        </div>
        <div aria-live="polite" className="panel min-w-0 space-y-3 break-words p-4 text-sm">
          <span className="badge">Draft preview</span>
          {preview ? (
            <>
              <h3 className="text-base font-semibold">{preview.name} · {preview.roleTitle}</h3>
              <p>{preview.greeting}</p>
              <p>{voices[preview.voiceProfile].label} · {preview.languages.join(", ")}</p>
              <p>{preview.captureFields.map((key) => fields[key].label).join(" · ") || "No details requested"}</p>
              <p className="text-muted">Applying replaces the profile, script and requested fields. Tools, knowledge and widget settings stay as you set them.</p>
              <button type="button" disabled={busy} className="btn btn-primary btn-sm"
                onClick={() => { onApply(preview); setPreview(undefined); }}>Apply to form</button>
            </>
          ) : (
            <p className="text-muted">Preview a profile here or use the templates below. Review the settings and choose Create employee to save a private draft.</p>
          )}
        </div>
      </div>
    </section>
  );
}
