import { pruneExpiredSessions } from './db';
import { handleAdminAuditLogs, handleAdminListStudents, handleAdminResetStudent } from './routes/admin';
import { handleLogin, handleLogout, handleMe, handleStudentLookup, handleStudentRegister } from './routes/auth';
import {
  handleBootstrap,
  handleCompare,
  handleStudentDetail,
  handleSyllabus,
  handleUpdatePhoto,
} from './routes/portal';
import { Env, HttpError, jsonResponse } from './types';

function resolveCorsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowList = (env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let allowed = false;
  if (origin) {
    if (allowList.includes(origin)) {
      allowed = true;
    } else if (env.ENVIRONMENT === 'development' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      allowed = true;
    }
  }

  if (!allowed) {
    return { Vary: 'Origin' };
  }

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const start = Date.now();
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const method = request.method.toUpperCase();
    const cors = resolveCorsHeaders(request, env);

    if (method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    // Periodically prune expired sessions in the background (best-effort)
    if (method === 'POST' && (path === '/api/auth/login' || path === '/api/auth/student-register')) {
      ctx.waitUntil(
        pruneExpiredSessions(env).catch((e) =>
          console.error(JSON.stringify({ message: 'session prune failed', error: String(e) }))
        )
      );
    }

    try {
      // Health check
      if (method === 'GET' && (path === '/' || path === '/api/health')) {
        return jsonResponse({ ok: true, service: 'cohort-api', timestamp: new Date().toISOString() }, cors);
      }

      // Auth routes
      if (method === 'GET' && path === '/api/auth/student-lookup') {
        return await handleStudentLookup(request, env, cors);
      }
      if (method === 'POST' && path === '/api/auth/student-register') {
        return await handleStudentRegister(request, env, cors);
      }
      if (method === 'POST' && path === '/api/auth/login') {
        return await handleLogin(request, env, cors);
      }
      if (method === 'GET' && path === '/api/auth/me') {
        return await handleMe(request, env, cors);
      }
      if (method === 'POST' && path === '/api/auth/logout') {
        return await handleLogout(request, env, cors);
      }

      // Portal data routes
      if (method === 'GET' && path === '/api/bootstrap') {
        return await handleBootstrap(request, env, cors);
      }
      if (method === 'GET' && path === '/api/compare') {
        return await handleCompare(request, env, cors);
      }
      if (method === 'PUT' && path === '/api/me/photo') {
        return await handleUpdatePhoto(request, env, cors);
      }
      if (method === 'DELETE' && path === '/api/me/photo') {
        return await handleUpdatePhoto(request, env, cors, undefined, true);
      }
      const adminPhotoMatch = path.match(/^\/api\/admin\/students\/([^/]+)\/photo$/);
      if (adminPhotoMatch && (method === 'PUT' || method === 'DELETE')) {
        return await handleUpdatePhoto(
          request,
          env,
          cors,
          decodeURIComponent(adminPhotoMatch[1]),
          method === 'DELETE'
        );
      }

      const studentMatch = path.match(/^\/api\/students\/([^/]+)$/);
      if (method === 'GET' && studentMatch) {
        return await handleStudentDetail(request, env, cors, decodeURIComponent(studentMatch[1]));
      }

      const syllabusMatch = path.match(/^\/api\/syllabus\/([^/]+)$/);
      if (method === 'GET' && syllabusMatch) {
        return await handleSyllabus(request, env, cors, syllabusMatch[1]);
      }

      // Admin routes
      if (method === 'GET' && path === '/api/admin/students') {
        return await handleAdminListStudents(request, env, cors);
      }
      if (method === 'GET' && path === '/api/admin/audit-logs') {
        return await handleAdminAuditLogs(request, env, cors);
      }
      const resetMatch = path.match(/^\/api\/admin\/students\/([^/]+)\/reset$/);
      if (method === 'POST' && resetMatch) {
        return await handleAdminResetStudent(request, env, cors, decodeURIComponent(resetMatch[1]));
      }

      return jsonResponse({ error: 'Endpoint not found.', code: 'NOT_FOUND' }, cors, { status: 404 });
    } catch (err) {
      const status = (err as HttpError)?.status;
      if (status && status >= 400 && status < 600) {
        const httpErr = err as HttpError;
        console.log(
          JSON.stringify({
            message: 'request error',
            method,
            path,
            status,
            code: httpErr.code,
            ms: Date.now() - start,
          })
        );
        return jsonResponse({ error: httpErr.message, code: httpErr.code }, cors, { status });
      }

      console.error(
        JSON.stringify({
          message: 'unhandled error',
          method,
          path,
          error: err instanceof Error ? err.message : String(err),
          ms: Date.now() - start,
        })
      );
      return jsonResponse({ error: 'An unexpected server error occurred.', code: 'INTERNAL_ERROR' }, cors, {
        status: 500,
      });
    }
  },
} satisfies ExportedHandler<Env>;
