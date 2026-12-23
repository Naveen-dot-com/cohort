import { hashPassword, hashToken, timingSafeStringEqual, verifyPassword } from '../crypto';
import {
  assertRateLimit,
  clearRateLimit,
  createSession,
  getClientIp,
  logAudit,
  recordRateAttempt,
  requireSession,
} from '../db';
import { Env, httpError, jsonResponse } from '../types';

const ROLL_PATTERN = /^[0-9A-Za-z]{6,24}$/;

async function readJson<T>(request: Request): Promise<T> {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > 16_384) {
    throw httpError(413, 'PAYLOAD_TOO_LARGE', 'Request payload is too large.');
  }
  try {
    return (await request.json()) as T;
  } catch {
    throw httpError(400, 'INVALID_JSON', 'Please provide valid JSON.');
  }
}

export async function handleStudentLookup(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const url = new URL(request.url);
  const rollNo = (url.searchParams.get('roll') || '').trim();
  if (!ROLL_PATTERN.test(rollNo)) {
    throw httpError(400, 'INVALID_ROLL', 'Enter a valid Roll Number.');
  }

  const ipKey = await assertRateLimit(env, 'lookup', getClientIp(request), 30, 900);
  await recordRateAttempt(env, ipKey, 30, 900);

  const row = await env.DB.prepare(
    `SELECT s.id, s.roll_no, s.name, s.admission_status, s.status_note,
            CASE WHEN a.student_id IS NOT NULL THEN 1 ELSE 0 END AS is_registered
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
      status_note: string | null;
      is_registered: number;
    }>();

  if (!row) {
    throw httpError(404, 'ROLL_NOT_FOUND', 'No student found with that Roll Number.');
  }

  if (row.admission_status !== 'ACTIVE') {
    return jsonResponse(
      {
        status: 'cancelled',
        rollNo: row.roll_no,
        message: row.status_note
          ? `Registration unavailable (${row.status_note}).`
          : 'This admission is inactive and cannot be registered.',
      },
      cors,
      { status: 403 }
    );
  }

  if (row.is_registered) {
    return jsonResponse(
      {
        status: 'registered',
        rollNo: row.roll_no,
        message:
          'This Roll Number is already registered. Please sign in with your password, or contact the Administrator if you need an account reset.',
      },
      cors,
      { status: 409 }
    );
  }

  return jsonResponse(
    {
      status: 'available',
      rollNo: row.roll_no,
      name: row.name,
    },
    cors
  );
}

export async function handleStudentRegister(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const body = await readJson<{
    rollNo?: string;
    password?: string;
    confirmPassword?: string;
  }>(request);

  const rollNo = String(body.rollNo || '').trim();
  const password = String(body.password || '');
  const confirmPassword = String(body.confirmPassword || '');

  if (!ROLL_PATTERN.test(rollNo)) {
    throw httpError(400, 'INVALID_ROLL', 'Enter a valid Roll Number.');
  }
  if (password.length < 6 || password.length > 128) {
    throw httpError(400, 'INVALID_PASSWORD', 'Password must be between 6 and 128 characters.');
  }
  if (password !== confirmPassword) {
    throw httpError(400, 'PASSWORD_MISMATCH', 'Passwords do not match.');
  }

  const rateKey = await assertRateLimit(env, 'register', `${getClientIp(request)}:${rollNo}`, 10, 900);

  const student = await env.DB.prepare(
    `SELECT s.id, s.roll_no, s.name, s.admission_status,
            CASE WHEN a.student_id IS NOT NULL THEN 1 ELSE 0 END AS is_registered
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
      is_registered: number;
    }>();

  if (!student) {
    await recordRateAttempt(env, rateKey, 10, 900);
    throw httpError(404, 'ROLL_NOT_FOUND', 'No student found with that Roll Number.');
  }
  if (student.admission_status !== 'ACTIVE') {
    throw httpError(403, 'ADMISSION_INACTIVE', 'This admission is inactive and cannot be registered.');
  }
  if (student.is_registered) {
    throw httpError(
      409,
      'ALREADY_REGISTERED',
      'An account already exists for this Roll Number. Sign in or ask the Administrator to reset it.'
    );
  }

  const passwordHash = await hashPassword(password);
  const now = new Date().toISOString();

  try {
    await env.DB.prepare(
      `INSERT INTO student_accounts (student_id, password_hash, registered_at, last_login_at, reset_count, updated_at)
       VALUES (?, ?, ?, ?, 0, ?)`
    )
      .bind(student.id, passwordHash, now, now, now)
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('UNIQUE') || msg.includes('PRIMARY KEY') || msg.includes('CONSTRAINT')) {
      throw httpError(
        409,
        'ALREADY_REGISTERED',
        'An account already exists for this Roll Number. Sign in or ask the Administrator to reset it.'
      );
    }
    throw err;
  }

  await clearRateLimit(env, rateKey);
  const session = await createSession(env, {
    role: 'student',
    studentId: student.id,
    displayName: student.name,
  });
  await logAudit(env, 'STUDENT_REGISTERED', 'student', student.roll_no, 'Initial self-registration completed');

  return jsonResponse(
    {
      token: session.token,
      user: {
        role: 'student',
        rollNo: student.roll_no,
        displayName: student.name,
        expiresAt: session.expiresAt,
      },
    },
    cors,
    { status: 201 }
  );
}

