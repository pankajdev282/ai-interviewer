import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  BookmarkCheck,
  FileText,
  MessageSquare,
  Mic,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { ScrollScene } from "../components/ScrollScene";

interface LandingProps {
  isAuthenticated: boolean;
  onGetStarted: () => void;
}

function useReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.14 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, visible };
}

const STEPS = [
  {
    number: "01",
    title: "Save your resume once",
    description:
      "Upload a PDF or DOCX resume to your account. It is parsed cleanly and stored under your profile in PostgreSQL so you can reuse it for every role.",
    icon: FileText,
  },
  {
    number: "02",
    title: "Pair it with a target role",
    description:
      "Paste a job description or pick one from your saved library. The interviewer generates a tailored question plan from your experience and the role.",
    icon: BookmarkCheck,
  },
  {
    number: "03",
    title: "Rehearse and review",
    description:
      "Answer in live voice or text mode with adaptive follow-up questions. Finish with a scored report, clear strengths, and concrete next steps.",
    icon: MessageSquare,
  },
];

const BENEFITS = [
  {
    title: "Account-based PostgreSQL library",
    description:
      "Sign in with email or Google. Every saved resume, job description, and interview session stays securely tied to your account.",
    icon: ShieldCheck,
  },
  {
    title: "Role-specific questions",
    description:
      "Questions come directly from the intersection of your background and the job description—not generic trivia lists.",
    icon: FileText,
  },
  {
    title: "Voice or text mode",
    description:
      "Switch smoothly between live WebRTC voice conversation and focused text answers depending on your environment.",
    icon: Mic,
  },
  {
    title: "Structured feedback report",
    description:
      "Every completed session produces a detailed breakdown of answer quality, technical depth, and follow-up suggestions.",
    icon: MessageSquare,
  },
];

