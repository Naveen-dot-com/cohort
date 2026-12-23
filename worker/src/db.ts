import { generateSessionToken, hashKey, hashToken } from './crypto';
import { Env, Role, SessionUser, httpError, normalizeSubjectCode, riskFor } from './types';

function isoNow(): string {
  return new Date().toISOString();
}

function isoAfterHours(hours: number): string {
  return new Date(Date.now() + hours * 3600 * 1000).toISOString();
}

export function getClientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown';
}

export async function assertRateLimit(
  env: Env,
  scope: string,
  identifier: string,
  maxAttempts: number,
  windowSeconds: number
): Promise<string> {
  const key = `${scope}:${await hashKey(identifier)}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    'SELECT attempts, window_started_at, locked_until FROM auth_attempts WHERE key = ?'
  )
    .bind(key)
    .first<{ attempts: number; window_started_at: number; locked_until: number }>();

  if (row && row.locked_until > nowSec) {
    const retryAfter = Math.max(1, row.locked_until - nowSec);
    throw httpError(
      429,
      'RATE_LIMITED',
      `Too many attempts. Please wait ${Math.ceil(retryAfter / 60)} minute(s) and try again.`
    );
  }
  if (row && nowSec - row.window_started_at < windowSeconds && row.attempts >= maxAttempts) {
    const lockUntil = nowSec + Math.min(windowSeconds, 900);
    await env.DB.prepare('UPDATE auth_attempts SET locked_until = ? WHERE key = ?')
      .bind(lockUntil, key)
      .run();
    throw httpError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.');
  }
  return key;
}

export async function recordRateAttempt(
  env: Env,
  key: string,
  maxAttempts: number,
  windowSeconds: number
): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    'SELECT attempts, window_started_at FROM auth_attempts WHERE key = ?'
  )
    .bind(key)
    .first<{ attempts: number; window_started_at: number }>();

  if (!row || nowSec - row.window_started_at >= windowSeconds) {
    await env.DB.prepare(
      'INSERT OR REPLACE INTO auth_attempts (key, attempts, window_started_at, locked_until) VALUES (?, 1, ?, 0)'
    )
      .bind(key, nowSec)
      .run();
    return;
  }

  const next = row.attempts + 1;
  const lockUntil = next >= maxAttempts ? nowSec + Math.min(windowSeconds, 900) : 0;
  await env.DB.prepare('UPDATE auth_attempts SET attempts = ?, locked_until = ? WHERE key = ?')
    .bind(next, lockUntil, key)
    .run();
}

export async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare('DELETE FROM auth_attempts WHERE key = ?').bind(key).run();
}

export async function createSession(
  env: Env,
  payload: { role: Role; studentId: number | null; displayName: string }
): Promise<{ token: string; expiresAt: string; sessionId: string }> {
  const ttlHours = Math.max(1, Math.min(720, Number(env.SESSION_TTL_HOURS) || 168));
  const sessionId = crypto.randomUUID();
  const token = generateSessionToken();
  const tokenHash = await hashToken(token);
  const now = isoNow();
  const expiresAt = isoAfterHours(ttlHours);

  await env.DB.prepare(
    `INSERT INTO sessions (id, token_hash, role, student_id, display_name, created_at, expires_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(sessionId, tokenHash, payload.role, payload.studentId, payload.displayName, now, expiresAt, now)
    .run();

  return { token, expiresAt, sessionId };
}

export async function getAuthenticatedSession(request: Request, env: Env): Promise<SessionUser | null> {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  if (!token || token.length < 24 || token.length > 200) return null;

  const tokenHash = await hashToken(token);
  const now = isoNow();

  const row = await env.DB.prepare(
    `SELECT se.id, se.role, se.student_id, se.display_name, se.expires_at, st.roll_no
     FROM sessions se
     LEFT JOIN students st ON st.id = se.student_id
     WHERE se.token_hash = ? AND se.expires_at > ?`
  )
    .bind(tokenHash, now)
    .first<{
      id: string;
      role: Role;
      student_id: number | null;
      display_name: string;
      expires_at: string;
      roll_no: string | null;
    }>();

  if (!row) return null;

  return {
    sessionId: row.id,
    role: row.role,
    studentId: row.student_id,
    rollNo: row.roll_no,
    displayName: row.display_name,
    expiresAt: row.expires_at,
  };
}

export async function requireSession(request: Request, env: Env, allowedRoles?: Role[]): Promise<SessionUser> {
  const user = await getAuthenticatedSession(request, env);
  if (!user) {
    throw httpError(401, 'UNAUTHORIZED', 'Please sign in to access Cohort.');
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    throw httpError(403, 'FORBIDDEN', 'You do not have permission to access this resource.');
  }
  return user;
}

export async function logAudit(
  env: Env,
  action: string,
  actorRole: Role | 'system',
  targetRollNo: string | null,
  details: string | null
): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO admin_audit_logs (action, actor_role, target_roll_no, details) VALUES (?, ?, ?, ?)'
  )
    .bind(action, actorRole, targetRollNo, details)
    .run();
}

