import { CONFIG } from './config.js';

export class ApiError extends Error {
  constructor(message, status, code, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function getToken() {
  try {
    return localStorage.getItem(CONFIG.TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(CONFIG.TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(CONFIG.TOKEN_STORAGE_KEY);
  } catch {
    /* ignore storage quota/privacy mode errors */
  }
}

let onUnauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorizedHandler = fn;
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, auth = true, signal } = options;
  const headers = { Accept: 'application/json' };
  const token = auth ? getToken() : '';

  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  const timeoutCtrl = new AbortController();
  const timeoutId = setTimeout(() => timeoutCtrl.abort(), 15000);
  const fetchSignal = signal || timeoutCtrl.signal;
  try {
    response = await fetch(`${CONFIG.API_BASE_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: fetchSignal,
    });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new ApiError('The server took too long to respond. Please try again.', 0, 'TIMEOUT');
    }
    throw new ApiError(
      'Unable to reach the Cohort server. Please check your connection or API URL configuration.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    clearTimeout(timeoutId);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && auth && typeof onUnauthorizedHandler === 'function') {
      onUnauthorizedHandler();
    }
    throw new ApiError(
      (data && (data.error || data.message)) || `Request failed (${response.status})`,
      response.status,
      (data && (data.code || data.status)) || 'REQUEST_FAILED',
      data
    );
  }

  return data;
}

export const API = {
  studentLookup: (roll) =>
    apiRequest(`/api/auth/student-lookup?roll=${encodeURIComponent(roll)}`, { auth: false }),
  studentRegister: (payload) =>
    apiRequest('/api/auth/student-register', { method: 'POST', body: payload, auth: false }),
  login: (payload) =>
    apiRequest('/api/auth/login', { method: 'POST', body: payload, auth: false }),
  logout: () => apiRequest('/api/auth/logout', { method: 'POST' }),
  me: () => apiRequest('/api/auth/me'),

  bootstrap: () => apiRequest('/api/bootstrap'),
  studentDetail: (roll) => apiRequest(`/api/students/${encodeURIComponent(roll)}`),
  compare: (rolls) =>
    apiRequest(`/api/compare?rolls=${encodeURIComponent(rolls.join(','))}`),
  syllabus: (code) => apiRequest(`/api/syllabus/${encodeURIComponent(code)}`),

  updateMyPhoto: (dataUrl) =>
    apiRequest('/api/me/photo', { method: 'PUT', body: { dataUrl } }),
  deleteMyPhoto: () => apiRequest('/api/me/photo', { method: 'DELETE' }),
  updateStudentPhoto: (roll, dataUrl) =>
    apiRequest(`/api/admin/students/${encodeURIComponent(roll)}/photo`, {
      method: 'PUT',
      body: { dataUrl },
    }),

  adminStudents: (q = '', status = 'all') =>
    apiRequest(
      `/api/admin/students?q=${encodeURIComponent(q)}&status=${encodeURIComponent(status)}`
    ),
  adminResetStudent: (roll) =>
    apiRequest(`/api/admin/students/${encodeURIComponent(roll)}/reset`, { method: 'POST' }),
  adminAuditLogs: (limit = 40) => apiRequest(`/api/admin/audit-logs?limit=${limit}`),
};
