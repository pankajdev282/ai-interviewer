import { useEffect, useRef, useState } from "react";
import { AlertCircle, Loader2, Lock, Mail, User } from "lucide-react";
import { ApiError, loginUser, loginWithGoogle, registerUser, type UserProfile } from "../lib/api";

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
          }) => void;
          renderButton: (
            parent: HTMLElement,
            options: Record<string, unknown>
          ) => void;
        };
      };
    };
  }
}

const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || "").trim();

interface AuthProps {
  onSuccess: (user: UserProfile) => void;
  onBack?: () => void;
}

export function Auth({ onSuccess, onBack }: AuthProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !googleBtnRef.current) return;

    const initGoogleButton = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: async (response) => {
          if (!response.credential) {
            setError("Google did not return a sign-in credential.");
            return;
          }
          setError(null);
          setLoading(true);
          try {
            const data = await loginWithGoogle(response.credential);
            onSuccess(data.user);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Google sign-in failed.");
          } finally {
            setLoading(false);
          }
        },
      });
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: "outline",
        size: "large",
        width: 340,
        text: "continue_with",
        shape: "pill",
      });
    };

    if (window.google?.accounts?.id) {
      initGoogleButton();
      return;
    }

    const scriptId = "google-identity-services";
    let script = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!script) {
      script = document.createElement("script");
      script.id = scriptId;
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", initGoogleButton);
    return () => {
      script?.removeEventListener("load", initGoogleButton);
    };
  }, [onSuccess]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data =
        mode === "login"
          ? await loginUser(email.trim(), password)
          : await registerUser(fullName.trim(), email.trim(), password);
      onSuccess(data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-lg px-4 py-12 sm:px-6">
      <div className="rounded-2xl border border-white/12 bg-slate-950/75 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.5)] backdrop-blur-xl sm:p-10">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/logo.png"
            alt="Interviewzz logo"
            className="mb-4 h-16 w-16 object-contain"
          />
          <h1 className="font-serif text-[28px] font-medium tracking-tight text-white">
            Welcome to Interviewzz
          </h1>
          <div className="relative mt-1.5 grid min-h-[2.5rem] place-items-center text-sm text-slate-400">
            <p
              className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                mode === "login"
                  ? "translate-y-0 opacity-100"
                  : "pointer-events-none -translate-y-1 opacity-0"
              }`}
            >
              Sign in to access your interview practice platform
            </p>
            <p
              className={`col-start-1 row-start-1 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                mode === "register"
                  ? "translate-y-0 opacity-100"
                  : "pointer-events-none translate-y-1 opacity-0"
              }`}
            >
              Create an account to save your resumes and job descriptions
            </p>
          </div>
        </div>

        <div className="relative mb-6 grid grid-cols-2 rounded-xl border border-white/10 bg-white/5 p-1">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-1 left-1 top-1 w-[calc(50%-4px)] rounded-lg bg-sky-300 shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              transform: mode === "login" ? "translateX(0%)" : "translateX(100%)",
            }}
          />
          <button
            type="button"
            onClick={() => {
              setMode("login");
              setError(null);
            }}
            className={`relative z-10 rounded-lg py-1.5 text-sm font-medium transition-colors duration-200 ${
              mode === "login" ? "text-slate-950" : "text-slate-300 hover:text-white"
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("register");
              setError(null);
            }}
            className={`relative z-10 rounded-lg py-1.5 text-sm font-medium transition-colors duration-200 ${
              mode === "register" ? "text-slate-950" : "text-slate-300 hover:text-white"
            }`}
          >
            Create account
          </button>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div
            className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              mode === "register"
                ? "mb-4 grid-rows-[1fr] opacity-100"
                : "mb-0 grid-rows-[0fr] opacity-0 pointer-events-none"
            }`}
          >
            <div className="overflow-hidden">
              <label className="mb-1.5 block text-xs font-medium text-slate-300">Full name</label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  required={mode === "register"}
                  disabled={mode !== "register"}
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full rounded-xl border border-white/15 bg-black/40 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-300/60 focus:ring-2 focus:ring-sky-300/20"
                />
              </div>
            </div>
          </div>

          <div className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Email</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-white/15 bg-black/40 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-300/60 focus:ring-2 focus:ring-sky-300/20"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">Password</label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="password"
                required
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === "register" ? "At least 8 characters" : "Enter your password"}
                className="w-full rounded-xl border border-white/15 bg-black/40 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 outline-none focus:border-sky-300/60 focus:ring-2 focus:ring-sky-300/20"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-300 px-4 py-2.5 text-sm font-semibold text-slate-950 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:bg-sky-200 disabled:opacity-60"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span className="relative grid place-items-center">
              <span
                className={`col-start-1 row-start-1 transition-all duration-200 ${
                  mode === "login" ? "opacity-100" : "opacity-0"
                }`}
              >
                Sign in
              </span>
              <span
                className={`col-start-1 row-start-1 transition-all duration-200 ${
                  mode === "register" ? "opacity-100" : "opacity-0"
                }`}
              >
                Create account
              </span>
            </span>
          </button>
          </div>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-white/10" />
          <span className="text-xs font-medium text-slate-500">OR</span>
          <div className="h-px flex-1 bg-white/10" />
        </div>

        {GOOGLE_CLIENT_ID ? (
          <div className="flex justify-center">
            <div ref={googleBtnRef} />
          </div>
        ) : (
          <div className="rounded-xl border border-sky-300/25 bg-sky-300/10 p-3 text-center text-xs text-sky-200">
            Google Sign-In is ready. Set <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code> in{" "}
            <code className="font-mono">frontend/.env</code> and{" "}
            <code className="font-mono">GOOGLE_CLIENT_ID</code> in{" "}
            <code className="font-mono">.env</code> to enable the Google button.
          </div>
        )}
      </div>
    </div>
  );
}
