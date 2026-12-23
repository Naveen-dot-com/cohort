import { requireSession } from '../db';
import { Env, httpError, jsonResponse } from '../types';

export async function handleAdminListStudents(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  await requireSession(request, env, ['admin']);
  const url = new URL(request.url);
  const query = (url.searchParams.get('q') || '').trim().toLowerCase();
  const statusFilter = (url.searchParams.get('status') || 'all').toLowerCase();

  const rowsRes = await env.DB.prepare(
    `SELECT s.id, s.roll_no, s.enrollment_no, s.name, s.admission_status, s.status_note,
            s.result_status, s.total_marks, s.overall_cgpa, s.photo_data_url,
            a.registered_at, a.last_login_at, a.reset_count
     FROM students s
     LEFT JOIN student_accounts a ON a.student_id = s.id
     ORDER BY CAST(s.roll_no AS INTEGER) ASC, s.roll_no ASC`
  ).all<{
    id: number;
    roll_no: string;
    enrollment_no: string | null;
    name: string;
    admission_status: string;
    status_note: string | null;
    result_status: string;
    total_marks: number | null;
    overall_cgpa: number | null;
    photo_data_url: string | null;
    registered_at: string | null;
    last_login_at: string | null;
    reset_count: number | null;
  }>();

  const all = (rowsRes.results || []).map((r) => ({
    rollNo: r.roll_no,
    enrollmentNo: r.enrollment_no,
    name: r.name,
    admissionStatus: r.admission_status,
    statusNote: r.status_note,
    resultStatus: r.result_status,
    totalMarks: r.total_marks,
    cgpa: r.overall_cgpa !== null ? Number(r.overall_cgpa.toFixed(2)) : null,
    photoDataUrl: r.photo_data_url || null,
    registered: Boolean(r.registered_at),
    registeredAt: r.registered_at,
    lastLoginAt: r.last_login_at,
    resetCount: r.reset_count ?? 0,
  }));

  const summary = {
    total: all.length,
    active: all.filter((x) => x.admissionStatus === 'ACTIVE').length,
    cancelled: all.filter((x) => x.admissionStatus !== 'ACTIVE').length,
    registered: all.filter((x) => x.registered).length,
    unregistered: all.filter((x) => x.admissionStatus === 'ACTIVE' && !x.registered).length,
  };

  const filtered = all.filter((item) => {
    const matchesQuery =
      !query ||
      item.name.toLowerCase().includes(query) ||
      item.rollNo.toLowerCase().includes(query) ||
      (item.enrollmentNo || '').toLowerCase().includes(query);

    if (!matchesQuery) return false;
    if (statusFilter === 'registered') return item.registered;
    if (statusFilter === 'unregistered') return item.admissionStatus === 'ACTIVE' && !item.registered;
    if (statusFilter === 'cancelled') return item.admissionStatus !== 'ACTIVE';
    return true;
  });

  return jsonResponse({ summary, students: filtered }, cors);
}

export async function handleAdminResetStudent(
  request: Request,
  env: Env,
  cors: Record<string, string>,
  rollNo: string
): Promise<Response> {
  await requireSession(request, env, ['admin']);

  const student = await env.DB.prepare(
    `SELECT s.id, s.roll_no, s.name, s.admission_status,
            a.student_id AS has_account
     FROM students s
     LEFT JOIN student_accounts a ON a.student_id = s.id
     WHERE s.roll_no = ?`
  )
    .bind(rollNo)
    .first<{
      id: number;
      roll_no: string;
      name: string;
      admission_status: string;
      has_account: number | null;
    }>();

  if (!student) {
    throw httpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  // Delete credentials AND revoke every active session atomically
  await env.DB.batch([
    env.DB.prepare('DELETE FROM student_accounts WHERE student_id = ?').bind(student.id),
    env.DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(student.id),
    env.DB.prepare(
      `INSERT INTO admin_audit_logs (action, actor_role, target_roll_no, details)
       VALUES (?, 'admin', ?, ?)`
    ).bind(
      'STUDENT_ACCOUNT_RESET',
      student.roll_no,
      student.has_account
        ? `Cleared password and revoked active sessions for ${student.name}`
        : `Reset invoked for unregistered account ${student.name}`
    ),
  ]);

  return jsonResponse(
    {
      ok: true,
      rollNo: student.roll_no,
      name: student.name,
      wasRegistered: Boolean(student.has_account),
      message: student.has_account
        ? `${student.name} (${student.roll_no}) has been reset and can register a new password.`
        : `${student.name} (${student.roll_no}) has no registered password to clear.`,
    },
    cors
  );
}

export async function handleAdminAuditLogs(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  await requireSession(request, env, ['admin']);
  const url = new URL(request.url);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 40));

  const res = await env.DB.prepare(
    `SELECT id, action, actor_role, target_roll_no, details, created_at
     FROM admin_audit_logs
     ORDER BY id DESC
     LIMIT ?`
  )
    .bind(limit)
    .all<{
      id: number;
      action: string;
      actor_role: string;
      target_roll_no: string | null;
      details: string | null;
      created_at: string;
    }>();

  return jsonResponse(
    {
      logs: (res.results || []).map((r) => ({
        id: r.id,
        action: r.action,
        actorRole: r.actor_role,
        targetRollNo: r.target_roll_no,
        details: r.details,
        createdAt: r.created_at,
      })),
    },
    cors
  );
}
