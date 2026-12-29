import { useEffect, useState } from "react";

interface MicMeterProps {
  stream: MediaStream | null;
  active?: boolean;
}

export function MicMeter({ stream, active = true }: MicMeterProps) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!stream || !active) {
      setLevel(0);
      return;
    }

    const audioCtx = new AudioContext();
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    const source = audioCtx.createMediaStreamSource(stream);
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    let rafId = 0;

    const tick = () => {
      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) {
        sum += data[i];
      }
      const avg = sum / data.length;
      setLevel(Math.min(100, Math.round((avg / 128) * 100)));
      rafId = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(rafId);
      source.disconnect();
      audioCtx.close().catch(() => {});
    };
  }, [stream, active]);

  const bars = 18;
  return (
    <div
      className="flex max-w-full items-center gap-1 sm:gap-1.5"
      aria-label={`Microphone level ${level}%`}
    >
      {Array.from({ length: bars }).map((_, idx) => {
        const threshold = ((idx + 1) / bars) * 100;
        const lit = level >= threshold - 5;
        const color =
          idx > 14 ? "bg-rose-500" : idx > 10 ? "bg-amber-500" : "bg-emerald-500";
        return (
          <span
            key={idx}
            className={`w-1.5 rounded-full transition-all duration-75 sm:w-2 ${
              lit ? color : "bg-slate-200"
            }`}
            style={{
              height: `${12 + Math.round(Math.sin((idx / (bars - 1)) * Math.PI) * 18)}px`,
            }}
          />
        );
      })}
    </div>
  );
}
