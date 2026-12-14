"use client";

import { type VoiceProfile } from "@/lib/employee-brief";

import type { CallDirection } from "@/lib/brain/call-rehearsal";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { PublicVoice } from "./public-voice";
import { PlaygroundVoice, type PlaybackControl, type PlaybackPosition } from "./playground-voice";

type Citation = { title: string };

type ReplyAction = {
  id: string;
  status: "awaiting_confirmation" | "executed" | "failed" | "uncertain";
  summary: string;
  token?: string;
  reference?: string;
};

type Reply = {
  text: string;
  citations: Citation[];
  action?: ReplyAction;
  blocked?: boolean;
  endCall?: boolean;
};

type UiMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  citations?: Citation[];
};

export function EmployeeChat({
  mode,
  publicId,
  employeeId,
  revision,
  voiceProfile,
  employeeName,
  greeting,
  compact = false,
  callDirection,
  requestedCallback,
}: {
  mode: "public" | "internal";
  publicId?: string;
  employeeId?: string;
  revision?: number;
  voiceProfile?: VoiceProfile;
  employeeName: string;
  greeting: string;
  compact?: boolean;
  callDirection?: CallDirection;
  requestedCallback?: boolean;
}) {
  const [sessionState, setSessionState] = useState<
    "starting" | "ready" | "unavailable"
  >(mode === "internal" ? "ready" : "starting");
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [conversationId, setConversationId] = useState<string>();
  const [sessionToken, setSessionToken] = useState<string>();
  const [text, setText] = useState("");
  const [dictatedDraft, setDictatedDraft] = useState(false);
  const [dictationActive, setDictationActive] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [pendingAction, setPendingAction] = useState<ReplyAction>();
  const [callEnded, setCallEnded] = useState(false);
  const [rehearsal, setRehearsal] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);
  const sendInFlight = useRef(false);
  const playbackControl = useRef<PlaybackControl>(null);
  const [playingMessageId, setPlayingMessageId] = useState<string | null>(null);
  const [playbackPosition, setPlaybackPosition] = useState<PlaybackPosition | null>(null);

  useEffect(() => {
    if (mode !== "public" || !publicId) return;

    let cancelled = false;
    const start = async () => {
      try {
        const response = await fetch(
          `/api/public/employees/${encodeURIComponent(publicId)}/session`,
          { method: "POST" },
        );
        if (!response.ok) {
          const message = await readError(response);
          throw new Error(message);
        }
        const data = (await response.json()) as { sessionToken?: unknown };
        if (cancelled) return;
        if (typeof data.sessionToken === "string") {
          setSessionToken(data.sessionToken);
        }
        setSessionState("ready");
      } catch (cause) {
        if (cancelled) return;
        setSessionState("unavailable");
        setError(
          cause instanceof Error
            ? cause.message
            : "This chat is not available right now.",
        );
      }
    };

    void start();
    return () => {
      cancelled = true;
    };
  }, [mode, publicId]);

  useEffect(() => {
    logRef.current?.scrollTo({
      top: logRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, pending]);

  const keepTypingInView = useCallback(() => {
    const log = logRef.current;
    if (log && log.scrollHeight - log.scrollTop - log.clientHeight < 96) {
      log.scrollTop = log.scrollHeight;
    }
  }, []);

  const appendReply = (reply: Reply) => {
    if (callDirection && reply.endCall) setCallEnded(true);
    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        text: reply.text,
        citations: reply.citations,
      },
    ]);

    if (reply.action) {
      setPendingAction(
        reply.action.status === "awaiting_confirmation" && reply.action.token
          ? reply.action
          : undefined,
      );
    } else {
      setPendingAction(undefined);
    }
  };

  const confirm = async (action: ReplyAction) => {
    if (pending || !action.token) return;
    const endpoint = mode === "internal"
      ? employeeId && conversationId && `/api/employees/${encodeURIComponent(employeeId)}/confirm`
      : publicId && `/api/public/employees/${encodeURIComponent(publicId)}/confirm`;
    if (!endpoint) {
      setError("That confirmation is no longer available.");
      return;
    }

    setPending(true);
    setError(undefined);
    try {
      const response = await fetch(
        endpoint,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(mode === "public" && sessionToken ? { "x-chat-session": sessionToken } : {}),
          },
          body: JSON.stringify({
            actionId: action.id,
            token: action.token,
            ...(mode === "internal" ? { conversationId } : {}),
          }),
        },
      );

      if (!response.ok) {
        setPendingAction(undefined);
        throw new Error(await readError(response));
      }

      const data = (await response.json()) as { reply: Reply };
      setPendingAction(undefined);
      appendReply(data.reply);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "That confirmation could not be completed.",
      );
    } finally {
      setPending(false);
    }
  };

  const submitDraft = async () => {
    const content = text.trim();

    if (!content || pending || sendInFlight.current || callEnded || dictationActive || sessionState !== "ready") return;

    if (pendingAction && /^confirm$/i.test(content)) {
      if (dictatedDraft) {
        setError("Use the Confirm button to approve this action.");
        return;
      }
      setText("");
      await confirm(pendingAction);
      return;
    }

    setText("");
    setDictatedDraft(false);
    await sendMessage(content);
  };

  const sendMessage = async (content: string) => {
    if (sendInFlight.current || callEnded) return;
    sendInFlight.current = true;
    setError(undefined);
    setPending(true);
    const turnId = crypto.randomUUID();
    setMessages((current) => [
      ...current,
      { id: turnId, role: "user", text: content },
    ]);

    try {
      const endpoint =
        mode === "public"
          ? `/api/public/employees/${encodeURIComponent(publicId ?? "")}/chat`
          : `/api/employees/${encodeURIComponent(employeeId ?? "")}/chat`;

      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(mode === "public" && sessionToken
            ? { "x-chat-session": sessionToken }
            : {}),
        },
        body: JSON.stringify({
          message: content,
          ...(mode === "internal" && revision && { revision }),
          ...(mode === "public" && { turnId }),
          ...(conversationId ? { conversationId } : {}),
          ...(callDirection ? { callDirection } : {}),
          ...(requestedCallback && { requestedCallback }),
        }),
      });

      if (!response.ok) {
        throw new Error(await readError(response));
      }

      const data = (await response.json()) as {
        conversationId?: string;
        reply: Reply;
      };

      if (data.conversationId) setConversationId(data.conversationId);
      appendReply(data.reply);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The message could not be delivered.",
      );
    } finally {
      sendInFlight.current = false;
      setPending(false);
    }
  };

  const addTranscript = (transcript: string) => {
    setDictatedDraft(true);
    setText((draft) => [draft.trimEnd(), transcript].filter(Boolean).join(" ").slice(0, mode === "public" ? 2000 : 4000));
  };

  const disabled = pending || callEnded || sessionState !== "ready";
  function restartRehearsal() {
    setMessages([]);
    setConversationId(undefined);
    setText("");
    setError(undefined);
    setDictatedDraft(false);
    setDictationActive(false);
    setPlayingMessageId(null);
    setPlaybackPosition(null);
    setCallEnded(false);
    setRehearsal((current) => current + 1);
  }
  const latestReply = messages.findLast((message) => message.role === "assistant");
  const speakerButton = (id: string, content: string, label: string) => {
    if (mode !== "internal" || !content.trim()) return null;
    const playing = playingMessageId === id;
    const action = playing ? "Stop playback" : label;
    return (
      <button
        type="button"
        className="playground-speaker"
        aria-label={action}
        title={action}
        disabled={dictationActive}
        onClick={() => playbackControl.current?.toggle(id, content)}
      >
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          {playing ? <rect x="7" y="7" width="10" height="10" rx="1" /> : (
            <path d="M3 9h4l5-4v14l-5-4H3zm12-1a5 5 0 0 1 0 8m3-11a9 9 0 0 1 0 14" />
          )}
        </svg>
      </button>
    );
  };
  const sendButton = (
    <button
      type="submit"
      className="btn btn-primary btn-sm"
      disabled={disabled || dictationActive || !text.trim()}
      aria-label="Send message"
      title="Send message"
    >
      {pending ? "…" : mode === "internal" ? (
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 19V5m-6 6 6-6 6 6" />
        </svg>
      ) : "Send"}
    </button>
  );

  return (
    <section
      className={mode === "internal" ? "chat-shell playground-chat" : compact ? "chat-shell chat-shell-compact" : "chat-shell"}
      aria-label={`Chat with ${employeeName}`}
    >
      <header className="chat-head">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="status-dot" aria-hidden="true" />
            <h2 className="truncate text-[14px] font-medium">{employeeName}</h2>
          </div>
          <p className="mt-1 text-[11px] text-faint">
            {mode === "public"
              ? "AI assistant · actions require your confirmation"
              : "Internal test · same Brain, no public exposure"}
          </p>
        </div>
        <span
          className={
            sessionState === "ready" ? "badge badge-accent" : "badge badge-warn"
          }
        >
          {sessionState === "starting"
            ? "Connecting"
            : sessionState === "ready"
              ? mode === "public"
                ? "Secure session"
                : "Test mode"
              : "Unavailable"}
        </span>
      </header>

      <div className="chat-log" ref={logRef} aria-live="polite">
        <div className="chat-row assistant">
          {mode === "internal" ? <div className="playground-reply">
            <PlaygroundTypedReply
              text={greeting}
              intro
              onProgress={keepTypingInView}
              showImmediately={Boolean(pending || messages.length || playingMessageId)}
              playbackPosition={playbackPosition?.id === "greeting" ? playbackPosition : null}
              speaker={speakerButton("greeting", greeting, "Read greeting aloud")}
            />
          </div> : <div className="chat-bubble">{greeting}</div>}
        </div>

        {messages.map((message) => {
          const position = playbackPosition?.id === message.id ? playbackPosition : null;
          const citations = Boolean(message.citations?.length) && (
            <p className="chat-sources">
              Sources: {message.citations?.map((citation) => citation.title).join(" · ")}
            </p>
          );
          return (
            <div key={message.id} className={`chat-row ${message.role}`}>
              {mode === "internal" && message.role === "assistant" ? (
                <div className="playground-reply">
                  <PlaygroundTypedReply
                    text={message.text}
                    showImmediately={playingMessageId === message.id}
                    playbackPosition={position}
                    onProgress={keepTypingInView}
                    speaker={speakerButton(message.id, message.text, "Read reply aloud")}
                    citations={citations}
                  />
                </div>
              ) : (
                <div className="chat-bubble">
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {citations}
                </div>
              )}
            </div>
          );
        })}

        {pending && (
          <div className="chat-row assistant">
            <div className="chat-typing">Thinking…</div>
          </div>
        )}
      </div>

      {pendingAction && (
        <div className="chat-confirm" role="group" aria-label="Confirm action">
          <div className="min-w-0">
            <p className="eyebrow text-[8.5px]">Confirmation required</p>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              {pendingAction.summary}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm shrink-0"
            disabled={pending}
            onClick={() => void confirm(pendingAction)}
          >
            {pending ? "Confirming…" : "Confirm"}
          </button>
        </div>
      )}

      {error && (
        <p className="chat-error" role="alert">
          {error}
        </p>
      )}

      {callEnded && (
        <div className="notice items-center justify-between">
          <span role="status">Rehearsal ended.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={restartRehearsal}>Start a new rehearsal</button>
        </div>
      )}

      {mode === "public" && <PublicVoice disabled={disabled} onText={addTranscript} reply={latestReply?.text} />}

      <form className={mode === "internal" ? "chat-form flex-col !items-stretch" : "chat-form"} onSubmit={(event) => {
        event.preventDefault();
        void submitDraft();
      }}>
        <label className="sr-only" htmlFor={`chat-message-${mode}`}>
          Message {employeeName}
        </label>
        <textarea
          id={`chat-message-${mode}`}
          className="chat-input"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (!event.target.value.trim()) setDictatedDraft(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            if (!event.repeat) void submitDraft();
          }}
          placeholder={
            callEnded ? "Start a new rehearsal to continue"
              : sessionState === "ready"
              ? "Ask a question or request a teammate…"
              : "Chat is unavailable"
          }
          rows={2}
          maxLength={mode === "public" ? 2000 : 4000}
          disabled={disabled}
        />
        {mode === "internal" ? (
          <PlaygroundVoice
            key={rehearsal}
            voiceProfile={voiceProfile}
            disabled={disabled}
            endAfterReply={callEnded}
            reply={latestReply?.text}
            replyId={latestReply?.id}
            playbackControl={playbackControl}
            onPlaybackChange={setPlayingMessageId}
            onPlaybackPosition={setPlaybackPosition}
            sendButton={sendButton}
            onCaptureChange={setDictationActive}
            onVoiceTurn={(transcript) => {
              const content = transcript.slice(0, 4000).trim();
              if (!content || callEnded) return;
              if (text.trim() || disabled || (pendingAction && /^confirm$/i.test(content))) {
                addTranscript(content);
                if (pendingAction && /^confirm$/i.test(content)) {
                  setError("Use the Confirm button to approve this action.");
                }
                return;
              }
              void sendMessage(content);
            }}
            onTranscript={addTranscript}
          />
        ) : sendButton}
      </form>

      <p className="chat-foot">
        AI assistant. Never share passwords, card numbers or government ids.
        Sensitive actions always ask for confirmation.
      </p>
    </section>
  );
}

