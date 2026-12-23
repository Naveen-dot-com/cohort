export type Role = 'student' | 'faculty' | 'admin';

export interface Env {
  DB: D1Database;
  FACULTY_PASSCODE: string;
  ADMIN_PASSCODE: string;
  ALLOWED_ORIGINS?: string;
  SESSION_TTL_HOURS?: string;
  ENVIRONMENT?: string;
}

export interface SessionUser {
  sessionId: string;
  role: Role;
  studentId: number | null;
  rollNo: string | null;
  displayName: string;
  expiresAt: string;
}

export interface ApiErrorBody {
  error: string;
  code: string;
}

export interface HttpError extends Error {
  status: number;
  code: string;
}

export function httpError(status: number, code: string, message: string): HttpError {
  const err = new Error(message) as HttpError;
  err.status = status;
  err.code = code;
  return err;
}

export interface JsonResponseOptions {
  status?: number;
  headers?: Record<string, string>;
}

export function jsonResponse(
  data: unknown,
  corsHeaders: Record<string, string>,
  options: JsonResponseOptions = {}
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    ...corsHeaders,
    ...(options.headers || {}),
  });
  return new Response(JSON.stringify(data), {
    status: options.status ?? 200,
    headers,
  });
}

export function riskFor(totalMarks: number, resultStatus: string, copCount: number): 'High' | 'Medium' | 'Low' {
  const pct = totalMarks / 20;
  if (resultStatus === 'PWG' || copCount >= 3 || pct < 60) return 'High';
  if (resultStatus === 'PCP' || pct < 65) return 'Medium';
  return 'Low';
}

export function normalizeSubjectCode(code: string): string {
  return String(code || '').replace(/\s+/g, '').toUpperCase();
}
