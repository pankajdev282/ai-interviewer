import { useEffect, useState } from "react";
import { LogIn, LogOut } from "lucide-react";
import {
  clearCredentials,
  getCurrentUser,
  getSessionStatus,
  loadAuthToken,
  loadCredentials,
  logoutUser,
  type UserProfile,
} from "./lib/api";
import { Auth } from "./pages/Auth";
import { DeviceCheck } from "./pages/DeviceCheck";
import { Interview } from "./pages/Interview";
import { Landing } from "./pages/Landing";
import { Report } from "./pages/Report";
import { Setup } from "./pages/Setup";
import type { InterviewMode, SessionCredentials, SessionStatusResponse } from "./types";

type Step = "landing" | "setup" | "auth" | "device-check" | "interview" | "report";

function stepToPath(step: Step): string {
  switch (step) {
    case "setup":
      return "/setup";
    case "auth":
      return "/login";
    case "device-check":
      return "/device-check";
    case "interview":
      return "/interview";
    case "report":
      return "/report";
    default:
      return "/";
  }
}

function pathToStep(pathname: string): Step {
  if (pathname.startsWith("/setup")) return "setup";
  if (pathname.startsWith("/login")) return "auth";
  if (pathname.startsWith("/device-check")) return "device-check";
  if (pathname.startsWith("/interview")) return "interview";
  if (pathname.startsWith("/report")) return "report";
  return "landing";
}

export default function App() {
  const [step, setStepState] = useState<Step>(() => pathToStep(window.location.pathname));
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(() => !loadAuthToken());
  const [avatarError, setAvatarError] = useState(false);
  const [creds, setCreds] = useState<SessionCredentials | null>(null);
  const [status, setStatus] = useState<SessionStatusResponse | null>(null);
  const [mode, setMode] = useState<InterviewMode>("text");

  const setStep = (next: Step, replace = false) => {
    setStepState(next);
    const target = stepToPath(next);
    if (window.location.pathname !== target) {
      if (replace) window.history.replaceState({}, "", target);
      else window.history.pushState({}, "", target);
    }
  };

  useEffect(() => {
    const onPopState = () => setStepState(pathToStep(window.location.pathname));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // Guard private routes and auth route
  useEffect(() => {
    if (!authReady) return;
    const isPrivate =
      step === "setup" || step === "device-check" || step === "interview" || step === "report";
    if (isPrivate && !user) {
      setStep("auth", true);
      return;
    }
    if (step === "auth" && user) {
      setStep("setup", true);
      return;
    }
    if ((step === "device-check" || step === "interview" || step === "report") && !creds) {
      setStep("setup", true);
    }
  }, [authReady, step, creds, user]);

  useEffect(() => {
    setAvatarError(false);
  }, [user?.avatar_url]);

  const getInitials = (name: string) =>
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part.charAt(0).toUpperCase())
      .join("") || "?";

  // Restore logged-in user across refreshes
  useEffect(() => {
    if (!loadAuthToken()) {
      setAuthReady(true);
      return;
    }
    getCurrentUser()
      .then((profile) => setUser(profile))
      .catch(() => {
        logoutUser();
      })
      .finally(() => {
        setAuthReady(true);
      });
  }, []);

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
    setStep(user ? "setup" : "landing", true);
  };

  const handleGetStarted = () => {
    if (user) {
      setStep("setup");
    } else {
      setStep("auth");
    }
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
    <div
      className={
        isFullscreenInterview
          ? "h-screen w-screen overflow-hidden bg-[#070a0f] text-slate-100"
          : "flex min-h-screen flex-col bg-[#070a0f] text-slate-100"
      }
    >
      {!isFullscreenInterview && step !== "auth" && (
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#070a0f]/80 backdrop-blur-md no-print">
        <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-4 sm:px-6">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-3.5 text-left transition-opacity hover:opacity-85"
          >
            <img
              src="/logo.png"
              alt="Interviewzz logo"
              className="h-11 w-11 object-contain"
            />
            <div>
              <p className="text-xl font-semibold leading-none tracking-tight text-white">
                Interviewzz
              </p>
            </div>
          </button>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            {/* <span className="hidden sm:inline">English · Practice room</span> */}
            {user ? (
              <div className="flex items-center gap-2">
                {user.avatar_url && !avatarError ? (
                  <img
                    src={user.avatar_url}
                    alt={user.full_name}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="h-7 w-7 rounded-full border border-white/20 object-cover"
                  />
                ) : (
                  <div className="flex h-7 w-7 items-center justify-center rounded-full border border-sky-300/30 bg-sky-300/15 text-[11px] font-medium text-sky-100">
                    {getInitials(user.full_name)}
                  </div>
                )}
                <span className="hidden max-w-[140px] truncate font-medium text-slate-100 sm:inline">
                  {user.full_name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    logoutUser();
                    setUser(null);
                    setStep("landing");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-white/30 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setStep("auth")}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-300 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-200"
              >
                <LogIn className="h-3.5 w-3.5" strokeWidth={1.5} />
                Try for free
              </button>
            )}
          </div>
        </div>
      </header>
      )}

      <main className={isFullscreenInterview ? "h-full w-full" : "flex-1"}>
        {step === "landing" && (
          <Landing
            isAuthenticated={Boolean(user)}
            onGetStarted={handleGetStarted}
          />
        )}

        {step === "auth" && !user && (
          <Auth
            onBack={() => setStep("landing")}
            onSuccess={(profile) => {
              setUser(profile);
              setStep("setup", true);
            }}
          />
        )}

        {step === "setup" && user && (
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

      {!isFullscreenInterview && step !== "auth" && (
        <footer className="relative z-10 border-t border-white/10 bg-[#070a0f]/80 text-slate-400 backdrop-blur-md no-print">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-xs sm:flex-row sm:px-6">
            <div className="flex items-center gap-2.5">
              <img
                src="/logo.png"
                alt="Interviewzz logo"
                className="h-6 w-6 object-contain"
              />
              <span className="font-medium text-slate-200">
                Interviewzz
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={handleReset}
                className="transition-colors hover:text-white"
              >
                Home
              </button>
              <a
                href="#how-it-works"
                onClick={() => {
                  if (step !== "landing") setStep("landing");
                }}
                className="transition-colors hover:text-white"
              >
                How it works
              </a>
              <button
                type="button"
                onClick={handleGetStarted}
                className="transition-colors hover:text-white"
              >
                {user ? "Practice room" : "Try for free"}
              </button>
            </div>

            <p className="font-mono text-[11px] tabular-nums">
              © {new Date().getFullYear()} Interviewzz
            </p>
          </div>
        </footer>
      )}
    </div>
  );
}
