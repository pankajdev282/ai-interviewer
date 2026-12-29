import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  EyeOff,
  Keyboard,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  PhoneOff,
  RotateCcw,
  Send,
  Square,
  Volume2,
  X,
} from "lucide-react";
import { Captions } from "../components/Captions";
import { StatusBadge } from "../components/StatusBadge";
import { Timer } from "../components/Timer";
import {
  endSession,
  issueRtcTicket,
  recordTabEvent,
  startSession,
  submitAnswer,
} from "../lib/api";
import { VoiceSessionClient } from "../lib/voiceClient";
import {
  PHASE_LABELS,
  PHASE_SEQUENCE,
  type BotState,
  type InterviewMode,
  type InterviewPhase,
  type SessionCredentials,
  type TranscriptEntry,
} from "../types";

interface InterviewProps {
  creds: SessionCredentials;
  initialMode: InterviewMode;
  jobTitle: string;
  onComplete: () => void;
}

export function Interview({ creds, initialMode, jobTitle, onComplete }: InterviewProps) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const voiceRef = useRef<VoiceSessionClient | null>(null);
  const idCounter = useRef(0);
  const hiddenAtRef = useRef<number | null>(null);
  const lastEventAtRef = useRef<number>(0);

  const [mode, setMode] = useState<InterviewMode>(initialMode);
  const [phase, setPhase] = useState<InterviewPhase>("intro");
  const [botState, setBotState] = useState<BotState>("connecting");
  const [remaining, setRemaining] = useState<number>(18 * 60);
  const [showTypeBox, setShowTypeBox] = useState(initialMode === "text");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [entries, setEntries] = useState<TranscriptEntry[]>([]);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(Boolean(document.fullscreenElement));
  const [tabSwitchCount, setTabSwitchCount] = useState(0);

  const nextId = (prefix: string) => {
    idCounter.current += 1;
    return `${prefix}_${idCounter.current}`;
  };

  const upsertCaption = useCallback(
    (role: "interviewer" | "candidate", text: string, final: boolean) => {
      if (!text.trim() && final) {
        // Clear cancelled interim preview
        setEntries((prev) =>
          prev.length > 0 && prev[prev.length - 1].role === role && !prev[prev.length - 1].final
            ? prev.slice(0, -1)
            : prev
        );
        return;
      }
      setEntries((prev) => {
        if (
          prev.length > 0 &&
          prev[prev.length - 1].role === role &&
          !prev[prev.length - 1].final
        ) {
          const copy = [...prev];
          copy[copy.length - 1] = { ...copy[copy.length - 1], text, final };
          return copy;
        }
        return [...prev, { id: nextId(role), role, text, final }];
      });
    },
    []
  );

  // Sync browser fullscreen state
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {
      // Browser declined fullscreen
    }
  };

  // Track tab switches and window focus loss (deduped so a single switch counts once)
  useEffect(() => {
    const logEvent = (
      eventType: "tab_switch" | "window_blur",
      durationMs?: number
    ) => {
      const now = Date.now();
      if (eventType === "window_blur" && now - lastEventAtRef.current < 1500) {
        return;
      }
      lastEventAtRef.current = now;
      setTabSwitchCount((c) => c + 1);
      setNotice("Tab switch recorded and will appear in your report.");
      recordTabEvent(creds, eventType, durationMs)
        .then((res) => setTabSwitchCount(res.count))
        .catch(() => {});
    };

    const handleVisibility = () => {
      if (document.hidden) {
        hiddenAtRef.current = Date.now();
        lastEventAtRef.current = hiddenAtRef.current;
      } else if (hiddenAtRef.current !== null) {
        const durationMs = Date.now() - hiddenAtRef.current;
        hiddenAtRef.current = null;
        logEvent("tab_switch", durationMs);
      }
    };

    const handleBlur = () => {
      if (!document.hidden && !ending && !confirmEnd) {
        logEvent("window_blur");
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("blur", handleBlur);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("blur", handleBlur);
    };
  }, [creds, ending, confirmEnd]);

  // Local countdown ticker synced with server time_remaining updates
  useEffect(() => {
    if (botState === "paused" || botState === "disconnected" || botState === "connecting") return;
    const id = setInterval(() => {
      setRemaining((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [botState]);

  useEffect(() => {
    let active = true;

    async function bootText() {
      try {
        const res = await startSession(creds, "text");
        if (!active) return;
        setPhase(res.phase);
        setRemaining(res.time_remaining);
        if (res.turns && res.turns.length > 0) {
          setEntries(
            res.turns.map((t) => ({
              id: `turn_${t.seq}`,
              role: t.role,
              text: t.text,
              phase: t.phase,
              final: true,
              timestamp: t.created_at,
            }))
          );
        } else {
          upsertCaption("interviewer", res.reply, true);
        }
        setBotState("listening");
      } catch (err) {
        if (!active) return;
        setNotice(err instanceof Error ? err.message : "Failed to start interview.");
        setBotState("disconnected");
      }
    }

    async function bootVoice() {
      try {
        const ticket = await issueRtcTicket(creds);
        if (!active || !audioRef.current) return;
        const client = new VoiceSessionClient(audioRef.current, {
          onPhase: setPhase,
          onBotState: (nextState) => {
            setBotState(nextState);
            // Keep mic strictly muted unless candidate explicitly pressed Space to answer
            if (nextState !== "answering") {
              client.setMicEnabled(false);
            }
          },
          onCaption: ({ role, text, final }) => upsertCaption(role, text, final),
          onTimeRemaining: setRemaining,
          onNotice: (_code, msg) => setNotice(msg),
          onComplete: () => onComplete(),
          onError: (msg, fatal) => {
            if (!fatal) {
              setNotice(`Audio reconnecting: ${msg}`);
              return;
            }
            setNotice(`${msg} Switched to typed answers so you can keep going.`);
            setMode("text");
            setShowTypeBox(true);
            bootText();
          },
          onDisconnected: () => {
            setBotState("disconnected");
            setNotice(
              "Connection dropped. Your progress is saved — refresh or switch to text mode to resume."
            );
          },
        });
        voiceRef.current = client;
        await client.connect(ticket);
      } catch (err) {
        if (!active) return;
        setNotice(
          `${err instanceof Error ? err.message : "Voice unavailable."} Continuing in typed mode.`
        );
        setMode("text");
        setShowTypeBox(true);
        await bootText();
      }
    }

    if (initialMode === "voice") {
      bootVoice();
    } else {
      bootText();
    }

    return () => {
      active = false;
      voiceRef.current?.disconnect();
      voiceRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [creds.sessionId, creds.token, initialMode]);

  const handleToggleAnswer = useCallback(() => {
    if (mode !== "voice" || !voiceRef.current) return;
    if (botState === "waiting_for_space" || botState === "listening") {
      setNotice(null);
      setBotState("answering");
      voiceRef.current.startAnswer();
    } else if (botState === "answering") {
      setBotState("thinking");
      voiceRef.current.submitAnswer();
    }
  }, [mode, botState]);

  const handleCancelAnswer = useCallback(() => {
    if (mode !== "voice" || !voiceRef.current || botState !== "answering") return;
    voiceRef.current.cancelAnswer();
    setBotState("waiting_for_space");
  }, [mode, botState]);

  // Global Space-bar shortcut for manual answering (ignored when typing in inputs)
  useEffect(() => {
    if (mode !== "voice" || confirmEnd) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "TEXTAREA" ||
          target.tagName === "INPUT" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      handleToggleAnswer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode, confirmEnd, handleToggleAnswer]);

  const handleRepeat = async () => {
    if (mode === "voice" && voiceRef.current) {
      voiceRef.current.setMicEnabled(false);
      voiceRef.current.sendMessage({ type: "repeat_question" });
      return;
    }
    await sendTextAnswer("Can you repeat the question?");
  };

  const sendTextAnswer = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || sending) return;

    if (mode === "voice" && voiceRef.current) {
      setDraft("");
      voiceRef.current.setMicEnabled(false);
      voiceRef.current.sendMessage({ type: "typed_answer", text });
      return;
    }

    setSending(true);
    setDraft("");
    setNotice(null);
    upsertCaption("candidate", text, true);
    setBotState("thinking");

    try {
      const res = await submitAnswer(creds, text);
      setPhase(res.phase);
      setRemaining(res.time_remaining);
      upsertCaption("interviewer", res.reply, true);
      if (res.notice === "llm_fallback") {
        setNotice("Response took longer than expected, so we moved to the next planned question.");
      } else if (res.notice === "english_only") {
        setNotice("Please answer in English.");
      } else if (res.notice === "conduct_warning") {
        setNotice("Please keep the conversation professional.");
      }
      if (res.done) {
        setBotState("ready");
        setTimeout(() => onComplete(), 1200);
      } else {
        setBotState("listening");
      }
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Could not send answer. Please retry.");
      setBotState("listening");
    } finally {
      setSending(false);
    }
  };

  const handleEndInterview = async () => {
    setEnding(true);
    try {
      if (mode === "voice" && voiceRef.current) {
        voiceRef.current.sendMessage({ type: "end_interview" });
        await voiceRef.current.disconnect();
      }
      await endSession(creds);
      onComplete();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Failed to end session.");
      setEnding(false);
      setConfirmEnd(false);
    }
  };

  const currentPhaseIdx = PHASE_SEQUENCE.indexOf(phase);
  const canStartAnswer = mode === "voice" && (botState === "waiting_for_space" || botState === "listening");
  const isAnswering = mode === "voice" && botState === "answering";

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-white/[0.04] p-3 sm:p-4">
      <audio ref={audioRef} autoPlay className="hidden" />

      {/* Top bar: role, phase progress, tab-switch badge, status, timer, fullscreen */}
      <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/12 bg-slate-950/70 px-4 py-2.5 shadow-xs">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-white">{jobTitle}</p>
          <div className="mt-1 hidden items-center gap-1.5 md:flex">
            {PHASE_SEQUENCE.map((p, idx) => {
              const done = idx < currentPhaseIdx;
              const current = idx === currentPhaseIdx;
              return (
                <div key={p} className="flex items-center gap-1.5">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      current
                        ? "bg-sky-300 text-slate-950 text-white"
                        : done
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-white/10 text-slate-400"
                    }`}
                  >
                    {PHASE_LABELS[p]}
                  </span>
                  {idx < PHASE_SEQUENCE.length - 1 && (
                    <span className="h-px w-2 bg-slate-200" />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {tabSwitchCount > 0 && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800"
              title="Recorded tab or window switches during this interview"
            >
              <EyeOff className="h-3.5 w-3.5" />
              Switches: {tabSwitchCount}
            </span>
          )}
          <StatusBadge state={botState} />
          <Timer remainingSeconds={remaining} />
          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-slate-950/70 text-slate-300 hover:bg-white/[0.04]"
            title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {notice && (
        <div className="mb-3 flex shrink-0 items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-amber-700 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main full-height split workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Interviewer Presence + Space Push-to-Answer Control */}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs lg:col-span-4">
          <div className="relative flex h-44 w-44 items-center justify-center">
            {(botState === "speaking" || isAnswering) && (
              <div
                className={`absolute inset-0 rounded-full ${
                  isAnswering ? "bg-rose-400/25" : "bg-sky-400/25"
                } animate-orb-pulse`}
              />
            )}
            <div
              className={`relative flex h-32 w-32 items-center justify-center rounded-full shadow-lg transition-all duration-300 ${
                botState === "speaking"
                  ? "bg-gradient-to-br from-sky-500 to-indigo-600"
                  : botState === "thinking"
                    ? "animate-orb-think bg-gradient-to-br from-indigo-500 to-violet-600"
                    : isAnswering
                      ? "bg-gradient-to-br from-rose-500 to-red-600"
                      : canStartAnswer
                        ? "bg-gradient-to-br from-amber-500 to-orange-500"
                        : "bg-gradient-to-br from-slate-400 to-slate-600"
              }`}
            >
              {isAnswering ? (
                <Mic className="h-11 w-11 text-white" />
              ) : canStartAnswer ? (
                <MicOff className="h-11 w-11 text-white" />
              ) : (
                <Volume2 className="h-11 w-11 text-white" />
              )}
            </div>
          </div>

          <p className="mt-5 text-base font-semibold text-white">
            {isAnswering
              ? "Listening to your answer..."
              : canStartAnswer
                ? "Your turn to answer"
                : botState === "speaking"
                  ? "Interviewer is speaking"
                  : botState === "thinking"
                    ? "Evaluating your answer..."
                    : "AI Interviewer"}
          </p>

          <p className="mt-1.5 max-w-xs text-center text-xs leading-relaxed text-slate-400">
            {mode === "voice"
              ? isAnswering
                ? "Speak your full answer. Press Space (or click Stop & Submit) when you finish."
                : canStartAnswer
                  ? "Your mic is muted until you press Space (or click below) to begin answering."
                  : botState === "speaking"
                    ? "Wait until the question finishes — your mic unlocks automatically."
                    : botState === "thinking"
                      ? "Generating the next question or follow-up..."
                      : "Connecting voice stream..."
              : "Text mode active — type your responses on the right."}
          </p>

          {/* Primary Manual Answer Control (Space bar) */}
          {mode === "voice" && (
            <div className="mt-6 flex w-full max-w-xs flex-col items-center gap-2">
              <button
                type="button"
                disabled={!canStartAnswer && !isAnswering}
                onClick={handleToggleAnswer}
                className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:opacity-45 ${
                  isAnswering
                    ? "bg-rose-600 text-white hover:bg-rose-700"
                    : canStartAnswer
                      ? "bg-sky-300 text-slate-950 text-white hover:bg-sky-200"
                      : "bg-slate-200 text-slate-300"
                }`}
              >
                {isAnswering ? (
                  <>
                    <Square className="h-4 w-4 fill-current" />
                    Stop &amp; Submit Answer
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" />
                    Start Answering
                  </>
                )}
              </button>
              <div className="flex items-center gap-2 text-[11px] text-slate-400">
                <span>Shortcut:</span>
                <kbd className="rounded border border-white/20 bg-white/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-200 shadow-2xs">
                  Space
                </kbd>
                <span>{isAnswering ? "to submit" : "to start"}</span>
                {isAnswering && (
                  <button
                    type="button"
                    onClick={handleCancelAnswer}
                    className="ml-1 inline-flex items-center gap-0.5 text-rose-600 hover:underline"
                  >
                    <X className="h-3 w-3" />
                    Discard
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleRepeat}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-slate-950/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.04]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Repeat
            </button>
            {mode === "voice" && (
              <button
                type="button"
                onClick={() => setShowTypeBox((s) => !s)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-slate-950/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.04]"
              >
                <Keyboard className="h-3.5 w-3.5" />
                Type
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmEnd(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
            >
              <PhoneOff className="h-3.5 w-3.5" />
              End
            </button>
          </div>
        </div>

        {/* Right: Captions + Typed Input */}
        <div className="flex min-h-0 flex-col rounded-2xl border border-white/12 bg-white/[0.04]/70 shadow-xs lg:col-span-8">
          <div className="flex items-center justify-between rounded-t-2xl border-b border-white/12 bg-slate-950/70 px-4 py-2.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
              Live Transcript
            </span>
            <span className="text-xs text-slate-400">
              Phase: <strong className="font-medium text-slate-300">{PHASE_LABELS[phase]}</strong>
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            <Captions entries={entries} />
          </div>

          {(showTypeBox || mode === "text") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendTextAnswer(draft);
              }}
              className="flex items-end gap-2 rounded-b-2xl border-t border-white/12 bg-slate-950/70 p-3"
            >
              <textarea
                rows={2}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendTextAnswer(draft);
                  }
                }}
                placeholder="Type your answer (Enter to send, Shift+Enter for newline)..."
                disabled={sending}
                className="flex-1 resize-none rounded-xl border border-white/12 bg-white/[0.04] px-3.5 py-2.5 text-sm text-white placeholder-slate-400 focus:border-indigo-500 focus:bg-slate-950/70 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-sky-300 text-slate-950 px-4 text-sm font-semibold text-white transition hover:bg-sky-200 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
                Send
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Confirm End Modal */}
      {confirmEnd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-slate-950/70 p-6 shadow-xl">
            <h3 className="text-lg font-semibold text-white">End interview now?</h3>
            <p className="mt-2 text-sm text-slate-400">
              We&apos;ll generate your feedback report based on the answers so far. Sessions with
              fewer than 3 scored answers are marked incomplete.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmEnd(false)}
                disabled={ending}
                className="rounded-lg border border-white/12 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-white/[0.04]"
              >
                Keep going
              </button>
              <button
                type="button"
                onClick={handleEndInterview}
                disabled={ending}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {ending ? "Ending..." : "End & get report"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
