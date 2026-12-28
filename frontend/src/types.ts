export type InterviewPhase =
  | "intro"
  | "projects"
  | "technical"
  | "scenario"
  | "candidate_questions"
  | "closing";

export type SessionStatus =
  | "preparing"
  | "ready"
  | "active"
  | "paused"
  | "completed"
  | "abandoned"
  | "failed";

export type BotState =
  | "connecting"
  | "listening"
  | "waiting_for_space"
  | "answering"
  | "thinking"
  | "speaking"
  | "paused"
  | "disconnected"
  | "ready";

export type InterviewMode = "voice" | "text";

export interface SessionCredentials {
  sessionId: string;
  token: string;
}

export interface SessionSummary {
  job_title: string;
  seniority: string;
  question_count: number;
  phases: InterviewPhase[];
  overlap_ratio: number | null;
  matched_skills: string[];
  missing_must_have: string[];
}

export interface SessionStatusResponse {
  session_id: string;
  status: SessionStatus;
  mode: InterviewMode;
  phase: InterviewPhase;
  error_message: string | null;
  ended_reason: string | null;
  elapsed_seconds: number;
  time_remaining: number;
  target_seconds: number;
  max_seconds: number;
  has_turns: boolean;
  voice_available: boolean;
  summary: SessionSummary | null;
}

export interface TranscriptEntry {
  id: string;
  role: "interviewer" | "candidate" | "system";
  text: string;
  phase?: string;
  final: boolean;
  timestamp?: string;
}

export interface StartSessionResponse {
  reply: string;
  resumed: boolean;
  phase: InterviewPhase;
  status: SessionStatus;
  elapsed_seconds: number;
  time_remaining: number;
  target_seconds: number;
  max_seconds: number;
  turns: Array<{
    seq: number;
    role: "interviewer" | "candidate" | "system";
    text: string;
    phase: string;
    created_at: string;
  }>;
}

export interface AnswerResponse {
  reply: string;
  phase: InterviewPhase;
  question_id?: string;
  current_question_text?: string;
  done: boolean;
  elapsed_seconds: number;
  time_remaining: number;
  notice?: string | null;
  difficulty?: number;
}

export interface RtcTicketResponse {
  ticket: string;
  expires_at: number;
  offer_url: string;
  ice_servers: RTCIceServer[];
}

export interface HealthResponse {
  status: string;
  database: string;
  llm_configured: boolean;
  voice_configured: boolean;
  voice_runtime: boolean;
  langsmith_tracing: boolean;
}

export interface SkillAssessment {
  skill: string;
  status: "strong" | "adequate" | "weak" | "not assessed";
  evidence: string;
  note: string;
}

export interface QuoteItem {
  point: string;
  quote: string;
  verified: boolean;
}

export interface QuestionFeedback {
  question_id: string;
  phase: string;
  skill: string;
  question: string;
  score_summary: string;
  feedback: string;
  better_answer: string;
}

export interface StudyDay {
  day: number;
  focus: string;
  tasks: string[];
}

export interface SavedResumeItem {
  id: string;
  label: string;
  filename: string;
  char_count: number;
  preview: string;
  created_at: string;
}

export interface SavedJDItem {
  id: string;
  title: string;
  company: string;
  content_text: string;
  char_count: number;
  preview: string;
  created_at: string;
}

export interface TabSwitchEvent {
  seq: number;
  event_type: "tab_switch" | "window_blur" | "fullscreen_exit";
  phase: string;
  elapsed_seconds: number;
  duration_ms?: number | null;
  timestamp: string;
}

export interface ReportData {
  session_id: string;
  overall: number | null;
  incomplete: boolean;
  ended_reason?: string | null;
  error?: string;
  dimensions: {
    technical?: number | null;
    problem_solving?: number | null;
    project_depth?: number | null;
    communication?: number | null;
    relevance?: number | null;
  };
  communication_rationale?: string;
  skills: SkillAssessment[];
  summary: string;
  strengths: QuoteItem[];
  improvements: QuoteItem[];
  per_question: QuestionFeedback[];
  study_plan: StudyDay[];
  skill_match_note?: string;
  transcript: Array<{
    seq: number;
    role: string;
    text: string;
    phase: string;
    created_at: string;
  }>;
  elapsed_seconds?: number;
  generated_at?: string;
  tab_switch_count?: number;
  tab_switches?: TabSwitchEvent[];
  note: string;
}

export const PHASE_LABELS: Record<InterviewPhase, string> = {
  intro: "Intro",
  projects: "Projects",
  technical: "Technical",
  scenario: "Scenarios",
  candidate_questions: "Your Qs",
  closing: "Closing",
};

export const PHASE_SEQUENCE: InterviewPhase[] = [
  "intro",
  "projects",
  "technical",
  "scenario",
  "candidate_questions",
  "closing",
];
