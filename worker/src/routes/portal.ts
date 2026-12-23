import {
  getCohortBootstrap,
  getComparisonData,
  getStudentDetail,
  getSyllabusByCode,
  requireSession,
} from '../db';
import { Env, httpError, jsonResponse } from '../types';

const ALLOWED_PHOTO_PREFIX = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_PHOTO_CHARS = 360_000; // ~260 KB binary max after client compression

export async function handleBootstrap(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  const user = await requireSession(request, env);
  const payload = await getCohortBootstrap(env, user);
  return jsonResponse(payload, cors);
}

export async function handleStudentDetail(
  request: Request,
  env: Env,
  cors: Record<string, string>,
  rollNo: string
): Promise<Response> {
  const user = await requireSession(request, env);
  if (user.role === 'faculty') {
    throw httpError(
      403,
      'FORBIDDEN',
      'Faculty access provides cohort analytics, leaderboard, comparisons, and curriculum views.'
    );
  }
  if (user.role === 'student' && user.rollNo !== rollNo) {
    throw httpError(403, 'FORBIDDEN', 'Students can only view their own academic record.');
  }
  const detail = await getStudentDetail(env, rollNo);
  return jsonResponse(detail, cors);
}

export async function handleCompare(
  request: Request,
  env: Env,
  cors: Record<string, string>
): Promise<Response> {
  await requireSession(request, env);
  const url = new URL(request.url);
  const raw = url.searchParams.get('rolls') || '';
  const rolls = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const data = await getComparisonData(env, rolls);
  return jsonResponse(data, cors);
}

export async function handleSyllabus(
  request: Request,
  env: Env,
  cors: Record<string, string>,
  code: string
): Promise<Response> {
  await requireSession(request, env);
  const data = await getSyllabusByCode(env, decodeURIComponent(code));
  return jsonResponse(data, cors);
}

export async function handleUpdatePhoto(
  request: Request,
  env: Env,
  cors: Record<string, string>,
  targetRoll?: string,
  clearOnly = false
): Promise<Response> {
  const user = await requireSession(request, env, ['student', 'admin']);
  const rollNo = user.role === 'admin' && targetRoll ? targetRoll : user.rollNo;
  if (!rollNo) {
    throw httpError(400, 'MISSING_ROLL', 'Roll Number is required.');
  }
  if (user.role === 'student' && rollNo !== user.rollNo) {
    throw httpError(403, 'FORBIDDEN', 'You can only update your own profile photo.');
  }

  let dataUrl: string | null = null;
  if (!clearOnly) {
    let body: { dataUrl?: string | null };
    try {
      body = (await request.json()) as { dataUrl?: string | null };
    } catch {
      throw httpError(400, 'INVALID_JSON', 'Invalid JSON body.');
    }
    dataUrl = body.dataUrl ?? null;
    if (dataUrl !== null) {
      if (typeof dataUrl !== 'string' || dataUrl.length > MAX_PHOTO_CHARS || !ALLOWED_PHOTO_PREFIX.test(dataUrl)) {
        throw httpError(
          400,
          'INVALID_PHOTO',
          'Upload a valid JPEG, PNG, or WebP image under 250 KB.'
        );
      }
    }
  }

  const result = await env.DB.prepare(
    `UPDATE students SET photo_data_url = ?, updated_at = ? WHERE roll_no = ?`
  )
    .bind(dataUrl, new Date().toISOString(), rollNo)
    .run();

  if (!result.meta.changes) {
    throw httpError(404, 'STUDENT_NOT_FOUND', 'Student not found.');
  }

  return jsonResponse({ ok: true, photoDataUrl: dataUrl }, cors);
}
