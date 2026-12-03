/** Studio-only API types: admin and manager endpoints. The client itself is `@web/pilot/api`. */
/** One row of GET /admin/users (admin only). */
export interface AdminUserRow {
  id: string;
  username: string;
  displayName: string | null;
  role: string;
  disabled: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}
export interface AdminUserPage {
  items: AdminUserRow[];
  total: number;
  page: number;
  limit: number;
}
/** One row of GET /manager/learners. */
export interface LearnerRow {
  id: string;
  username: string;
  displayName: string | null;
  disabled: boolean;
  learning: number;
  solid: number;
  avgLevel: number | null;
  lastStudyAt: string | null;
  overdue: number;
  sessions7d: number;
}
export interface LearnerPage {
  items: LearnerRow[];
  total: number;
  page: number;
  limit: number;
}
/** GET /manager/learners/:id. */
export interface LearnerSummary {
  id: string;
  username: string;
  displayName: string | null;
  disabled: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
}
/** One row of GET /manager/feedback. `message` is plain text as sent: render it escaped. */
export interface FeedbackItem {
  id: string;
  kind: 'bug' | 'content' | 'idea';
  message: string;
  page: string;
  context: {
    userAgent?: string;
    viewport?: string;
    sessionId?: string;
    questionId?: string;
    targetLabel?: string;
    /** Server-derived from the sender's own question; absent when it had expired. */
    targetId?: string;
    itemLabel?: string;
  };
  createdAt: string;
  seen: boolean;
  seenAt: string | null;
  sender: { type: 'student' | 'trial'; username?: string; displayName?: string | null };
}
export interface FeedbackPage {
  items: FeedbackItem[];
  total: number;
  page: number;
  limit: number;
}
/** GET /manager/report: first attempts of active students, no learner identity. */
export type ReportDays = '7' | '30' | 'all';
export interface WeakRow {
  targetId: string;
  skill: string;
  label: string;
  learners: number;
  attempts: number;
  wrong: number;
  /** wrong / attempts, rounded to 3 decimals. */
  wrongRate: number;
}
export interface ClassReportData {
  days: ReportDays;
  generatedAt: string;
  summary: {
    activeLearners7d: number;
    sessions: number;
    accuracyBySkill: { skill: string; attempts: number; correct: number }[];
  };
  weakest: WeakRow[];
}
/** One row of GET /manager/learners/:id/sessions (newest first, at most 20). */
export interface LearnerSession {
  id: string;
  mode: string;
  startedAt: string;
  lastActivityAt: string;
  endedAt: string | null;
  endReason: 'completed' | 'timeout' | null;
  status: 'completed' | 'timeout' | 'active' | 'abandoned';
  answered: number;
  total: number;
  timedOut: number;
  timed: boolean;
  device: string;
}
/** One row of GET /manager/learners/:id/client-events (newest first, at most 20). */
export interface ClientEvent {
  id: string;
  kind: 'error' | 'unhandledrejection' | 'api';
  /** Plain text, at most 200 characters; URLs without query or hash. */
  message: string;
  /** Path and screen, e.g. "/study"; null when unknown. */
  page: string | null;
  at: string;
  /** The learner's own game session, when the browser knew it. */
  sessionId: string | null;
  device: string;
}
