import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Printer,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { deleteSession, getReport } from "../lib/api";
import type { ReportData, SessionCredentials } from "../types";

interface ReportProps {
  creds: SessionCredentials;
  onStartNew: () => void;
}

const DIMENSION_META = [
  { key: "technical" as const, label: "Technical Correctness", weight: "35%" },
  { key: "problem_solving" as const, label: "Problem Solving (Scenarios)", weight: "25%" },
  { key: "project_depth" as const, label: "Project Depth & Ownership", weight: "20%" },
  { key: "communication" as const, label: "Communication Clarity", weight: "15%" },
  { key: "relevance" as const, label: "Relevance to JD", weight: "5%" },
];

const SKILL_BADGE: Record<string, string> = {
  strong: "bg-emerald-50 text-emerald-700 border-emerald-200",
  adequate: "bg-sky-50 text-sky-700 border-sky-200",
  weak: "bg-amber-50 text-amber-700 border-amber-200",
  "not assessed": "bg-white/10 text-slate-400 border-white/12",
};

export function Report({ creds, onStartNew }: ReportProps) {
  const [report, setReport] = useState<ReportData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await getReport(creds);
        if (cancelled) return;
        if (res.ready) {
          setReport(res.data);
          return;
        }
        setTimeout(poll, 2000);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load report.");
        }
      }
    };
    poll();
    return () => {
      cancelled = true;
    };
  }, [creds]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteSession(creds);
      onStartNew();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  if (error) {
    return (
      <div className="mx-auto max-w-lg px-6 py-20 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-rose-500" />
        <h2 className="mt-4 text-xl font-semibold text-white">Report unavailable</h2>
        <p className="mt-2 text-sm text-slate-400">{error}</p>
        <button
          type="button"
          onClick={onStartNew}
          className="mt-6 rounded-xl bg-sky-300 text-slate-950 px-5 py-2.5 text-sm font-medium  hover:bg-sky-200"
        >
          Start new interview
        </button>
      </div>
    );
  }

  if (!report) {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-6 text-center">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-300/10 text-sky-300">
          <Loader2 className="h-7 w-7 animate-spin" />
        </div>
        <h2 className="text-2xl font-semibold tracking-tight text-white">
          Generating your report
        </h2>
        <p className="mt-2 text-sm text-slate-400">
          Calculating weighted scores, verifying quotes against your transcript, and building your
          7-day study plan.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Interview Feedback Report
          </h1>
          <p className="mt-1 text-xs text-slate-400">{report.note}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-slate-950/70 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.04]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete data
          </button>
          <button
            type="button"
            onClick={onStartNew}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-300 text-slate-950 px-3.5 py-2 text-xs font-medium  hover:bg-sky-200"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New interview
          </button>
        </div>
      </div>

      {report.incomplete && (
        <div className="mb-6 flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>
            This report is marked <strong>incomplete</strong> because fewer than 3 questions were
            scored. Missing dimensions were excluded and weights renormalized.
          </span>
        </div>
      )}

      {/* Overall Score + Summary */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        <div className="flex flex-col items-center justify-center rounded-2xl border border-white/12 bg-slate-950/70 p-6 text-center shadow-xs">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-400">
            Overall Score
          </span>
          <div className="mt-2 flex items-baseline gap-1">
            <span className="font-mono text-5xl font-bold text-white">
              {report.overall ?? "—"}
            </span>
            {report.overall !== null && <span className="text-sm text-slate-400">/100</span>}
          </div>
          {report.elapsed_seconds != null && (
            <span className="mt-3 rounded-full bg-white/10 px-3 py-1 text-xs text-slate-300">
              Duration: {Math.max(1, Math.round(report.elapsed_seconds / 60))} min
            </span>
          )}
        </div>

        <div className="rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs md:col-span-2">
          <h2 className="text-sm font-semibold text-white">Executive Summary</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">{report.summary}</p>
          {report.skill_match_note && (
            <p className="mt-3 rounded-lg bg-white/[0.04] px-3 py-2 text-xs text-slate-400">
              {report.skill_match_note}
            </p>
          )}
        </div>
      </div>

      {/* Dimension Scores */}
      <div className="mt-6 rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs">
        <h2 className="mb-4 text-sm font-semibold text-white">Score Breakdown</h2>
        <div className="space-y-4">
          {DIMENSION_META.map(({ key, label, weight }) => {
            const val = report.dimensions?.[key];
            const pct = val != null ? Math.round((val / 5) * 100) : 0;
            return (
              <div key={key}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">
                    {label} <span className="text-slate-400">({weight})</span>
                  </span>
                  <span className="font-mono font-semibold text-white">
                    {val != null ? `${val.toFixed(1)} / 5` : "Not assessed"}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all ${
                      val == null
                        ? "bg-slate-200"
                        : val >= 4
                          ? "bg-emerald-500"
                          : val >= 2.5
                            ? "bg-indigo-500"
                            : "bg-amber-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Strengths & Improvements */}
      <div className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs">
          <h2 className="mb-4 text-sm font-semibold text-emerald-700">Strengths</h2>
          <ul className="space-y-4">
            {report.strengths.map((item, i) => (
              <li key={i} className="space-y-1">
                <div className="flex items-start gap-2 text-sm text-slate-100">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <span>{item.point}</span>
                </div>
                {item.quote && (
                  <blockquote className="ml-6 rounded-lg border-l-2 border-emerald-300 bg-emerald-50/50 px-3 py-1.5 text-xs italic text-slate-300">
                    &ldquo;{item.quote}&rdquo;
                    {!item.verified && (
                      <span className="ml-1.5 not-italic text-amber-600">(paraphrased)</span>
                    )}
                  </blockquote>
                )}
              </li>
            ))}
          </ul>
        </div>

        <div className="rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs">
          <h2 className="mb-4 text-sm font-semibold text-amber-700">Areas to Improve</h2>
          <ul className="space-y-4">
            {report.improvements.map((item, i) => (
              <li key={i} className="space-y-1">
                <div className="flex items-start gap-2 text-sm text-slate-100">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>{item.point}</span>
                </div>
                {item.quote && (
                  <blockquote className="ml-6 rounded-lg border-l-2 border-amber-300 bg-amber-50/50 px-3 py-1.5 text-xs italic text-slate-300">
                    &ldquo;{item.quote}&rdquo;
                    {!item.verified && (
                      <span className="ml-1.5 not-italic text-amber-600">(paraphrased)</span>
                    )}
                  </blockquote>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Skills Table */}
      {report.skills && report.skills.length > 0 && (
        <div className="mt-6 overflow-hidden rounded-2xl border border-white/12 bg-slate-950/70 shadow-xs">
          <div className="border-b border-white/10 px-6 py-4">
            <h2 className="text-sm font-semibold text-white">Skill Assessment</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.04] text-xs text-slate-400">
                <tr>
                  <th className="px-6 py-3 font-medium">Skill</th>
                  <th className="px-6 py-3 font-medium">Rating</th>
                  <th className="px-6 py-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.skills.map((s, i) => (
                  <tr key={i}>
                    <td className="px-6 py-3 font-medium text-slate-100">{s.skill}</td>
                    <td className="px-6 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${
                          SKILL_BADGE[s.status] || SKILL_BADGE["not assessed"]
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-xs text-slate-300">{s.note || s.evidence || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Per-question Feedback */}
      {report.per_question && report.per_question.length > 0 && (
        <div className="mt-6 rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs">
          <h2 className="mb-4 text-sm font-semibold text-white">Per-Question Feedback</h2>
          <div className="space-y-4">
            {report.per_question.map((q, i) => (
              <div key={i} className="rounded-xl border border-white/10 bg-white/[0.04]/70 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-sky-300">
                    {q.phase} {q.skill ? `· ${q.skill}` : ""}
                  </span>
                  {q.score_summary && (
                    <span className="rounded-full bg-slate-950/70 px-2.5 py-0.5 font-mono text-xs text-slate-300 border border-white/12">
                      {q.score_summary}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-sm font-medium text-white">{q.question}</p>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">{q.feedback}</p>
                {q.better_answer && (
                  <div className="mt-3 rounded-lg bg-slate-950/70 p-3 text-xs leading-relaxed text-slate-200 border border-white/12">
                    <strong className="font-semibold text-white">Stronger sample answer: </strong>
                    {q.better_answer}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 7-Day Study Plan */}
      {report.study_plan && report.study_plan.length > 0 && (
        <div className="mt-6 rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-xs">
          <h2 className="mb-4 text-sm font-semibold text-white">7-Day Study Plan</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {report.study_plan.map((d) => (
              <div key={d.day} className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
                <p className="text-xs font-semibold text-sky-300">Day {d.day}</p>
                <p className="mt-0.5 text-sm font-medium text-white">{d.focus}</p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {d.tasks.map((t, idx) => (
                    <li key={idx}>{t}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Focus & Tab Switch Activity */}
      <div className="mt-6 overflow-hidden rounded-2xl border border-white/12 bg-slate-950/70 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-6 py-4">
          <h2 className="text-sm font-semibold text-white">Focus &amp; Tab Activity</h2>
          <span
            className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${
              (report.tab_switch_count ?? report.tab_switches?.length ?? 0) === 0
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            {report.tab_switch_count ?? report.tab_switches?.length ?? 0} tab{" "}
            {(report.tab_switch_count ?? report.tab_switches?.length ?? 0) === 1
              ? "switch"
              : "switches"}
          </span>
        </div>
        {!report.tab_switches || report.tab_switches.length === 0 ? (
          <p className="px-6 py-4 text-xs text-emerald-700">
            No tab switches or focus losses were recorded during this interview.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/[0.04] text-xs text-slate-400">
                <tr>
                  <th className="px-6 py-3 font-medium">#</th>
                  <th className="px-6 py-3 font-medium">Event</th>
                  <th className="px-6 py-3 font-medium">Phase</th>
                  <th className="px-6 py-3 font-medium">Elapsed</th>
                  <th className="px-6 py-3 font-medium">Time Away</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {report.tab_switches.map((ev) => {
                  const mins = Math.floor(ev.elapsed_seconds / 60);
                  const secs = ev.elapsed_seconds % 60;
                  const elapsedLabel = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
                  const awayLabel =
                    ev.duration_ms != null
                      ? `${(ev.duration_ms / 1000).toFixed(1)}s`
                      : "—";
                  return (
                    <tr key={ev.seq}>
                      <td className="px-6 py-3 font-mono text-slate-400">{ev.seq}</td>
                      <td className="px-6 py-3 font-medium capitalize text-slate-100">
                        {ev.event_type.replace("_", " ")}
                      </td>
                      <td className="px-6 py-3 capitalize text-slate-300">
                        {ev.phase.replace("_", " ")}
                      </td>
                      <td className="px-6 py-3 font-mono text-slate-300">{elapsedLabel}</td>
                      <td className="px-6 py-3 font-mono text-amber-700">{awayLabel}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Collapsible Full Transcript */}
      <div className="mt-6 rounded-2xl border border-white/12 bg-slate-950/70 shadow-xs">
        <button
          type="button"
          onClick={() => setShowTranscript((s) => !s)}
          className="flex w-full items-center justify-between px-6 py-4 text-sm font-semibold text-white"
        >
          <span>Full Transcript ({report.transcript.length} turns)</span>
          {showTranscript ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showTranscript && (
          <div className="space-y-3 border-t border-white/10 px-6 py-4">
            {report.transcript.map((t) => (
              <div key={t.seq} className="text-xs leading-relaxed">
                <span
                  className={`font-semibold uppercase tracking-wide ${
                    t.role === "interviewer" ? "text-sky-300" : "text-slate-200"
                  }`}
                >
                  {t.role}:
                </span>{" "}
                <span className="text-slate-200">{t.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm no-print"
          onClick={() => {
            if (!deleting) setConfirmDelete(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-modal-title"
            className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0d121b] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/10 text-rose-300">
                <Trash2 className="h-5 w-5" />
              </div>
              <div>
                <h2 id="delete-modal-title" className="text-base font-semibold text-white">
                  Delete interview data?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                  This will permanently delete this interview session, transcript, and feedback report. This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleDelete}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-400 disabled:opacity-50"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {deleting ? "Deleting..." : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
