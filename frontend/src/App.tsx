import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { clearCredentials, getSessionStatus, loadCredentials } from "./lib/api";
import { DeviceCheck } from "./pages/DeviceCheck";
import { Interview } from "./pages/Interview";
import { Report } from "./pages/Report";
import { Setup } from "./pages/Setup";
import type { InterviewMode, SessionCredentials, SessionStatusResponse } from "./types";

type Step = "setup" | "device-check" | "interview" | "report";

export default function App() {
  const [step, setStep] = useState<Step>("setup");
  const [creds, setCreds] = useState<SessionCredentials | null>(null);
  const [status, setStatus] = useState<SessionStatusResponse | null>(null);
  const [mode, setMode] = useState<InterviewMode>("text");

  // Restore active session across refreshes (Scenario 19)
  useEffect(() => {
    const saved = loadCredentials();
    if (!saved) return;
    getSessionStatus(saved)
      .then((res) => {
        setCreds(saved);
        setStatus(res);
      })
      .catch(() => {
        clearCredentials();
      });
  }, []);

  const handleReset = () => {
    clearCredentials();
    setCreds(null);
    setStatus(null);
    setStep("setup");
  };

  const handleResumeExisting = () => {
    if (!creds || !status) return;
    if (status.status === "completed") {
      setStep("report");
    } else if (status.status === "active" || status.status === "paused") {
      setMode(status.voice_available && status.mode === "voice" ? "voice" : "text");
      setStep("interview");
    } else {
      setStep("device-check");
    }
  };

  const isFullscreenInterview = step === "interview";

  return (
    <div className={isFullscreenInterview ? "h-screen w-screen overflow-hidden bg-slate-50 text-slate-900" : "min-h-screen bg-slate-50 text-slate-900"}>
      {!isFullscreenInterview && (
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/90 backdrop-blur-sm no-print">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-bold leading-none text-slate-900">AI Interviewer</p>
              <p className="mt-0.5 text-[11px] text-slate-400">Practice technical interviews</p>
            </div>
          </button>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="hidden sm:inline">English · Practice Mode</span>
          </div>
        </div>
      </header>
      )}

      <main className={isFullscreenInterview ? "h-full w-full" : undefined}>
        {step === "setup" && (
          <Setup
            existingSession={status}
            onResumeExisting={handleResumeExisting}
            onDiscardExisting={handleReset}
            onReady={(newCreds, newStatus) => {
              setCreds(newCreds);
              setStatus(newStatus);
              setStep("device-check");
            }}
          />
        )}

        {step === "device-check" && creds && status && (
          <DeviceCheck
            status={status}
            onBack={() => setStep("setup")}
            onStart={(chosenMode) => {
              // Enter browser fullscreen from the user click gesture (graceful fallback if blocked)
              if (document.documentElement.requestFullscreen && !document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(() => {});
              }
              setMode(chosenMode);
              setStep("interview");
            }}
          />
        )}

        {step === "interview" && creds && (
          <Interview
            creds={creds}
            initialMode={mode}
            jobTitle={status?.summary?.job_title || "Technical Interview"}
            onComplete={() => {
              if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(() => {});
              }
              setStep("report");
            }}
          />
        )}

        {step === "report" && creds && <Report creds={creds} onStartNew={handleReset} />}
      </main>
    </div>
  );
}
