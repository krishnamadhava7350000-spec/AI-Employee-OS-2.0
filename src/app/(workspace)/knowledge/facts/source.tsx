"use client";

import { useRef, useState, useEffect } from "react";
type Kind = "image" | "voice" | "website" | "pdf" | "text";
const formats: Record<Kind, string[]> = {
  image: ["image/png", "image/jpeg"],
  voice: ["audio/wav", "audio/x-wav", "audio/mpeg", "audio/webm"],
  website: ["text/html"],
  pdf: ["application/pdf"],
  text: [],
};

// Template contents remain inert. Never attach, render or navigate imported markup.
function pageText(html: string) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const body = template.content;
  body
    .querySelectorAll("style,script,noscript,iframe,svg,form,nav,template,object,embed,link,meta,[hidden]")
    .forEach((e) => e.remove());
  body.querySelectorAll("br,p,h1,h2,h3,h4,h5,li,div,tr,section").forEach((e) => e.after("\n"));
  return (body.textContent ?? "")
    .split(/\n/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}
export function Source({ organizationId }: { organizationId?: string }) {
  const [kind, setKind] = useState<Kind>("text");
  const [text, setText] = useState("");
  const [digest, setDigest] = useState("");
  const [url, setUrl] = useState("");
  const [notice, setNotice] = useState("");
  const epoch = useRef(0);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  function clear() {
    epoch.current++;
    setText("");
    setDigest("");
    setNotice("");
    setUrl("");
  }
  async function open(file?: File) {
    clear();
    if (!file) return;
    const request = epoch.current;
    const isPdf = kind === "pdf" && (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf"));
    if ((!isPdf && !formats[kind].includes(file.type)) || !file.size || file.size > 5242880) {
      setNotice("Choose a supported file up to 5 MB.");
      return;
    }
    try {
      if (kind === "pdf") {
        setNotice("Extracting reviewable facts from PDF…");
        const body = new FormData();
        body.append("file", file);
        const res = await fetch("/api/knowledge/facts/extract-pdf", {
          method: "POST",
          headers: organizationId ? { "x-workspace-id": organizationId } : {},
          body,
        });
        const payload = (await res.json()) as {
          facts?: string[];
          digest?: string;
          truncated?: boolean;
          error?: string;
        };
        if (request !== epoch.current) return;
        if (!res.ok || !Array.isArray(payload.facts) || !payload.digest) {
          setNotice(payload.error || "Could not extract facts from this PDF.");
          return;
        }
        setText(payload.facts.join("\n"));
        setDigest(payload.digest);
        setNotice(
          payload.truncated
            ? "Loaded the first 500 facts / 30,000 characters. Edit and remove anything unnecessary before submitting."
            : "Review and edit the extracted PDF facts before submitting.",
        );
        return;
      }
      const bytes = await file.arrayBuffer();
      const hash = await crypto.subtle.digest("SHA-256", bytes);
      if (request !== epoch.current) return;
      if (kind === "website") {
        const article = pageText(new TextDecoder().decode(bytes));
        if (!article || article.length > 60000) throw Error();
        setText(article);
      } else {
        setUrl(URL.createObjectURL(file));
      }
      setDigest(Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, "0")).join(""));
    } catch {
      if (request === epoch.current) setNotice("Could not read this source. Try a smaller file over HTTPS.");
    }
  }
  return (
    <>
      <label className="field-label">
        Source type
        <select
          className="input"
          name="source"
          value={kind}
          onChange={(e) => {
            clear();
            setKind(e.target.value as Kind);
          }}
        >
          <option value="text">Text</option>
          <option value="pdf">PDF document</option>
          <option value="image">Image</option>
          <option value="voice">Voice note</option>
          <option value="website">Saved webpage</option>
        </select>
      </label>
      {kind !== "text" && (
        <>
          <p className="text-xs text-muted">
            Choose an authorized{" "}
            {kind === "image"
              ? "PNG or JPEG"
              : kind === "voice"
                ? "WAV, MP3 or WebM recording"
                : kind === "pdf"
                  ? "text-based PDF"
                  : "HTML file"}{" "}
            up to 5 MB.{" "}
            {kind === "website" || kind === "pdf"
              ? "Edit extracted text and remove irrelevant content before submitting."
              : "Review the source and transcribe only the facts needed below."}{" "}
            The original file is discarded; the workspace receives only the reviewed facts and a source fingerprint.
          </p>
          <input
            key={kind}
            className="input"
            type="file"
            aria-label="Local source"
            required
            accept={formats[kind].join(",")}
            onChange={(e) => void open(e.target.files?.[0])}
          />
          {url && kind === "image" && (
            <ImagePreview
              url={url}
              invalid={() => {
                setDigest("");
                setNotice("Invalid image.");
              }}
            />
          )}
          {url && kind === "voice" && (
            <audio
              aria-label="Review voice note"
              controls
              className="w-full"
              src={url}
              onError={() => {
                setDigest("");
                setNotice("Invalid recording.");
              }}
            />
          )}
          {digest && <p className="text-xs text-muted">Fingerprint · {digest.slice(0, 12)}</p>}
          {notice && <p role="alert">{notice}</p>}
          <input type="hidden" name="digest" value={digest} />
        </>
      )}
      <label htmlFor="facts" className="field-label">
        One fact per line
      </label>
      <textarea
        id="facts"
        name="facts"
        required
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="input min-h-[165px] resize-y"
        placeholder="The returns counter opens at 10 am on weekdays."
      />
    </>
  );
}
function ImagePreview({ url, invalid }: { url: string; invalid: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const image = new Image();
    image.onerror = invalid;
    image.onload = () => {
      const c = canvas.current;
      if (!c) return;
      const scale = Math.min(1, 1600 / image.width, 1600 / image.height);
      c.width = Math.max(1, image.width * scale);
      c.height = Math.max(1, image.height * scale);
      c.getContext("2d")?.drawImage(image, 0, 0, c.width, c.height);
    };
    image.src = url;
    return () => {
      image.onerror = null;
      image.onload = null;
    };
  }, [url, invalid]);
  return <canvas className="w-full" aria-label="Review image" ref={canvas} />;
}
