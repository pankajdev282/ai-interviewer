import { useEffect, useRef } from "react";
import { Bot, User } from "lucide-react";
import type { TranscriptEntry } from "../types";

interface CaptionsProps {
  entries: TranscriptEntry[];
}

export function Captions({ entries }: CaptionsProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries]);

  if (entries.length === 0) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-400">
        Live captions will appear here as the interview begins.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5">
      {entries.map((entry) => {
        const isBot = entry.role === "interviewer";
        const isSystem = entry.role === "system";

        if (isSystem) {
          return (
            <div
              key={entry.id}
              className="mx-auto rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500"
            >
              {entry.text}
            </div>
          );
        }

        return (
          <div
            key={entry.id}
            className={`flex items-start gap-3 ${isBot ? "justify-start" : "justify-end"}`}
          >
            {isBot && (
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
                <Bot className="h-4 w-4" />
              </div>
            )}
            <div
              className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-xs ${
                isBot
                  ? "rounded-tl-sm border border-slate-200 bg-white text-slate-800"
                  : entry.final
                    ? "rounded-tr-sm bg-indigo-600 text-white"
                    : "rounded-tr-sm bg-indigo-100 text-indigo-800 italic"
              }`}
            >
              <p>{entry.text}</p>
            </div>
            {!isBot && (
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                <User className="h-4 w-4" />
              </div>
            )}
          </div>
        );
      })}
      <div ref={bottomRef} />
    </div>
  );
}
