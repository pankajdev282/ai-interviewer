import { Loader2, Mic, PauseCircle, Radio, Volume2, WifiOff } from "lucide-react";
import type { BotState } from "../types";

interface StatusBadgeProps {
  state: BotState;
}

const CONFIG: Record<
  BotState,
  { label: string; className: string; icon: typeof Mic; spin?: boolean }
> = {
  connecting: {
    label: "Connecting",
    className: "bg-amber-50 text-amber-700 border-amber-200",
    icon: Loader2,
    spin: true,
  },
  ready: {
    label: "Ready",
    className: "bg-slate-100 text-slate-700 border-slate-200",
    icon: Radio,
  },
  listening: {
    label: "Listening",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    icon: Mic,
  },
  waiting_for_space: {
    label: "Press Space to Answer",
    className: "bg-amber-50 text-amber-800 border-amber-300",
    icon: Mic,
  },
  answering: {
    label: "Recording Answer",
    className: "bg-rose-50 text-rose-700 border-rose-300",
    icon: Radio,
    spin: false,
  },
  thinking: {
    label: "Thinking",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
    icon: Loader2,
    spin: true,
  },
  speaking: {
    label: "Speaking",
    className: "bg-sky-50 text-sky-700 border-sky-200",
    icon: Volume2,
  },
  paused: {
    label: "Paused",
    className: "bg-amber-50 text-amber-700 border-amber-200",
    icon: PauseCircle,
  },
  disconnected: {
    label: "Disconnected",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    icon: WifiOff,
  },
};

export function StatusBadge({ state }: StatusBadgeProps) {
  const cfg = CONFIG[state] || CONFIG.ready;
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${cfg.className}`}
    >
      <Icon className={`h-3.5 w-3.5 ${cfg.spin ? "animate-spin" : ""}`} />
      {cfg.label}
    </span>
  );
}
