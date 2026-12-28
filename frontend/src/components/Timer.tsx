import { Clock } from "lucide-react";

interface TimerProps {
  remainingSeconds: number;
  softWrapThreshold?: number;
}

export function Timer({ remainingSeconds, softWrapThreshold = 120 }: TimerProps) {
  const safe = Math.max(0, Math.floor(remainingSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  const formatted = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

  const isUrgent = safe <= 60;
  const isWrapUp = !isUrgent && safe <= softWrapThreshold;

  const tone = isUrgent
    ? "bg-rose-50 text-rose-700 border-rose-200"
    : isWrapUp
      ? "bg-amber-50 text-amber-700 border-amber-200"
      : "bg-white text-slate-700 border-slate-200";

  return (
    <div
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs font-semibold tabular-nums ${tone}`}
      title={isWrapUp ? "Wrapping up soon" : "Time remaining"}
    >
      <Clock className="h-3.5 w-3.5" />
      <span>{formatted}</span>
    </div>
  );
}