export async function pruneExpiredSessions(env: Env): Promise<void> {
  const now = isoNow();
  const staleCutoff = Math.floor(Date.now() / 1000) - 86400;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM auth_attempts WHERE window_started_at < ? AND locked_until < ?').bind(
      staleCutoff,
      Math.floor(Date.now() / 1000)
    ),
  ]);
}

function competitionRanks<T extends Record<string, unknown>>(rows: T[], key: keyof T): Map<number, number> {
  const map = new Map<number, number>();
  for (let i = 0; i < rows.length; i++) {
    const val = Number(rows[i][key] ?? 0);
    let greater = 0;
    for (let j = 0; j < rows.length; j++) {
      if (Number(rows[j][key] ?? 0) > val) greater++;
    }
    map.set(i, greater + 1);
  }
  return map;
}

export async function getStudentDetail(env: Env, rollNo: string) {
  const student = await env.DB.prepare(
    `SELECT s.id, s.roll_no, s.enrollment_no, s.name, s.hindi_name, s.father_name, s.gender,
            s.admission_status, s.status_note, s.result_status, s.total_marks, s.max_marks,
            s.overall_cgpa, s.photo_data_url,
            i.code AS institute_code, i.name AS institute_name,
            c.code AS course_code, c.name AS course_name,
            b.code AS branch_code, b.name AS branch_name
     FROM students s
     LEFT JOIN institutes i ON i.id = s.institute_id
     LEFT JOIN courses c ON c.id = s.course_id
     LEFT JOIN branches b ON b.id = s.branch_id
     WHERE s.roll_no = ?`
  )
    .bind(rollNo)
    .first<{
      id: number;
      roll_no: string;
      enrollment_no: string | null;
      name: string;
      hindi_name: string | null;
      father_name: string | null;
      gender: string | null;
      admission_status: string;
      status_note: string | null;
      result_status: string;
      total_marks: number | null;
      max_marks: number;
      overall_cgpa: number | null;
      photo_data_url: string | null;
      institute_code: string | null;
      institute_name: string | null;
      course_code: string | null;
      course_name: string | null;
      branch_code: string | null;
      branch_name: string | null;
    }>();

  if (!student) {
    throw httpError(404, 'STUDENT_NOT_FOUND', 'Student record not found.');
  }

  const [specsRes, semRes, marksRes, copRes, moocsRes, sessionRes, acctRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT sp.code, sp.name, sp.faculty_name, ss.slot_order
       FROM student_specializations ss
       JOIN specializations sp ON sp.id = ss.specialization_id
       WHERE ss.student_id = ?
       ORDER BY ss.slot_order ASC`
    ).bind(student.id),
    env.DB.prepare(
      `SELECT id, semester_number, parity, total_subjects, theory_subjects, practical_subjects,
              marks_obtained, max_marks, result_status, sgpa, declared_on
       FROM student_semester_results
       WHERE student_id = ?
       ORDER BY semester_number ASC`
    ).bind(student.id),
    env.DB.prepare(
      `SELECT sr.semester_number, sub.code, sub.normalized_code, sub.name, sub.credits, sub.is_qualifying,
              m.subject_type, m.internal_marks, m.external_marks, m.total_marks,
              m.is_internal_absent, m.is_external_absent, m.back_paper_marks, m.back_paper_code,
              m.is_grace_pass, m.grade, m.is_cop_failed, m.attempt_number
       FROM student_marks m
       JOIN student_semester_results sr ON sr.id = m.semester_result_id
       JOIN subjects sub ON sub.id = m.subject_id
       WHERE m.student_id = ?
       ORDER BY sr.semester_number ASC, sub.display_order ASC, m.attempt_number DESC`
    ).bind(student.id),
    env.DB.prepare(
      `SELECT sub.code, sub.normalized_code, sub.name, c.origin_semester, c.status
       FROM student_carry_over_papers c
       JOIN subjects sub ON sub.id = c.subject_id
       WHERE c.student_id = ?
       ORDER BY c.origin_semester ASC, sub.normalized_code ASC`
    ).bind(student.id),
    env.DB.prepare(
      `SELECT course_title, provider, course_code, certificate_id, duration_weeks, score_percent, completed_on, credits_earned
       FROM student_moocs_certifications
       WHERE student_id = ?
       ORDER BY completed_on DESC`
    ).bind(student.id),
    env.DB.prepare(
      `SELECT sr.semesters_label, sr.result_status, sr.marks_obtained, sr.max_marks, sr.cop_codes, a.label, a.exam_type
       FROM student_session_results sr
       JOIN academic_sessions a ON a.id = sr.session_id
       WHERE sr.student_id = ? AND sr.is_latest = 1
       LIMIT 1`
    ).bind(student.id),
    env.DB.prepare(
      'SELECT registered_at, last_login_at, reset_count FROM student_accounts WHERE student_id = ?'
    ).bind(student.id),
  ]);

  const specs = (specsRes.results || []) as Array<{
    code: string;
    name: string;
    faculty_name: string | null;
    slot_order: number;
  }>;
  const semestersRaw = (semRes.results || []) as Array<{
    id: number;
    semester_number: number;
    parity: string;
    total_subjects: number;
    theory_subjects: number;
    practical_subjects: number;
    marks_obtained: number | null;
    max_marks: number;
    result_status: string | null;
    sgpa: number | null;
    declared_on: string | null;
  }>;
  const marksRaw = (marksRes.results || []) as Array<{
    semester_number: number;
    code: string;
    normalized_code: string;
    name: string;
    credits: number;
    is_qualifying: number;
    subject_type: string;
    internal_marks: number | null;
    external_marks: number | null;
    total_marks: number | null;
    is_internal_absent: number;
    is_external_absent: number;
    back_paper_marks: number | null;
    back_paper_code: string | null;
    is_grace_pass: number;
    grade: string | null;
    is_cop_failed: number;
    attempt_number: number;
  }>;
  const cops = (copRes.results || []) as Array<{
    code: string;
    normalized_code: string;
    name: string;
    origin_semester: number;
    status: string;
  }>;
  const sessionRow = ((sessionRes.results || [])[0] || null) as {
    semesters_label: string | null;
    result_status: string | null;
    marks_obtained: number | null;
    max_marks: number;
    cop_codes: string | null;
    label: string;
    exam_type: string;
  } | null;
  const acctRow = ((acctRes.results || [])[0] || null) as {
    registered_at: string;
    last_login_at: string | null;
    reset_count: number;
  } | null;

  // Deduplicate by subject if multiple future attempts exist (latest attempt first)
  const marksBySem: Record<number, typeof marksRaw> = {};
  const seenKeys = new Set<string>();
  for (const m of marksRaw) {
    const k = `${m.semester_number}:${m.normalized_code}`;
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    if (!marksBySem[m.semester_number]) marksBySem[m.semester_number] = [];
    marksBySem[m.semester_number].push(m);
  }

  const semesters = semestersRaw.map((sr) => ({
    semesterNumber: sr.semester_number,
    parity: sr.parity,
    totalSubjects: sr.total_subjects,
    theorySubjects: sr.theory_subjects,
    practicalSubjects: sr.practical_subjects,
    marksObtained: sr.marks_obtained,
    maxMarks: sr.max_marks,
    resultStatus: sr.result_status,
    sgpa: sr.sgpa,
    declaredOn: sr.declared_on,
    subjects: (marksBySem[sr.semester_number] || []).map((m) => ({
      code: m.code,
      normalizedCode: m.normalized_code,
      name: m.name,
      credits: m.credits,
      isQualifying: Boolean(m.is_qualifying),
      type: m.subject_type,
      internal: m.internal_marks,
      external: m.external_marks,
      total: m.total_marks,
      isInternalAbsent: Boolean(m.is_internal_absent),
      isExternalAbsent: Boolean(m.is_external_absent),
      backPaperMarks: m.back_paper_marks,
      backPaperCode: m.back_paper_code,
      isGracePass: Boolean(m.is_grace_pass),
      grade: m.grade,
      isCopFailed: Boolean(m.is_cop_failed),
    })),
  }));

  const copCodes = cops.filter((c) => c.status === 'OPEN').map((c) => c.code);
  const totalMarks = student.total_marks ?? 0;

  // Theory focus & strong areas matching original HTML rules
  const theoryFlat = semesters.flatMap((sem) =>
    sem.subjects
      .filter((s) => s.type === 'Theory' && typeof s.total === 'number')
      .map((s) => ({
        semester: sem.semesterNumber,
        code: s.code,
        normalizedCode: s.normalizedCode,
        name: s.name,
        total: s.total as number,
        isCopFailed: s.isCopFailed,
        grade: s.grade,
        priority:
          (s.total as number) < 40
            ? 'Critical'
            : (s.total as number) < 50
            ? 'High'
            : (s.total as number) < 60
            ? 'Medium'
            : (s.total as number) < 70
            ? 'Moderate'
            : 'Strong',
        gapTo70: Math.max(0, 70 - (s.total as number)),
      }))
  );
  theoryFlat.sort((a, b) => a.total - b.total);

  return {
    rollNo: student.roll_no,
    enrollmentNo: student.enrollment_no,
    name: student.name,
    hindiName: student.hindi_name,
    fatherName: student.father_name,
    gender: student.gender,
    institute: student.institute_code ? { code: student.institute_code, name: student.institute_name } : null,
    course: student.course_code ? { code: student.course_code, name: student.course_name } : null,
    branch: student.branch_code ? { code: student.branch_code, name: student.branch_name } : null,
    admissionStatus: student.admission_status,
    statusNote: student.status_note,
    resultStatus: student.result_status,
    totalMarks: student.total_marks,
    maxMarks: student.max_marks,
    percentage: student.total_marks !== null ? Number((student.total_marks / 20).toFixed(1)) : null,
    cgpa: student.overall_cgpa,
    photoDataUrl: student.photo_data_url,
    risk: student.admission_status === 'ACTIVE' ? riskFor(totalMarks, student.result_status, copCodes.length) : null,
    cop: sessionRow?.cop_codes || (copCodes.length ? copCodes.join(', ') : null),
    copList: cops,
    sessionSummary: sessionRow,
    specializations: specs.map((sp) => ({
      code: sp.code,
      name: sp.name,
      facultyName: sp.faculty_name,
    })),
    semesters,
    moocs: moocsRes.results || [],
    focusAreas: theoryFlat.filter((x) => x.total < 70).slice(0, 4),
    strongAreas: theoryFlat
      .filter((x) => x.total >= 70)
      .slice(-4)
      .reverse(),
    account: acctRow
      ? {
          registered: true,
          registeredAt: acctRow.registered_at,
          lastLoginAt: acctRow.last_login_at,
          resetCount: acctRow.reset_count,
        }
      : { registered: false, registeredAt: null, lastLoginAt: null, resetCount: 0 },
  };
}

export async function getCohortBootstrap(env: Env, user: SessionUser) {
  const [specsRes, subjectsRes, activeRes, cancelledRes, allMarksRes, acctCountRes, stuSpecsRes, copRes] =
    await env.DB.batch([
      env.DB.prepare(
        'SELECT id, code, name, faculty_name, display_order FROM specializations ORDER BY display_order ASC'
      ),
      env.DB.prepare(
        `SELECT sub.id, sub.code, sub.normalized_code, sub.name, sub.syllabus_title, sub.subject_type,
                sub.semester_number, sub.credits, sub.is_compulsory, sub.is_qualifying,
                sub.specialization_id, sp.code AS spec_code,
                EXISTS (SELECT 1 FROM syllabus_units u WHERE u.subject_id = sub.id) AS has_syllabus
         FROM subjects sub
         LEFT JOIN specializations sp ON sp.id = sub.specialization_id
         ORDER BY sub.semester_number ASC, sub.is_compulsory DESC, sub.display_order ASC`
      ),
      env.DB.prepare(
        `SELECT s.id, s.roll_no, s.enrollment_no, s.name, s.father_name, s.result_status,
                s.total_marks, s.max_marks, s.overall_cgpa, s.photo_data_url,
                sr1.marks_obtained AS s1_marks, sr1.sgpa AS s1_sgpa,
                sr2.marks_obtained AS s2_marks, sr2.sgpa AS s2_sgpa,
                ss.cop_codes
         FROM students s
         LEFT JOIN student_semester_results sr1 ON sr1.student_id = s.id AND sr1.semester_number = 1
         LEFT JOIN student_semester_results sr2 ON sr2.student_id = s.id AND sr2.semester_number = 2
         LEFT JOIN student_session_results ss ON ss.student_id = s.id AND ss.is_latest = 1
         WHERE s.admission_status = 'ACTIVE'
         ORDER BY CAST(s.roll_no AS INTEGER) ASC, s.roll_no ASC`
      ),
      env.DB.prepare(
        `SELECT roll_no, name, admission_status, status_note
         FROM students
         WHERE admission_status != 'ACTIVE'
         ORDER BY CAST(roll_no AS INTEGER) ASC, roll_no ASC`
      ),
      env.DB.prepare(
        `SELECT s.roll_no, s.name, sr.semester_number, sub.code, sub.normalized_code,
                sub.name AS subject_name, m.subject_type, m.total_marks, m.is_cop_failed
         FROM student_marks m
         JOIN students s ON s.id = m.student_id
         JOIN student_semester_results sr ON sr.id = m.semester_result_id
         JOIN subjects sub ON sub.id = m.subject_id
         WHERE s.admission_status = 'ACTIVE' AND m.attempt_number = 1
         ORDER BY sr.semester_number ASC, sub.display_order ASC`
      ),
      env.DB.prepare(
        `SELECT
           (SELECT COUNT(*) FROM students) AS total_students,
           (SELECT COUNT(*) FROM students WHERE admission_status = 'ACTIVE') AS active_students,
           (SELECT COUNT(*) FROM students WHERE admission_status != 'ACTIVE') AS cancelled_students,
           (SELECT COUNT(*) FROM student_accounts) AS registered_count`
      ),
      env.DB.prepare(
        `SELECT s.roll_no, sp.code AS spec_code, ss.slot_order
         FROM student_specializations ss
         JOIN students s ON s.id = ss.student_id
         JOIN specializations sp ON sp.id = ss.specialization_id
         ORDER BY ss.slot_order ASC`
      ),
      env.DB.prepare(
        `SELECT s.roll_no, COUNT(*) AS open_cop_count
         FROM student_carry_over_papers c
         JOIN students s ON s.id = c.student_id
         WHERE c.status = 'OPEN'
         GROUP BY s.roll_no`
      ),
    ]);

  const specs = (specsRes.results || []) as Array<{
    id: number;
    code: string;
    name: string;
    faculty_name: string | null;
    display_order: number;
  }>;
  const subjects = (subjectsRes.results || []) as Array<{
    id: number;
    code: string;
    normalized_code: string;
    name: string;
    syllabus_title: string | null;
    subject_type: string;
    semester_number: number;
    credits: number;
    is_compulsory: number;
    is_qualifying: number;
    specialization_id: number | null;
    spec_code: string | null;
    has_syllabus: number;
  }>;
  const activeRows = (activeRes.results || []) as Array<{
    id: number;
    roll_no: string;
    enrollment_no: string | null;
    name: string;
    father_name: string | null;
    result_status: string;
    total_marks: number;
    max_marks: number;
    overall_cgpa: number;
    photo_data_url: string | null;
    s1_marks: number;
    s1_sgpa: number;
    s2_marks: number;
    s2_sgpa: number;
    cop_codes: string | null;
  }>;

  const specMap = new Map<string, string[]>();
  for (const r of (stuSpecsRes.results || []) as Array<{ roll_no: string; spec_code: string }>) {
    const arr = specMap.get(r.roll_no) || [];
    arr.push(r.spec_code);
    specMap.set(r.roll_no, arr);
  }

  const copCountMap = new Map<string, number>();
  for (const r of (copRes.results || []) as Array<{ roll_no: string; open_cop_count: number }>) {
    copCountMap.set(r.roll_no, Number(r.open_cop_count));
  }

  const rankTotal = competitionRanks(activeRows, 'total_marks');
  const rankS1 = competitionRanks(activeRows, 's1_marks');
  const rankS2 = competitionRanks(activeRows, 's2_marks');

  const cohort = activeRows.map((r, i) => {
    const copCount = copCountMap.get(r.roll_no) || 0;
    const isSelfOrAdmin = user.role === 'admin' || user.rollNo === r.roll_no;
    return {
      rollNo: r.roll_no,
      enrollmentNo: isSelfOrAdmin ? r.enrollment_no : null,
      name: r.name,
      fatherName: isSelfOrAdmin ? r.father_name : null,
      resultStatus: r.result_status,
      totalMarks: r.total_marks,
      maxMarks: r.max_marks,
      percentage: Number((r.total_marks / 20).toFixed(1)),
      s1Marks: r.s1_marks,
      s1Sgpa: r.s1_sgpa,
      s2Marks: r.s2_marks,
      s2Sgpa: r.s2_sgpa,
      cgpa: Number(((r.s1_sgpa + r.s2_sgpa) / 2).toFixed(2)),
      sgpaDelta: Number((r.s2_sgpa - r.s1_sgpa).toFixed(2)),
      rank: rankTotal.get(i) || i + 1,
      rankS1: rankS1.get(i) || i + 1,
      rankS2: rankS2.get(i) || i + 1,
      copCount,
      cop: isSelfOrAdmin ? r.cop_codes : null,
      risk: riskFor(r.total_marks, r.result_status, copCount),
      specs: specMap.get(r.roll_no) || [],
      photoDataUrl: r.photo_data_url || null,
    };
  });

  // Compute class-level analytics
  const n = cohort.length;
  const resultCounts = { PASS: 0, PCP: 0, PWG: 0 };
  const riskCounts = { High: 0, Medium: 0, Low: 0 };
  const histBands = [
    { label: '<55%', min: 0, max: 55, count: 0 },
    { label: '55–60%', min: 55, max: 60, count: 0 },
    { label: '60–65%', min: 60, max: 65, count: 0 },
    { label: '65–70%', min: 65, max: 70, count: 0 },
    { label: '70–75%', min: 70, max: 75, count: 0 },
    { label: '75%+', min: 75, max: 101, count: 0 },
  ];

  for (const s of cohort) {
    if (s.resultStatus in resultCounts) {
      resultCounts[s.resultStatus as keyof typeof resultCounts]++;
    }
    riskCounts[s.risk]++;
    const band = histBands.find((b) => s.percentage >= b.min && s.percentage < b.max);
    if (band) band.count++;
  }

  const allMarks = (allMarksRes.results || []) as Array<{
    roll_no: string;
    name: string;
    semester_number: number;
    code: string;
    normalized_code: string;
    subject_name: string;
    subject_type: string;
    total_marks: number | null;
    is_cop_failed: number;
  }>;

  const subjectBucket = new Map<
    string,
    {
      semester: number;
      code: string;
      normalizedCode: string;
      name: string;
      type: string;
      scores: Array<{ rollNo: string; name: string; total: number }>;
      failCount: number;
    }
  >();

  for (const m of allMarks) {
    const key = `${m.semester_number}:${m.normalized_code}`;
    let entry = subjectBucket.get(key);
    if (!entry) {
      entry = {
        semester: m.semester_number,
        code: m.code,
        normalizedCode: m.normalized_code,
        name: m.subject_name,
        type: m.subject_type,
        scores: [],
        failCount: 0,
      };
      subjectBucket.set(key, entry);
    }
    const t = typeof m.total_marks === 'number' ? m.total_marks : 0;
    entry.scores.push({ rollNo: m.roll_no, name: m.name, total: t });
    if (m.is_cop_failed) entry.failCount++;
  }

  const subjectAnalytics = Array.from(subjectBucket.values()).map((entry) => {
    const avg = entry.scores.length
      ? entry.scores.reduce((sum, x) => sum + x.total, 0) / entry.scores.length
      : 0;
    const top = entry.scores
      .slice()
      .sort((a, b) => b.total - a.total)
      .slice(0, 3);
    const min = entry.scores.length ? Math.min(...entry.scores.map((x) => x.total)) : 0;
    const max = entry.scores.length ? Math.max(...entry.scores.map((x) => x.total)) : 0;
    return {
      semester: entry.semester,
      code: entry.code,
      normalizedCode: entry.normalizedCode,
      name: entry.name,
      type: entry.type,
      average: Number(avg.toFixed(1)),
      min,
      max,
      failCount: entry.failCount,
      top3: top,
    };
  });

  const avgOverallMarks = n ? cohort.reduce((a, s) => a + s.totalMarks, 0) / n : 0;
  const avgS1 = n ? cohort.reduce((a, s) => a + s.s1Marks, 0) / n : 0;
  const avgS2 = n ? cohort.reduce((a, s) => a + s.s2Marks, 0) / n : 0;
  const avgCgpa = n ? cohort.reduce((a, s) => a + s.cgpa, 0) / n : 0;

  const topS1 = cohort
    .slice()
    .sort((a, b) => b.s1Marks - a.s1Marks)
    .slice(0, 3)
    .map((s) => ({ rollNo: s.rollNo, name: s.name, marks: s.s1Marks, sgpa: s.s1Sgpa, photoDataUrl: s.photoDataUrl }));
  const topS2 = cohort
    .slice()
    .sort((a, b) => b.s2Marks - a.s2Marks)
    .slice(0, 3)
    .map((s) => ({ rollNo: s.rollNo, name: s.name, marks: s.s2Marks, sgpa: s.s2Sgpa, photoDataUrl: s.photoDataUrl }));
  const topOverallList = cohort
    .slice()
    .sort((a, b) => b.totalMarks - a.totalMarks)
    .slice(0, 3)
    .map((s) => ({
      rollNo: s.rollNo,
      name: s.name,
      marks: s.totalMarks,
      percentage: s.percentage,
      cgpa: s.cgpa,
      photoDataUrl: s.photoDataUrl,
    }));
  const topOverall = cohort
    .slice()
    .sort((a, b) => b.totalMarks - a.totalMarks)[0] || null;

  const acctCounts = ((acctCountRes.results || [])[0] || {
    total_students: 0,
    active_students: 0,
    cancelled_students: 0,
    registered_count: 0,
  }) as {
    total_students: number;
    active_students: number;
    cancelled_students: number;
    registered_count: number;
  };

  const myDetail = user.role === 'student' && user.rollNo ? await getStudentDetail(env, user.rollNo) : null;

  const cancelledProfiles =
    user.role === 'student'
      ? []
      : ((cancelledRes.results || []) as Array<{
          roll_no: string;
          name: string;
          admission_status: string;
          status_note: string | null;
        }>).map((r) => ({
          rollNo: r.roll_no,
          name: r.name,
          admissionStatus: r.admission_status,
          statusNote: r.status_note,
        }));

  return {
    user: {
      role: user.role,
      displayName: user.displayName,
      rollNo: user.rollNo,
      expiresAt: user.expiresAt,
    },
    specializations: specs.map((sp) => ({
      code: sp.code,
      name: sp.name,
      facultyName: sp.faculty_name,
    })),
    subjects: subjects.map((sub) => ({
      code: sub.code,
      normalizedCode: sub.normalized_code,
      name: sub.name,
      syllabusTitle: sub.syllabus_title,
      type: sub.subject_type,
      semester: sub.semester_number,
      credits: sub.credits,
      isCompulsory: Boolean(sub.is_compulsory),
      isQualifying: Boolean(sub.is_qualifying),
      specCode: sub.spec_code,
      hasSyllabus: Boolean(sub.has_syllabus),
    })),
    cohort,
    cancelledProfiles,
    analytics: {
      classSize: n,
      avgOverallMarks: Number(avgOverallMarks.toFixed(1)),
      avgOverallPct: Number((avgOverallMarks / 20).toFixed(1)),
      avgCgpa: Number(avgCgpa.toFixed(2)),
      avgS1Marks: Number(avgS1.toFixed(1)),
      avgS2Marks: Number(avgS2.toFixed(1)),
      passRate: n ? Number(((resultCounts.PASS / n) * 100).toFixed(1)) : 0,
      attentionCount: cohort.filter((s) => s.percentage < 60 || s.resultStatus !== 'PASS').length,
      resultCounts,
      riskCounts,
      histogram: histBands.map((b) => ({ label: b.label, count: b.count })),
      topScore: topOverall
        ? {
            rollNo: topOverall.rollNo,
            name: topOverall.name,
            totalMarks: topOverall.totalMarks,
            percentage: topOverall.percentage,
            photoDataUrl: topOverall.photoDataUrl,
          }
        : null,
      topOverall: topOverallList,
      topS1,
      topS2,
      sem1Subjects: subjectAnalytics.filter((x) => x.semester === 1),
      sem2Subjects: subjectAnalytics.filter((x) => x.semester === 2),
    },
    myDetail,
    accountStats:
      user.role === 'admin'
        ? {
            totalStudents: acctCounts.total_students,
            activeStudents: acctCounts.active_students,
            cancelledStudents: acctCounts.cancelled_students,
            registeredCount: acctCounts.registered_count,
          }
        : null,
  };
}

export async function getComparisonData(env: Env, rolls: string[]) {
  const uniqueRolls = [...new Set(rolls.map((r) => r.trim()).filter(Boolean))].slice(0, 4);
  if (uniqueRolls.length < 2) {
    throw httpError(400, 'INVALID_COMPARISON', 'Select at least 2 students to compare.');
  }
  const placeholders = uniqueRolls.map(() => '?').join(',');

  const [studentsRes, marksRes] = await env.DB.batch([
    env.DB.prepare(
      `SELECT s.roll_no, s.name, s.result_status, s.total_marks, s.overall_cgpa, s.photo_data_url,
              sr1.marks_obtained AS s1_marks, sr1.sgpa AS s1_sgpa,
              sr2.marks_obtained AS s2_marks, sr2.sgpa AS s2_sgpa
       FROM students s
       LEFT JOIN student_semester_results sr1 ON sr1.student_id = s.id AND sr1.semester_number = 1
       LEFT JOIN student_semester_results sr2 ON sr2.student_id = s.id AND sr2.semester_number = 2
       WHERE s.admission_status = 'ACTIVE' AND s.roll_no IN (${placeholders})`
    ).bind(...uniqueRolls),
    env.DB.prepare(
      `SELECT s.roll_no, sr.semester_number, sub.code, sub.normalized_code, sub.name,
              sub.display_order, m.total_marks, m.is_cop_failed, m.grade
       FROM student_marks m
       JOIN students s ON s.id = m.student_id
       JOIN student_semester_results sr ON sr.id = m.semester_result_id
       JOIN subjects sub ON sub.id = m.subject_id
       WHERE s.admission_status = 'ACTIVE'
         AND m.subject_type = 'Theory'
         AND m.attempt_number = 1
         AND s.roll_no IN (${placeholders})
       ORDER BY sr.semester_number ASC, sub.display_order ASC`
    ).bind(...uniqueRolls),
  ]);

  const studentRows = (studentsRes.results || []) as Array<{
    roll_no: string;
    name: string;
    result_status: string;
    total_marks: number;
    overall_cgpa: number;
    photo_data_url: string | null;
    s1_marks: number;
    s1_sgpa: number;
    s2_marks: number;
    s2_sgpa: number;
  }>;

  if (studentRows.length < 2) {
    throw httpError(404, 'STUDENTS_NOT_FOUND', 'At least 2 valid active students are required.');
  }

  // Keep user-selected ordering
  const orderMap = new Map(uniqueRolls.map((r, i) => [r, i]));
  studentRows.sort((a, b) => (orderMap.get(a.roll_no) ?? 99) - (orderMap.get(b.roll_no) ?? 99));

  const marksRows = (marksRes.results || []) as Array<{
    roll_no: string;
    semester_number: number;
    code: string;
    normalized_code: string;
    name: string;
    display_order: number;
    total_marks: number | null;
    is_cop_failed: number;
    grade: string | null;
  }>;

  const subjectMap = new Map<
    string,
    { semester: number; code: string; name: string; order: number; byRoll: Record<string, number | null> }
  >();
  for (const m of marksRows) {
    const key = `${m.semester_number}:${m.normalized_code}`;
    let entry = subjectMap.get(key);
    if (!entry) {
      entry = { semester: m.semester_number, code: m.code, name: m.name, order: m.display_order, byRoll: {} };
      subjectMap.set(key, entry);
    }
    entry.byRoll[m.roll_no] = m.total_marks;
  }

  const orderedRolls = studentRows.map((s) => s.roll_no);
  const subjects = Array.from(subjectMap.values())
    .sort((a, b) => a.semester - b.semester || a.order - b.order)
    .map((entry) => {
      const scores = orderedRolls.map((r) => entry.byRoll[r] ?? null);
      const valid = scores.filter((v): v is number => typeof v === 'number');
      const best = valid.length ? Math.max(...valid) : null;
      const bestRolls =
        best !== null ? orderedRolls.filter((_, idx) => scores[idx] === best) : [];
      return {
        semester: entry.semester,
        code: entry.code,
        name: entry.name,
        scores,
        bestScore: best,
        bestRolls,
      };
    });

  return {
    students: studentRows.map((s) => ({
      rollNo: s.roll_no,
      name: s.name,
      resultStatus: s.result_status,
      totalMarks: s.total_marks,
      cgpa: Number(((s.s1_sgpa + s.s2_sgpa) / 2).toFixed(2)),
      s1Marks: s.s1_marks,
      s1Sgpa: s.s1_sgpa,
      s2Marks: s.s2_marks,
      s2Sgpa: s.s2_sgpa,
      photoDataUrl: s.photo_data_url || null,
    })),
    sem1Subjects: subjects.filter((s) => s.semester === 1),
    sem2Subjects: subjects.filter((s) => s.semester === 2),
  };
}

export async function getSyllabusByCode(env: Env, rawCode: string) {
  const norm = normalizeSubjectCode(rawCode);
  const subject = await env.DB.prepare(
    `SELECT sub.id, sub.code, sub.normalized_code, sub.name, sub.syllabus_title,
            sub.subject_type, sub.semester_number, sub.credits, sub.is_compulsory,
            sp.code AS spec_code, sp.name AS spec_name, sp.faculty_name
     FROM subjects sub
     LEFT JOIN specializations sp ON sp.id = sub.specialization_id
     WHERE sub.normalized_code = ?`
  )
    .bind(norm)
    .first<{
      id: number;
      code: string;
      normalized_code: string;
      name: string;
      syllabus_title: string | null;
      subject_type: string;
      semester_number: number;
      credits: number;
      is_compulsory: number;
      spec_code: string | null;
      spec_name: string | null;
      faculty_name: string | null;
    }>();

  if (!subject) {
    throw httpError(404, 'SUBJECT_NOT_FOUND', `Subject "${rawCode}" was not found.`);
  }

  const unitsRes = await env.DB.prepare(
    `SELECT unit_key, heading, content, sort_order
     FROM syllabus_units
     WHERE subject_id = ?
     ORDER BY sort_order ASC`
  )
    .bind(subject.id)
    .all<{ unit_key: string; heading: string; content: string; sort_order: number }>();

  return {
    code: subject.code,
    normalizedCode: subject.normalized_code,
    name: subject.name,
    syllabusTitle: subject.syllabus_title || subject.name,
    type: subject.subject_type,
    semester: subject.semester_number,
    credits: subject.credits,
    isCompulsory: Boolean(subject.is_compulsory),
    specialization: subject.spec_code
      ? { code: subject.spec_code, name: subject.spec_name, facultyName: subject.faculty_name }
      : null,
    units: (unitsRes.results || []).map((u) => ({
      key: u.unit_key,
      heading: u.heading,
      content: u.content,
    })),
  };
}