export async function handleLogin(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const body = await readJson<{
    role?: string;
    rollNo?: string;
    password?: string;
    passcode?: string;
  }>(request);

  const role = String(body.role || '').toLowerCase();
  const ip = getClientIp(request);

  if (role === 'student') {
    const rollNo = String(body.rollNo || '').trim();
    const password = String(body.password || '');
    if (!ROLL_PATTERN.test(rollNo) || !password) {
      throw httpError(400, 'INVALID_CREDENTIALS', 'Enter both your Roll Number and password.');
    }

    const rateKey = await assertRateLimit(env, 'login_student', `${ip}:${rollNo}`, 10, 900);

    const row = await env.DB.prepare(
      `SELECT s.id, s.roll_no, s.name, s.admission_status, a.password_hash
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
        password_hash: string | null;
      }>();

    if (!row || row.admission_status !== 'ACTIVE') {
      await recordRateAttempt(env, rateKey, 10, 900);
      throw httpError(401, 'INVALID_CREDENTIALS', 'Invalid Roll Number or password.');
    }
    if (!row.password_hash) {
      throw httpError(
        403,
        'ACCOUNT_NOT_REGISTERED',
        'No account found for this Roll Number yet. Please use First-Time Sign Up to create your password.'
      );
    }

    const ok = await verifyPassword(password, row.password_hash);
    if (!ok) {
      await recordRateAttempt(env, rateKey, 10, 900);
      throw httpError(401, 'INVALID_CREDENTIALS', 'Invalid Roll Number or password.');
    }

    await clearRateLimit(env, rateKey);
    await env.DB.prepare('UPDATE student_accounts SET last_login_at = ? WHERE student_id = ?')
      .bind(new Date().toISOString(), row.id)
      .run();

    const session = await createSession(env, {
      role: 'student',
      studentId: row.id,
      displayName: row.name,
    });
    return jsonResponse(
      {
        token: session.token,
        user: {
          role: 'student',
          rollNo: row.roll_no,
          displayName: row.name,
          expiresAt: session.expiresAt,
        },
      },
      cors
    );
  }

  if (role === 'faculty' || role === 'admin') {
    const passcode = String(body.passcode || '').trim();
    if (!passcode || passcode.length > 64) {
      throw httpError(400, 'MISSING_PASSCODE', 'Enter the access passcode.');
    }

    const expected = role === 'faculty' ? env.FACULTY_PASSCODE : env.ADMIN_PASSCODE;
    if (!expected) {
      throw httpError(
        503,
        'PASSCODE_NOT_CONFIGURED',
        `${role === 'faculty' ? 'Faculty' : 'Admin'} passcode secret is not configured on the Worker.`
      );
    }

    const rateKey = await assertRateLimit(env, `login_${role}`, ip, 8, 900);
    const valid = await timingSafeStringEqual(passcode, expected);
    if (!valid) {
      await recordRateAttempt(env, rateKey, 8, 900);
      throw httpError(401, 'INVALID_PASSCODE', 'Incorrect passcode. Please try again.');
    }

    await clearRateLimit(env, rateKey);
    const displayName = role === 'admin' ? 'Administrator' : 'Faculty Member';
    const session = await createSession(env, {
      role,
      studentId: null,
      displayName,
    });
    await logAudit(env, role === 'admin' ? 'ADMIN_LOGIN' : 'FACULTY_LOGIN', role, null, null);

    return jsonResponse(
      {
        token: session.token,
        user: {
          role,
          rollNo: null,
          displayName,
          expiresAt: session.expiresAt,
        },
      },
      cors
    );
  }

  throw httpError(400, 'INVALID_ROLE', 'Unsupported login role.');
}

export async function handleMe(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const user = await requireSession(request, env);
  return jsonResponse(
    {
      user: {
        role: user.role,
        rollNo: user.rollNo,
        displayName: user.displayName,
        expiresAt: user.expiresAt,
      },
    },
    cors
  );
}

export async function handleLogout(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const auth = request.headers.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) {
      const tokenHash = await hashToken(token);
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    }
  }
  return jsonResponse({ ok: true }, cors);
}
