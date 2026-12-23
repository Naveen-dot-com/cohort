# Cohort — MBA Academic Portal

Official institutional web portal for **MBA Students, Faculty, and Administrators**, designed with a **Warm Linen / Muted Sage / Soft Charcoal / Warm Terracotta** Apple Liquid Glass interface, deployed on **GitHub Pages** (static PWA frontend) + **Cloudflare Workers & Cloudflare D1** (backend API and relational database).

---

## Architecture Overview

```text
cohort/
├── .github/workflows/deploy-pages.yml   # GitHub Pages auto-deploy for /frontend
├── frontend/                            # Static PWA (zero build step)
│   ├── index.html                       # App shell & native <dialog> modals
│   ├── manifest.json & sw.js            # Full PWA + safe app-shell caching
│   ├── icons/                           # 192, 512, maskable, apple-touch, SVG icons
│   ├── css/                             # tokens, base, auth, dashboard, motion
│   └── js/                              # config, api, a11y, ui, charts, app & views/
├── worker/                              # Cloudflare Workers API + D1 Database
│   ├── wrangler.toml                    # Worker config, D1 binding, observability
│   ├── migrations/0001_initial_schema.sql
│   ├── seeds/0001_seed_html_only.sql    # Exclusively from MBA_Student_Portal_Login.html
│   └── src/                             # TypeScript API routes & Web Crypto auth
└── scripts/
    ├── generate-seed.mjs                # Reproducible HTML -> D1 seed generator
    └── generate-icons.py                # Zero-dependency PNG/SVG PWA icon generator
```

