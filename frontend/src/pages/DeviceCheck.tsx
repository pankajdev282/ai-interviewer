import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Headphones,
  Keyboard,
  Mic,
  MicOff,
  Play,
  Volume2,
} from "lucide-react";
import { MicMeter } from "../components/MicMeter";
import type { InterviewMode, SessionStatusResponse } from "../types";

interface DeviceCheckProps {
  status: SessionStatusResponse;
  onStart: (mode: InterviewMode) => void;
  onBack: () => void;
}

export function DeviceCheck({ status, onStart, onBack }: DeviceCheckProps) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [soundTested, setSoundTested] = useState(false);

  const requestMic = async () => {
    setMicError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      setStream(s);
    } catch {
      setMicError(
        "Microphone access was denied or no microphone was found. Check your browser site permissions and retry, or continue in typed mode."
      );
    }
  };

  useEffect(() => {
    return () => {
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [stream]);

  const playTestTone = () => {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.48);
      setSoundTested(true);
    } catch {
      setSoundTested(true);
    }
  };

  const handleChoose = (mode: InterviewMode) => {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
    onStart(mode);
  };

  const summary = status.summary;

  return (
    <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <button
        type="button"
        onClick={onBack}
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-slate-100"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to setup
      </button>

      <div className="rounded-2xl border border-white/12 bg-slate-950/70 p-6 shadow-sm sm:p-8">
        <div className="mb-6">
          <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
            Interview plan ready
          </span>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-white">
            {summary?.job_title || "Technical Interview"}
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            {summary?.question_count || "8–10"} tailored questions across Intro, Projects, Technical,
            Scenarios, and Q&amp;A · Target {Math.round(status.target_seconds / 60)} min.
          </p>
          {summary?.matched_skills && summary.matched_skills.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {summary.matched_skills.map((skill) => (
                <span
                  key={skill}
                  className="rounded-md bg-white/10 px-2 py-0.5 text-xs font-medium text-slate-300"
                >
                  {skill}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4 border-t border-white/10 pt-6">
          <div className="flex flex-col gap-3 rounded-xl border border-white/12 bg-white/[0.04] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                  stream ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-300"
                }`}
              >
                {stream ? <Mic className="h-5 w-5" /> : <MicOff className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-sm font-medium text-white">Microphone check</p>
                <p className="text-xs text-slate-400">
                  {stream ? "Speak to verify the meter moves" : "Permission required for live voice"}
                </p>
              </div>
            </div>
            {stream ? (
              <div className="self-center sm:self-auto">
                <MicMeter stream={stream} />
              </div>
            ) : (
              <button
                type="button"
                onClick={requestMic}
                className="shrink-0 self-start rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 sm:self-auto"
              >
                Enable Mic
              </button>
            )}
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/12 bg-white/[0.04] p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-sky-200">
                <Volume2 className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-medium text-white">Speaker check</p>
                <p className="text-xs text-slate-400">
                  {soundTested ? "Chime played — confirm you heard it" : "Play a soft chime to test audio"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={playTestTone}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/12 bg-slate-950/70 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              <Play className="h-3.5 w-3.5" />
              Test Sound
            </button>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl bg-sky-300/10/60 px-4 py-3 text-xs text-indigo-800">
            <Headphones className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
            <span>
              Headphones are recommended to prevent echo. Browser echo cancellation and noise
              suppression are enabled automatically.
            </span>
          </div>

          {micError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{micError}</span>
            </div>
          )}

          {!status.voice_available && (
            <div className="flex items-start gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 py-3 text-xs text-slate-300">
              <Keyboard className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              <span>
                Live voice is not active yet because <code>DEEPGRAM_API_KEY</code> or Pipecat voice
                packages aren&apos;t configured. You can take the full interview in text mode right now.
              </span>
            </div>
          )}
        </div>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={() => handleChoose("text")}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-slate-950/70 px-5 py-3 text-sm font-medium text-slate-200 hover:bg-white/[0.04]"
          >
            <Keyboard className="h-4 w-4" />
            Continue in Text Mode
          </button>
          <button
            type="button"
            disabled={!status.voice_available}
            onClick={() => handleChoose("voice")}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-sky-300 text-slate-950 px-6 py-3 text-sm font-semibold  shadow-xs transition hover:bg-sky-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Mic className="h-4 w-4" />
            Start Voice Interview
          </button>
        </div>
      </div>
    </div>
  );
}
