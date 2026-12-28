import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Briefcase,
  CheckCircle2,
  FileText,
  FolderOpen,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import {
  createSession,
  deleteSavedJD,
  deleteSavedResume,
  getHealth,
  getSessionStatus,
  listSavedJDs,
  listSavedResumes,
  saveCredentials,
  saveJDToLibrary,
  saveResumeToLibrary,
} from "../lib/api";
import type {
  HealthResponse,
  SavedJDItem,
  SavedResumeItem,
  SessionCredentials,
  SessionStatusResponse,
} from "../types";

interface SetupProps {
  onReady: (creds: SessionCredentials, status: SessionStatusResponse) => void;
  existingSession: SessionStatusResponse | null;
  onResumeExisting: () => void;
  onDiscardExisting: () => void;
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function Setup({
  onReady,
  existingSession,
  onResumeExisting,
  onDiscardExisting,
}: SetupProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Resume state
  const [resumeMode, setResumeMode] = useState<"upload" | "saved">("upload");
  const [resume, setResume] = useState<File | null>(null);
  const [resumeLabel, setResumeLabel] = useState("");
  const [saveResumeFlag, setSaveResumeFlag] = useState(false);
  const [savedResumes, setSavedResumes] = useState<SavedResumeItem[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState<string | null>(null);
  const [savingResume, setSavingResume] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  // JD state
  const [jdMode, setJdMode] = useState<"paste" | "saved">("paste");
  const [jd, setJd] = useState("");
  const [jdTitle, setJdTitle] = useState("");
  const [jdCompany, setJdCompany] = useState("");
  const [saveJdFlag, setSaveJdFlag] = useState(false);
  const [savedJds, setSavedJds] = useState<SavedJDItem[]>([]);
  const [selectedJdId, setSelectedJdId] = useState<string | null>(null);
  const [savingJd, setSavingJd] = useState(false);

  // General state
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [preparingCreds, setPreparingCreds] = useState<SessionCredentials | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  useEffect(() => {
    getHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
    listSavedResumes()
      .then((items) => {
        setSavedResumes(items);
        if (items.length === 1) setSelectedResumeId(items[0].id);
      })
      .catch(() => {});
    listSavedJDs()
      .then((items) => {
        setSavedJds(items);
        if (items.length === 1) setSelectedJdId(items[0].id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!preparingCreds) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const status = await getSessionStatus(preparingCreds);
        if (cancelled) return;
        if (status.status === "ready") {
          onReady(preparingCreds, status);
          return;
        }
        if (status.status === "failed") {
          setError(status.error_message || "Could not prepare your interview plan. Please retry.");
          setPreparingCreds(null);
          setSubmitting(false);
          return;
        }
        setTimeout(poll, 1500);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Lost connection while preparing.");
          setPreparingCreds(null);
          setSubmitting(false);
        }
      }
    };
    const timer = setTimeout(poll, 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [preparingCreds, onReady]);

  const acceptFile = (file: File | undefined | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".pdf") && !lower.endsWith(".docx")) {
      setError("Please upload a PDF or DOCX resume file.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError("Resume must be smaller than 5 MB.");
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setResume(file);
    setSelectedResumeId(null);
    if (!resumeLabel.trim()) {
      setResumeLabel(file.name.replace(/\.(pdf|docx)$/i, ""));
    }
  };

  const handleSaveResumeNow = async () => {
    if (!resume) return;
    setError(null);
    setSuccessMsg(null);
    setSavingResume(true);
    try {
      const saved = await saveResumeToLibrary(resume, resumeLabel || undefined);
      setSavedResumes((prev) => [saved, ...prev]);
      setSelectedResumeId(saved.id);
      setResumeMode("saved");
      setSaveResumeFlag(false);
      setSuccessMsg(`Saved resume "${saved.label}" to your library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save resume.");
    } finally {
      setSavingResume(false);
    }
  };

  const handleDeleteResume = async (id: string) => {
    try {
      await deleteSavedResume(id);
      setSavedResumes((prev) => prev.filter((r) => r.id !== id));
      if (selectedResumeId === id) setSelectedResumeId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete saved resume.");
    }
  };

  const handleSaveJdNow = async () => {
    const trimmed = jd.trim();
    if (trimmed.length < 100) {
      setError("Paste a job description of at least 100 characters before saving.");
      return;
    }
    const title = jdTitle.trim() || trimmed.split("\n")[0].trim().slice(0, 80) || "Saved JD";
    setError(null);
    setSuccessMsg(null);
    setSavingJd(true);
    try {
      const saved = await saveJDToLibrary(title, trimmed, jdCompany.trim() || undefined);
      setSavedJds((prev) => [saved, ...prev]);
      setSelectedJdId(saved.id);
      setJdMode("saved");
      setSaveJdFlag(false);
      setSuccessMsg(`Saved job description "${saved.title}" to your library.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save job description.");
    } finally {
      setSavingJd(false);
    }
  };

  const handleDeleteJd = async (id: string) => {
    try {
      await deleteSavedJD(id);
      setSavedJds((prev) => prev.filter((j) => j.id !== id));
      if (selectedJdId === id) setSelectedJdId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete saved job description.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const usingSavedResume =
      (resumeMode === "saved" && selectedResumeId) ||
      (!resume && selectedResumeId);
    if (!usingSavedResume && !resume) {
      setError(
        resumeMode === "saved"
          ? savedResumes.length === 0
            ? "No saved resumes found. Upload a PDF or DOCX resume first."
            : "Click a saved resume card above to select it."
          : "Upload a resume (PDF or DOCX) or pick a saved resume."
      );
      return;
    }

    const usingSavedJd =
      (jdMode === "saved" && selectedJdId) ||
      (!jd.trim() && selectedJdId);
    const trimmedJd = jd.trim();
    if (!usingSavedJd) {
      if (trimmedJd.length < 100) {
        setError("Paste a job description of at least 100 characters, or pick a saved JD.");
        return;
      }
      if (trimmedJd.length > 10000) {
        setError("Job description must be under 10,000 characters.");
        return;
      }
    }

    if (!consent) {
      setError("Please confirm consent before starting.");
      return;
    }

    setSubmitting(true);
    try {
      const created = await createSession({
        resume: usingSavedResume ? null : resume,
        resumeId: usingSavedResume ? selectedResumeId : null,
        saveResume: !usingSavedResume && saveResumeFlag,
        resumeLabel,
        jd: usingSavedJd ? undefined : trimmedJd,
        jdId: usingSavedJd ? selectedJdId : null,
        saveJd: !usingSavedJd && saveJdFlag,
        jdTitle,
        jdCompany,
        consent: true,
      });
      const creds: SessionCredentials = {
        sessionId: created.session_id,
        token: created.token,
      };
      saveCredentials(creds);
      setPreparingCreds(creds);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create session.");
      setSubmitting(false);
    }
  };

  if (preparingCreds) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-6 text-center">
        <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-xs">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
          Preparing your interview
        </h2>
        <p className="mt-2 text-sm text-slate-500">
          Parsing your resume and job description, matching skills, and building tailored
          project, technical, and scenario questions with grading rubrics.
        </p>
        <div className="mt-8 w-full max-w-xs space-y-2.5 text-left text-xs text-slate-600">
          {[
            "Extracting text & redacting contact details",
            "Analyzing role requirements & overlap",
            "Generating validated interview plan",
          ].map((label) => (
            <div
              key={label}
              className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 py-2"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
              <span>{label}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <div className="mb-8 text-center">
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
          <Sparkles className="h-3.5 w-3.5" />
          15–20 min AI technical interview
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Practice123 for the role you want
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-slate-500 sm:text-base">
          Upload or reuse a saved resume and job description. Get asked realistic project,
          technical, and scenario questions — and a structured feedback report.
        </p>
      </div>

      {health && (!health.database.includes("connected") || !health.llm_configured) && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">Backend configuration needed</p>
            <ul className="list-disc pl-4 text-xs text-amber-700">
              {health.database !== "connected" && (
                <li>
                  PostgreSQL is not reachable. Start it with <code>docker compose up -d db</code>.
                </li>
              )}
              {!health.llm_configured && (
                <li>
                  Set <code>LLM_FAST_MODEL</code>, <code>LLM_STRONG_MODEL</code>, and your API key
                  in <code>.env</code>.
                </li>
              )}
              {!health.voice_configured && (
                <li>
                  Voice mode needs <code>DEEPGRAM_API_KEY</code> (typed mode still works without
                  it).
                </li>
              )}
            </ul>
          </div>
        </div>
      )}

      {existingSession && existingSession.status !== "failed" && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-4">
          <div className="text-sm text-indigo-900">
            <p className="font-medium">
              {existingSession.status === "completed"
                ? "Your previous feedback report is ready"
                : "You have an interview session in progress"}
            </p>
            <p className="text-xs text-indigo-700">
              {existingSession.summary?.job_title || "Saved session"} · Status:{" "}
              {existingSession.status}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDiscardExisting}
              className="rounded-lg border border-indigo-200 bg-white px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
            >
              Start fresh
            </button>
            <button
              type="button"
              onClick={onResumeExisting}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
            >
              {existingSession.status === "completed" ? "View report" : "Resume"}
            </button>
          </div>
        </div>
      )}

      {successMsg && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <BookmarkCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
      >
        {/* 1. RESUME SECTION */}
        <div>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <label className="text-sm font-medium text-slate-900">
              1. Resume <span className="font-normal text-slate-400">(PDF or DOCX, max 5 MB)</span>
            </label>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setResumeMode("upload")}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  resumeMode === "upload"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Upload className="h-3 w-3" />
                Upload new
              </button>
              <button
                type="button"
                onClick={() => {
                  setResumeMode("saved");
                  if (!selectedResumeId && savedResumes.length > 0) {
                    setSelectedResumeId(savedResumes[0].id);
                  }
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                  resumeMode === "saved"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <FolderOpen className="h-3 w-3" />
                Saved ({savedResumes.length})
              </button>
            </div>
          </div>

          {resumeMode === "upload" ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  acceptFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-7 text-center transition-colors ${
                  dragActive
                    ? "border-indigo-500 bg-indigo-50"
                    : resume
                      ? "border-emerald-300 bg-emerald-50/40"
                      : "border-slate-200 bg-slate-50 hover:border-indigo-300 hover:bg-slate-50/70"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx"
                  className="hidden"
                  onChange={(e) => acceptFile(e.target.files?.[0])}
                />
                {resume ? (
                  <>
                    <CheckCircle2 className="mb-2 h-7 w-7 text-emerald-600" />
                    <p className="text-sm font-medium text-slate-900">{resume.name}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {(resume.size / 1024).toFixed(0)} KB · Click to replace
                    </p>
                  </>
                ) : (
                  <>
                    <Upload className="mb-2 h-7 w-7 text-slate-400" />
                    <p className="text-sm font-medium text-slate-700">
                      Drop your resume here, or click to browse
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Email, phone numbers, and street addresses are redacted before storage/AI
                    </p>
                  </>
                )}
              </div>

              {resume && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <input
                    type="text"
                    value={resumeLabel}
                    onChange={(e) => setResumeLabel(e.target.value)}
                    placeholder="Label (e.g. Backend Engineer Resume)"
                    className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={saveResumeFlag}
                      onChange={(e) => setSaveResumeFlag(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                    />
                    Save on start
                  </label>
                  <button
                    type="button"
                    onClick={handleSaveResumeNow}
                    disabled={savingResume}
                    className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                  >
                    <Bookmark className="h-3.5 w-3.5" />
                    {savingResume ? "Saving..." : "Save now"}
                  </button>
                </div>
              )}
            </div>
          ) : savedResumes.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-6 py-8 text-center text-xs text-slate-500">
              No saved resumes yet. Upload one and click <strong>Save now</strong> or check{" "}
              <strong>Save on start</strong>.
            </div>
          ) : (
            <div className="space-y-2">
              {savedResumes.map((item) => {
                const selected = selectedResumeId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedResumeId(item.id)}
                    className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition ${
                      selected
                        ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/30"
                        : "border-slate-200 bg-slate-50/60 hover:border-indigo-300"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-indigo-600" />
                        <p className="truncate text-sm font-medium text-slate-900">{item.label}</p>
                        {selected && (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-medium text-white">
                            Selected
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {item.filename} · {item.char_count.toLocaleString()} chars (PII redacted)
                      </p>
                      <p className="mt-1 line-clamp-1 text-xs text-slate-400">{item.preview}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteResume(item.id);
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete saved resume"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. JOB DESCRIPTION SECTION */}
        <div>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="jd" className="text-sm font-medium text-slate-900">
              2. Job description
            </label>
            <div className="flex items-center gap-3">
              {jdMode === "paste" && (
                <span
                  className={`font-mono text-xs ${
                    jd.trim().length < 100 || jd.trim().length > 10000
                      ? "text-slate-400"
                      : "text-emerald-600"
                  }`}
                >
                  {jd.trim().length.toLocaleString()} / 10,000
                </span>
              )}
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setJdMode("paste")}
                  className={`rounded-md px-2.5 py-1 transition ${
                    jdMode === "paste"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  Paste new
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setJdMode("saved");
                    if (!selectedJdId && savedJds.length > 0) {
                      setSelectedJdId(savedJds[0].id);
                    }
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    jdMode === "saved"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Briefcase className="h-3 w-3" />
                  Saved ({savedJds.length})
                </button>
              </div>
            </div>
          </div>

          {jdMode === "paste" ? (
            <div className="space-y-3">
              <textarea
                id="jd"
                value={jd}
                onChange={(e) => {
                  setJd(e.target.value);
                  setSelectedJdId(null);
                }}
                rows={6}
                placeholder="Paste the full job description including role title, required skills, and responsibilities..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-900 placeholder-slate-400 transition focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <input
                  type="text"
                  value={jdTitle}
                  onChange={(e) => setJdTitle(e.target.value)}
                  placeholder="Role title (e.g. Senior Python Engineer)"
                  className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
                />
                <input
                  type="text"
                  value={jdCompany}
                  onChange={(e) => setJdCompany(e.target.value)}
                  placeholder="Company (optional)"
                  className="w-36 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
                />
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={saveJdFlag}
                    onChange={(e) => setSaveJdFlag(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                  />
                  Save on start
                </label>
                <button
                  type="button"
                  onClick={handleSaveJdNow}
                  disabled={savingJd || jd.trim().length < 100}
                  className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  {savingJd ? "Saving..." : "Save JD"}
                </button>
              </div>
            </div>
          ) : savedJds.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-6 py-8 text-center text-xs text-slate-500">
              No saved job descriptions yet. Paste one and click <strong>Save JD</strong> or check{" "}
              <strong>Save on start</strong>.
            </div>
          ) : (
            <div className="space-y-2">
              {savedJds.map((item) => {
                const selected = selectedJdId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedJdId(item.id)}
                    className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 transition ${
                      selected
                        ? "border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500/30"
                        : "border-slate-200 bg-slate-50/60 hover:border-indigo-300"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Briefcase className="h-4 w-4 shrink-0 text-indigo-600" />
                        <p className="truncate text-sm font-medium text-slate-900">{item.title}</p>
                        {item.company && (
                          <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {item.company}
                          </span>
                        )}
                        {selected && (
                          <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-medium text-white">
                            Selected
                          </span>
                        )}
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-500">{item.preview}</p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteJd(item.id);
                      }}
                      className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                      title="Delete saved JD"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs leading-relaxed text-slate-600">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
          />
          <span>
            <strong className="font-medium text-slate-800">Consent &amp; privacy:</strong> I agree
            to have my redacted resume text, job description, and interview answers processed by
            configured third-party services (Deepgram for speech, LLM provider for questioning &amp;
            scoring, and LangSmith if enabled). Raw audio is not stored. This is practice feedback,
            not a hiring decision. Data is deleted after 30 days or anytime on request.
          </span>
        </label>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-col items-stretch justify-between gap-3 pt-2 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span>No API keys in browser · Delete anytime</span>
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Uploading...
              </>
            ) : (
              <>
                <FileText className="h-4 w-4" />
                Build Interview Plan
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