function PlaygroundTypedReply({
  text,
  intro = false,
  showImmediately,
  speaker,
  citations,
  playbackPosition,
  onProgress,
}: {
  text: string;
  intro?: boolean;
  showImmediately: boolean;
  speaker: ReactNode;
  citations?: ReactNode;
  playbackPosition: PlaybackPosition | null;
  onProgress: () => void;
}) {
  const [visible, setVisible] = useState("");
  const [typing, setTyping] = useState(false);
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (finished) return;
    if (
      showImmediately ||
      typeof Intl.Segmenter !== "function" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setFinished(true);
      return;
    }

    const letters = Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
    const duration = Math.min(letters.length * 28, 1600);
    const typingAt = performance.now() + (intro ? 800 : 0);
    const started = typingAt + (intro ? 300 : 80);
    let frame: number;
    let previousCount = 0;
    let typingShown = false;

    const reveal = (now: number) => {
      if (!typingShown && now >= typingAt) {
        setTyping(true);
        typingShown = true;
      }
      const progress = duration ? Math.max(0, Math.min(1, (now - started) / duration)) : 1;
      const count = Math.floor(progress * letters.length);
      if (count !== previousCount) {
        setVisible(letters.slice(0, count).join(""));
        previousCount = count;
      }
      if (progress < 1) frame = requestAnimationFrame(reveal);
      else setFinished(true);
    };

    frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
  }, [finished, intro, text, showImmediately]);

  useEffect(() => {
    onProgress();
  }, [typing, visible, finished, onProgress]);

  if (!text.trim() && !citations) return null;
  const complete = finished || showImmediately;
  return (
    <>
      <span className="sr-only">{text}</span>
      {(typing || complete) && (
        <div className="chat-bubble">
          <p className="whitespace-pre-wrap" aria-hidden="true">
            {complete ? <SpokenText text={text} position={playbackPosition} /> : visible || "Typing…"}
            {!complete && visible && (
              <span className="ml-0.5 inline-block h-[1em] w-px translate-y-[0.1em] bg-current motion-safe:animate-pulse" />
            )}
          </p>
          {complete && citations}
        </div>
      )}
      {complete && speaker}
    </>
  );
}

function SpokenText({ text, position }: { text: string; position: PlaybackPosition | null }) {
  if (!position) return text;
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true">
        {text.slice(0, position.start)}
        <mark className="rounded-sm bg-cyan-300/20 text-cyan-100">
          {text.slice(position.start, position.end)}
        </mark>
        <span className="invisible">{text.slice(position.end)}</span>
      </span>
    </>
  );
}

async function readError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown };
    return typeof data.error === "string"
      ? data.error
      : "The request could not be completed.";
  } catch {
    return "The request could not be completed.";
  }
}