### Strict Data Provenance Policy
- **`worker/seeds/0001_seed_html_only.sql`** is generated **exclusively** from `MBA_Student_Portal_Login.html`:
  - `6` specializations & faculty experts
  - `54` subjects (`20` Sem 1/2 core, `4` Sem 3/4 compulsory, `30` specialization electives)
  - `241` syllabus units
  - `23` student rows (`22` active + `1` cancelled admission profile)
  - `44` student specialization assignments
  - `440` subject marks rows (preserving the HTML's `ANKIV_MARKS` override, `ANKIV KUMAR` `BMB101` grade `E`, and `ABS -> 25` total rule)
  - `35` carry-over paper (`COP`) rows
  - `0` registered student accounts (students self-register once by Roll Number)
- **Zero data from the reference PDFs is seeded.** Tables/columns mirroring the PDF layout (`institutes`, `courses`, `branches`, `student_moocs_certifications`, `schema_uploads`, `students.hindi_name`, `students.gender`, `student_semester_results.declared_on`, `student_marks.back_paper_marks`, `back_paper_code`, `is_grace_pass`) are created empty / `NULL` for future uploads.

---

## Authentication & RBAC

| Role | Flow | Security |
| --- | --- | --- |
| **Student** | First-Time Sign Up: Roll Number lookup auto-displays Name -> set Password twice. Subsequent logins use Roll Number + Password. Duplicate sign-ups blocked server-side (`409`). | PBKDF2-SHA256 (100,000 iterations, random 16-byte salt), `UNIQUE` DB constraint, SHA-256 hashed opaque bearer tokens in D1 `sessions`. |
| **Faculty** | Passcode sign-in, validated strictly via the Worker API. | Stored as a **Wrangler secret** (`FACULTY_PASSCODE`) and verified with fixed-length SHA-256 + `crypto.subtle.timingSafeEqual`. Never bundled in frontend code or committed to Git. |
| **Admin** | Passcode sign-in, validated strictly via the Worker API. | Stored as a **Wrangler secret** (`ADMIN_PASSCODE`). Dedicated **Accounts** tab searches students by Roll/Name and resets registered accounts (clears password + revokes active sessions + logs audit entry). |

---

## Local Development Setup

### 1. Cloudflare Worker & Local D1 Database
```bash
cd worker
npm install

# Copy local secrets template and set passcodes (gitignored)
cp .dev.vars.example .dev.vars
# Edit .dev.vars to set:
#   FACULTY_PASSCODE=<your_faculty_passcode>
#   ADMIN_PASSCODE=<your_admin_passcode>
#   ENVIRONMENT=development

# Apply schema migration & seed HTML-only dataset into local D1
npm run db:migrate:local
npm run db:seed:local

# Start local Worker API on http://127.0.0.1:8787
npm run dev
```

### 2. Frontend (Static PWA)
In a second terminal:
```bash
cd frontend
python3 -m http.server 8000
```
Open `http://localhost:8000`. `frontend/js/config.js` automatically targets `http://127.0.0.1:8787` when running on `localhost`/`127.0.0.1`.

---

## Production Deployment

### 1. Create & Configure Cloudflare D1
```bash
cd worker
npx wrangler login
npx wrangler d1 create cohort-db
```
Copy the returned `database_id` into `worker/wrangler.toml` replacing `REPLACE_WITH_YOUR_D1_DATABASE_ID`.

### 2. Update CORS Origin
In `worker/wrangler.toml`, replace `https://YOUR_GITHUB_USERNAME.github.io` in `ALLOWED_ORIGINS` with your exact GitHub Pages origin (scheme + host, **no trailing slash** or subpath — e.g. `https://nikhil.github.io`).

### 3. Apply Migrations, Seed Data & Set Secrets
```bash
npm run db:migrate:remote
npm run db:seed:remote

# Store passcodes securely as Worker secrets (never in code, README, or wrangler.toml)
npx wrangler secret put FACULTY_PASSCODE
npx wrangler secret put ADMIN_PASSCODE

# Generate binding types, typecheck & deploy
npm run types
npm run typecheck
npm run deploy
```

### 4. Publish Frontend to GitHub Pages
1. Copy the deployed Worker URL (e.g. `https://cohort-api.your-subdomain.workers.dev`).
2. Update `PRODUCTION_API_BASE_URL` in `frontend/js/config.js`.
3. Push to `main` on GitHub and enable **Settings → Pages → Source: GitHub Actions**. The workflow in `.github/workflows/deploy-pages.yml` automatically deploys `./frontend`.

---

## API Endpoints

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Worker health check |
| `GET` | `/api/auth/student-lookup?roll=` | Public (rate-limited) | Verify roll exists & unregistered; returns Name for confirmation |
| `POST` | `/api/auth/student-register` | Public (rate-limited) | One-time password creation & session issuance (`409` if duplicate) |
| `POST` | `/api/auth/login` | Public (rate-limited) | Authenticate `student`, `faculty`, or `admin` |
| `GET` | `/api/auth/me` | Authenticated | Validate active bearer session |
| `POST` | `/api/auth/logout` | Authenticated | Revoke current session token |
| `GET` | `/api/bootstrap` | Authenticated | Role-tailored cohort, analytics, subjects, specs & own profile |
| `GET` | `/api/students/:roll` | Student (self) / Admin | Full Sem 1 & 2 marks, COPs, MOOCs, specs & focus/strength insights |
| `GET` | `/api/compare?rolls=a,b` | Authenticated | Compare 2–4 students across Sem 1 & 2 theory subjects |
| `GET` | `/api/syllabus/:code` | Authenticated | Subject metadata & unit-wise syllabus |
| `PUT/DELETE` | `/api/me/photo` | Student / Admin | Update or clear own compressed avatar photo |
| `PUT/DELETE` | `/api/admin/students/:roll/photo` | Admin | Update or clear a student's avatar photo |
| `GET` | `/api/admin/students?q=&status=` | Admin | Search & filter student registration states |
| `POST` | `/api/admin/students/:roll/reset` | Admin | Delete student credentials & revoke active sessions |
| `GET` | `/api/admin/audit-logs` | Admin | View recent authentication & account reset events |

---

## Re-generating Seed Data or Icons
```bash
# Re-generate D1 seed from the source HTML
node scripts/generate-seed.mjs /Users/naveen/Downloads/MBA_Student_Portal_Login.html

# Re-generate PNG/SVG PWA icons
python3 scripts/generate-icons.py
```
