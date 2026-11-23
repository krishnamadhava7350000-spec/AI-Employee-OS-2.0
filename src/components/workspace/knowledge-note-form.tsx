"use client";

import { useEffect, useRef, useState } from "react";
import { SubmitButton } from "@/components/submit-button";
import {
  getDictationLanguages,
  getSpeechRecognition,
  type Recognition,
  type RecognitionConstructor,
} from "@/lib/browser-speech";
import { MAX_EXTRACTED_CHARS } from "@/lib/validation/knowledge";

export function KnowledgeNoteForm({
  saveAction,
}: {
  saveAction: (formData: FormData) => Promise<void>;
}) {
  const [recognitionType, setRecognitionType] = useState<RecognitionConstructor>();
  const [languages, setLanguages] = useState<string[]>([]);
  const [language, setLanguage] = useState("");
  const [captureState, setCaptureState] = useState<"idle" | "listening" | "finishing">("idle");
  const [status, setStatus] = useState("");
  const content = useRef<HTMLTextAreaElement>(null);
  const recognition = useRef<Recognition | null>(null);

  useEffect(() => {
    setRecognitionType(() => getSpeechRecognition());
    setLanguages(getDictationLanguages());
    return () => {
      const active = recognition.current;
      recognition.current = null;
      active?.abort();
    };
  }, []);

  function startRecording() {
    if (!recognitionType || recognition.current) return;
    const capture = new recognitionType();
    capture.continuous = true;
    capture.interimResults = false;
    if (language) capture.lang = language;
    let failed = false;
    let hasTranscript = false;
    recognition.current = capture;

    capture.onresult = ({ resultIndex, results }) => {
      if (recognition.current !== capture || !content.current) return;
      const transcript = Array.from(results)
        .slice(resultIndex)
        .filter((result) => result.isFinal)
        .map((result) => result[0]?.transcript.trim())
        .filter(Boolean)
        .join(" ");
      if (!transcript) return;
      hasTranscript = true;
      const draft = content.current.value;
      content.current.value = `${draft}${draft && !/\s$/.test(draft) ? " " : ""}${transcript}`
        .slice(0, MAX_EXTRACTED_CHARS);
    };
    capture.onerror = ({ error }) => {
      if (recognition.current !== capture) return;
      failed = true;
      setStatus(error === "not-allowed"
        ? "Microphone access was denied. You can still type or paste the note."
        : "Dictation stopped before finishing. Review any captured text or continue typing.");
    };
    capture.onend = () => {
      if (recognition.current !== capture) return;
      recognition.current = null;
      setCaptureState("idle");
      if (!failed) {
        setStatus(hasTranscript
          ? "Review the transcript, especially names and prices, then save it."
          : "No speech was transcribed. Try recording again or type the note.");
      }
    };
    try {
      capture.start();
      setCaptureState("listening");
      setStatus("Listening…");
    } catch {
      recognition.current = null;
      setStatus("Couldn’t start dictation. You can still type or paste the note.");
    }
  }

  function stopRecording() {
    if (!recognition.current || captureState !== "listening") return;
    setCaptureState("finishing");
    setStatus("Finishing the transcript…");
    recognition.current.stop();
  }

  return (
    <form
      action={saveAction}
      className="space-y-4 p-5"
      onSubmit={(event) => {
        if (recognition.current) event.preventDefault();
      }}
    >
      <div>
        <label className="field-label" htmlFor="text-title">Title</label>
        <input id="text-title" name="title" className="input" minLength={2} maxLength={160} required />
      </div>
      {recognitionType && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="knowledge-language" className="field-label">Dictation language</label>
              <select
                id="knowledge-language"
                className="input"
                value={language}
                disabled={captureState !== "idle"}
                onChange={(event) => setLanguage(event.target.value)}
              >
                <option value="">Browser default</option>
                {languages.map((code) => (
                  <option key={code} value={code}>
                    {new Intl.DisplayNames(["en"], { type: "language" }).of(code)}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={captureState === "finishing"}
              onClick={captureState === "idle" ? startRecording : stopRecording}
            >
              {captureState === "idle" ? "Record voice note" : "Stop recording"}
            </button>
          </div>
          <p className="text-[11px] text-muted">
            Dictation may use your browser’s speech service. Knowledge stores the text you save.
          </p>
        </div>
      )}
      <div>
        <label className="field-label" htmlFor="text-content">Content</label>
        <textarea
          ref={content}
          id="text-content"
          name="content"
          className="input min-h-[190px] resize-y"
          minLength={20}
          maxLength={MAX_EXTRACTED_CHARS}
          placeholder="Add product details, prices, policies or FAQs…"
          required
        />
        {status && <p role="status" className="mt-2 text-xs text-muted">{status}</p>}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10.5px] leading-relaxed text-faint">
          The note becomes searchable after indexing.
        </p>
        <fieldset disabled={captureState !== "idle"}>
          <SubmitButton className="btn btn-primary btn-sm shrink-0" pendingLabel="Indexing…">
            Add knowledge
          </SubmitButton>
        </fieldset>
      </div>
    </form>
  );
}
