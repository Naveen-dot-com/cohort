/**
 * Centralized Cohort frontend configuration.
 * Update PRODUCTION_API_BASE_URL to your deployed Cloudflare Worker URL
 * before publishing the frontend to GitHub Pages.
 */
const isLocalHost =
  typeof location !== 'undefined' &&
  (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

const PRODUCTION_API_BASE_URL = 'https://cohort-api.n-k-dubey1997.workers.dev';
const LOCAL_API_BASE_URL = 'http://127.0.0.1:8787';

export const CONFIG = Object.freeze({
  APP_NAME: 'Cohort',
  API_BASE_URL:
    (typeof window !== 'undefined' && window.COHORT_API_BASE_URL) ||
    (isLocalHost ? LOCAL_API_BASE_URL : PRODUCTION_API_BASE_URL),
  TOKEN_STORAGE_KEY: 'cohort.session.token.v1',
  TARGET_CGPA_PREFIX: 'cohort.targetCgpa.',
  IS_LOCAL_DEV: isLocalHost,
});
