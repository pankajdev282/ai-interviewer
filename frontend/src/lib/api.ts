import type {
  AnswerResponse,
  HealthResponse,
  InterviewMode,
  ReportData,
  RtcTicketResponse,
  SavedJDItem,
  SavedResumeItem,
  SessionCredentials,
  SessionStatusResponse,
  StartSessionResponse,
} from "../types";

const STORAGE_KEY = "ai_interviewer_session";
const AUTH_TOKEN_KEY = "ai_interviewer_auth_token";
export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  auth_provider: "local" | "google";
  avatar_url?: string | null;
  created_at: string;
}

export interface AuthResponse {
  token: string;
  expires_at: number;
  user: UserProfile;
}

export function saveAuthToken(token: string): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function loadAuthToken(): string | null {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function clearAuthToken(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

export function apiUrl(path: string): string {
  if (!path.startsWith("/") || !API_BASE_URL) return path;
  console.log("apiUrl", `${API_BASE_URL}${path}`)
  return `${API_BASE_URL}${path}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail.map((e: { msg?: string }) => e.msg || "Invalid input").join(". ");
    }
    return data?.message || `Request failed (${res.status})`;
  } catch {
    return `Request failed (${res.status})`;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const token = loadAuthToken();
  const headers = new Headers(init?.headers || {});
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const res = await fetch(apiUrl(url), { ...init, headers });
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  return (await res.json()) as T;
}

export async function registerUser(
  fullName: string,
  email: string,
  password: string
): Promise<AuthResponse> {
  const data = await request<AuthResponse>("/api/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ full_name: fullName, email, password }),
  });
  saveAuthToken(data.token);
  return data;
}

export async function loginUser(email: string, password: string): Promise<AuthResponse> {
  const data = await request<AuthResponse>("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  saveAuthToken(data.token);
  return data;
}

export async function loginWithGoogle(credential: string): Promise<AuthResponse> {
  const data = await request<AuthResponse>("/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ credential }),
  });
  saveAuthToken(data.token);
  return data;
}

export async function getCurrentUser(): Promise<UserProfile> {
  const data = await request<{ user: UserProfile }>("/api/auth/me");
  return data.user;
}

export function logoutUser(): void {
  clearAuthToken();
}

export function saveCredentials(creds: SessionCredentials): void {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(creds));
}

export function loadCredentials(): SessionCredentials | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed?.sessionId && parsed?.token) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function clearCredentials(): void {
  sessionStorage.removeItem(STORAGE_KEY);
}

export async function getHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/api/health");
}

export interface CreateSessionInput {
  resume?: File | null;
  resumeId?: string | null;
  saveResume?: boolean;
  resumeLabel?: string;
  jd?: string;
  jdId?: string | null;
  saveJd?: boolean;
  jdTitle?: string;
  jdCompany?: string;
  consent: boolean;
}

export async function createSession(
  input: CreateSessionInput
): Promise<{ session_id: string; token: string; status: string }> {
  const form = new FormData();
  if (input.resumeId) {
    form.append("resume_id", input.resumeId);
  } else if (input.resume) {
    form.append("resume", input.resume);
    if (input.saveResume) {
      form.append("save_resume", "true");
      if (input.resumeLabel?.trim()) form.append("resume_label", input.resumeLabel.trim());
    }
  }
  if (input.jdId) {
    form.append("jd_id", input.jdId);
  } else if (input.jd) {
    form.append("jd", input.jd);
    if (input.saveJd) {
      form.append("save_jd", "true");
      if (input.jdTitle?.trim()) form.append("jd_title", input.jdTitle.trim());
      if (input.jdCompany?.trim()) form.append("jd_company", input.jdCompany.trim());
    }
  }
  form.append("consent", String(input.consent));
  return request("/api/sessions", {
    method: "POST",
    body: form,
  });
}

export async function listSavedResumes(): Promise<SavedResumeItem[]> {
  const res = await request<{ items: SavedResumeItem[] }>("/api/library/resumes");
  return res.items;
}

export async function saveResumeToLibrary(
  resume: File,
  label?: string
): Promise<SavedResumeItem> {
  const form = new FormData();
  form.append("resume", resume);
  if (label?.trim()) form.append("label", label.trim());
  return request<SavedResumeItem>("/api/library/resumes", {
    method: "POST",
    body: form,
  });
}

export async function deleteSavedResume(id: string): Promise<void> {
  await request(`/api/library/resumes/${id}`, { method: "DELETE" });
}

export async function listSavedJDs(): Promise<SavedJDItem[]> {
  const res = await request<{ items: SavedJDItem[] }>("/api/library/jds");
  return res.items;
}

export async function saveJDToLibrary(
  title: string,
  text: string,
  company?: string
): Promise<SavedJDItem> {
  return request<SavedJDItem>("/api/library/jds", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, text, company: company || null }),
  });
}

export async function deleteSavedJD(id: string): Promise<void> {
  await request(`/api/library/jds/${id}`, { method: "DELETE" });
}

export async function getSessionStatus(
  creds: SessionCredentials
): Promise<SessionStatusResponse> {
  return request<SessionStatusResponse>(`/api/sessions/${creds.sessionId}`, {
    headers: { "X-Session-Token": creds.token },
  });
}

export async function startSession(
  creds: SessionCredentials,
  mode: InterviewMode
): Promise<StartSessionResponse> {
  return request<StartSessionResponse>(`/api/sessions/${creds.sessionId}/start`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Session-Token": creds.token,
    },
    body: JSON.stringify({ mode }),
  });
}

export async function submitAnswer(
  creds: SessionCredentials,
  text: string
): Promise<AnswerResponse> {
  return request<AnswerResponse>(`/api/sessions/${creds.sessionId}/answer`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Session-Token": creds.token,
    },
    body: JSON.stringify({ text }),
  });
}

export async function issueRtcTicket(
  creds: SessionCredentials
): Promise<RtcTicketResponse> {
  return request<RtcTicketResponse>(`/api/sessions/${creds.sessionId}/rtc-ticket`, {
    method: "POST",
    headers: { "X-Session-Token": creds.token },
  });
}

export async function recordTabEvent(
  creds: SessionCredentials,
  eventType: "tab_switch" | "window_blur" | "fullscreen_exit",
  durationMs?: number
): Promise<{ recorded: boolean; count: number }> {
  return request(`/api/sessions/${creds.sessionId}/events`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Session-Token": creds.token,
    },
    body: JSON.stringify({
      event_type: eventType,
      duration_ms: durationMs != null ? Math.round(durationMs) : null,
    }),
  });
}

export async function endSession(creds: SessionCredentials): Promise<{ status: string }> {
  return request(`/api/sessions/${creds.sessionId}/end`, {
    method: "POST",
    headers: { "X-Session-Token": creds.token },
  });
}

export async function getReport(
  creds: SessionCredentials
): Promise<{ ready: true; data: ReportData } | { ready: false }> {
  const res = await fetch(apiUrl(`/api/sessions/${creds.sessionId}/report`), {
    headers: { "X-Session-Token": creds.token },
  });
  if (res.status === 202) {
    return { ready: false };
  }
  if (!res.ok) {
    throw new ApiError(await parseError(res), res.status);
  }
  const data = (await res.json()) as ReportData;
  return { ready: true, data };
}

export async function deleteSession(creds: SessionCredentials): Promise<void> {
  await request(`/api/sessions/${creds.sessionId}`, {
    method: "DELETE",
    headers: { "X-Session-Token": creds.token },
  });
  clearCredentials();
}