export function Landing({ isAuthenticated, onGetStarted }: LandingProps) {
  const [scrollProgress, setScrollProgress] = useState(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const howItWorks = useReveal<HTMLElement>();
  const benefits = useReveal<HTMLElement>();
  const cta = useReveal<HTMLElement>();

  useEffect(() => {
    const onScroll = () => {
      const max = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      setScrollProgress(Math.max(0, Math.min(1, window.scrollY / max)));
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const handleCardMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: -py * 12, y: px * 14 });
  };

  const resetTilt = () => setTilt({ x: 0, y: 0 });

  return (
    <div className="relative min-h-screen w-full overflow-x-clip bg-[#070a0f] text-slate-100">
      {/* Continuous 3D scroll-driven motion background */}
      <ScrollScene />

      {/* Top scroll progress hairline */}
      <div className="pointer-events-none fixed left-0 right-0 top-0 z-40 h-[2px] bg-white/10">
        <div
          className="h-full origin-left bg-gradient-to-r from-sky-200 via-sky-400 to-cyan-200 transition-transform duration-75"
          style={{ transform: `scaleX(${scrollProgress})` }}
        />
      </div>

      {/* Foreground content */}
      <div className="relative z-10">
        {/* Hero Section */}
        <section className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-6xl items-center px-4 py-16 sm:px-6 lg:py-20">
          <div className="grid w-full items-center gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-6">
              <div className="animate-rise-in inline-flex items-center gap-2 rounded-full border border-sky-300/30 bg-sky-300/10 px-3.5 py-1 text-xs font-medium text-sky-200 backdrop-blur-md">
                <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Interactive mock interviews · Voice &amp; text</span>
              </div>

              <h1 className="animate-rise-in-delay-1 mt-6 font-serif text-[44px] font-medium leading-[1.06] tracking-tight text-white sm:text-[60px]">
                Practice the interview{" "}
                <span className="bg-gradient-to-r from-white via-sky-200 to-cyan-200 bg-clip-text text-transparent">
                  before it counts
                </span>
              </h1>

              <p className="animate-rise-in-delay-2 mt-6 max-w-xl text-[16px] leading-relaxed text-slate-300 sm:text-[17px]">
                Upload your resume, paste the job description you are targeting, and step into a live technical interview. Save your documents under your account and review clear, scored feedback after every session.
              </p>

              <div className="animate-rise-in-delay-2 mt-9 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onGetStarted}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-300 px-6 py-3 text-sm font-semibold text-slate-950 shadow-[0_0_28px_rgba(125,211,252,0.28)] transition hover:bg-sky-200"
                >
                  {isAuthenticated ? "Enter practice room" : "Sign in to start"}
                  <ArrowRight className="h-4 w-4" strokeWidth={2} />
                </button>
                <a
                  href="#how-it-works"
                  className="rounded-xl border border-white/15 bg-white/5 px-5 py-3 text-sm font-medium text-slate-200 backdrop-blur-md transition hover:border-sky-300/40 hover:bg-white/10 hover:text-white"
                >
                  Explore how it works
                </a>
              </div>
            </div>

            {/* 3D Tilt Dark Glass Preview Card */}
            <div className="animate-rise-in-delay-2 lg:col-span-6">
              <div
                onMouseMove={handleCardMove}
                onMouseLeave={resetTilt}
                style={{
                  transform: `perspective(1200px) rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`,
                  transition: "transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
                }}
                className="rounded-2xl border border-white/15 bg-slate-950/65 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.6)] backdrop-blur-xl"
              >
                <div className="flex items-center justify-between border-b border-white/10 pb-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-sky-300">
                      Live simulation
                    </p>
                    <p className="mt-1 text-base font-medium text-white">
                      Senior Backend Engineer
                    </p>
                  </div>
                  <span className="rounded-lg border border-sky-300/30 bg-sky-300/10 px-3 py-1 font-mono text-xs text-sky-200 tabular-nums">
                    04:12 / 07:00
                  </span>
                </div>

                <div className="mt-5 rounded-xl border border-white/10 bg-black/40 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-slate-400">
                      Interviewer
                    </p>
                    <div className="flex items-end gap-1">
                      <span className="h-2.5 w-0.5 rounded-full bg-sky-300/70" />
                      <span className="h-4 w-0.5 rounded-full bg-sky-200" />
                      <span className="h-3 w-0.5 rounded-full bg-cyan-200/90" />
                      <span className="h-5 w-0.5 rounded-full bg-sky-100" />
                      <span className="h-2 w-0.5 rounded-full bg-sky-300/70" />
                    </div>
                  </div>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-100">
                    Your resume mentions migrating an order pipeline to async workers. How did you handle retries and idempotency when downstream APIs timed out?
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                    <p className="text-[11px] text-slate-400">Resume</p>
                    <p className="mt-1 font-mono text-sm font-medium text-white">
                      Matched
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
                    <p className="text-[11px] text-slate-400">Mode</p>
                    <p className="mt-1 font-mono text-sm font-medium text-white">
                      Voice / Text
                    </p>
                  </div>
                  <div className="rounded-xl border border-sky-300/25 bg-sky-300/10 p-3">
                    <p className="text-[11px] text-sky-200">Report</p>
                    <p className="mt-1 font-mono text-sm font-medium text-sky-100">
                      Scored
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section
          id="how-it-works"
          ref={howItWorks.ref}
          className={`reveal-section mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32 ${
            howItWorks.visible ? "is-visible" : ""
          }`}
        >
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-sky-300">
              How it works
            </p>
            <h2 className="mt-3 font-serif text-3xl font-medium tracking-tight text-white sm:text-5xl">
              From resume to feedback in three steps
            </h2>
            <p className="mt-4 text-base leading-relaxed text-slate-300">
              Scroll through a focused workflow built to mirror a real technical screen.
            </p>
          </div>

          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {STEPS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.number}
                  className="group rounded-2xl border border-white/12 bg-slate-950/60 p-7 backdrop-blur-xl transition-transform duration-300 hover:-translate-y-1 hover:border-sky-300/40"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-sky-300 tabular-nums">
                      {item.number}
                    </span>
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-sky-200">
                      <Icon className="h-4 w-4" strokeWidth={1.5} />
                    </div>
                  </div>
                  <h3 className="mt-6 text-lg font-medium text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-slate-300">
                    {item.description}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Benefits */}
        <section
          ref={benefits.ref}
          className={`reveal-section mx-auto max-w-6xl px-4 py-24 sm:px-6 sm:py-32 ${
            benefits.visible ? "is-visible" : ""
          }`}
        >
          <div className="max-w-2xl">
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-cyan-200">
              Why practice here
            </p>
            <h2 className="mt-3 font-serif text-3xl font-medium tracking-tight text-white sm:text-5xl">
              Designed for calm, high-signal prep
            </h2>
          </div>

          <div className="mt-14 grid gap-6 sm:grid-cols-2">
            {BENEFITS.map((benefit) => {
              const Icon = benefit.icon;
              return (
                <div
                  key={benefit.title}
                  className="flex gap-4 rounded-2xl border border-white/12 bg-slate-950/60 p-7 backdrop-blur-xl transition-colors hover:border-sky-300/35"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-300/25 bg-sky-300/10 text-sky-200">
                    <Icon className="h-4 w-4" strokeWidth={1.6} />
                  </div>
                  <div>
                    <h3 className="text-base font-medium text-white">
                      {benefit.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-300">
                      {benefit.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Final CTA */}
        <section
          ref={cta.ref}
          className={`reveal-section mx-auto max-w-6xl px-4 pb-28 pt-10 sm:px-6 ${
            cta.visible ? "is-visible" : ""
          }`}
        >
          <div className="relative overflow-hidden rounded-3xl border border-sky-300/25 bg-slate-950/75 p-9 backdrop-blur-xl sm:p-14">
            <div className="flex flex-col items-start justify-between gap-8 sm:flex-row sm:items-center">
              <div className="max-w-xl">
                <h2 className="font-serif text-3xl font-medium tracking-tight text-white sm:text-4xl">
                  Ready for your next mock interview
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
                  Sign in with email or Google to save your resume, pick a job description, and launch your session.
                </p>
              </div>
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-sky-300 px-6 py-3.5 text-sm font-semibold text-slate-950 shadow-[0_0_28px_rgba(125,211,252,0.28)] transition hover:bg-sky-200"
              >
                {isAuthenticated ? "Open practice room" : "Sign in to continue"}
                <ArrowRight className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
