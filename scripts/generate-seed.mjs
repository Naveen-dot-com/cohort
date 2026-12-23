#!/usr/bin/env node
/**
 * Generates worker/seeds/0001_seed_html_only.sql exclusively from
 * /Users/naveen/Downloads/MBA_Student_Portal_Login.html.
 *
 * STRICT POLICY: Zero data is extracted or seeded from any PDF file.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE_HTML = process.argv[2] || '/Users/naveen/Downloads/MBA_Student_Portal_Login.html';
const OUT_SQL = path.resolve(__dirname, '../worker/seeds/0001_seed_html_only.sql');

const html = fs.readFileSync(SOURCE_HTML, 'utf8');

function extractConst(name) {
  const regex = new RegExp(`const\\s+${name}\\s*=\\s*(\\{[\\s\\S]*?\\n\\});`);
  const match = html.match(regex);
  if (!match) {
    throw new Error(`Could not locate const ${name} in ${SOURCE_HTML}`);
  }
  return vm.runInNewContext(`(${match[1]})`, Object.create(null), { timeout: 1000 });
}

const DATA = extractConst('DATA');
const STUDENT_SPECS = extractConst('STUDENT_SPECS');
const ANKIV_MARKS = extractConst('ANKIV_MARKS');
const SUBJECT_MARKS = extractConst('SUBJECT_MARKS');
const SYLLABUS = extractConst('SYLLABUS');

function normCode(code) {
  return String(code || '').replace(/\s+/g, '').toUpperCase();
}

function sqlVal(v) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return 'NULL';
    return String(v);
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

function gradeFor(total, isSports, isCopFailed, studentName, codeNorm) {
  if (isSports) return '--';
  // Preserve exact override from MBA_Student_Portal_Login.html (gradeForWithAnkivOverride)
  if (studentName === 'ANKIV KUMAR' && codeNorm === 'BMB101') return 'E';
  if (isCopFailed) return 'F';
  if (total >= 90) return 'A+';
  if (total >= 80) return 'A';
  if (total >= 70) return 'B+';
  if (total >= 60) return 'B';
  if (total >= 50) return 'C';
  if (total >= 45) return 'D';
  if (total >= 40) return 'E';
  return 'F';
}

// Replicate exact roll-number sorting performed in init() of the HTML file
const origStudents = DATA.students.slice();
const origMarks = { ...SUBJECT_MARKS };
const order = origStudents
  .map((s, i) => ({ s, i }))
  .sort((a, b) => String(a.s.roll).localeCompare(String(b.s.roll), undefined, { numeric: true }));

const sortedStudents = order.map((x) => x.s);
const mappedMarks = {};
order.forEach((x, newIdx) => {
  mappedMarks[String(newIdx + 1)] = origMarks[String(x.i + 1)];
});

const lines = [];
lines.push('-- Cohort — Cloudflare D1 Seed Script (HTML Source Only)');
lines.push('-- Generated programmatically by scripts/generate-seed.mjs');
lines.push('-- Source: MBA_Student_Portal_Login.html');
lines.push('--');
lines.push('-- STRICT POLICY: Contains ZERO data from any reference PDF.');
lines.push('--   - institutes, courses, branches: 0 rows');
lines.push('--   - student_moocs_certifications: 0 rows');
lines.push('--   - schema_uploads: 0 rows');
lines.push('--   - student_accounts: 0 rows (self-registered by students at runtime)');
lines.push('--   - PDF-only columns (hindi_name, gender, declared_on, back_paper_*,');
lines.push('--     is_grace_pass): all NULL / 0');
lines.push('');

// 1. Neutral synthetic session anchor (no PDF session label or exam type used)
lines.push('-- 1. Neutral initial dataset session anchor');
lines.push(
  `INSERT OR IGNORE INTO academic_sessions (id, label, exam_type, semesters_covered, is_active) VALUES (1, 'COHORT-INITIAL-IMPORT', 'INITIAL', '1,2', 1);`
);
lines.push('');

// 2. Specializations
lines.push('-- 2. Specializations & Faculty Experts (from DATA.specs)');
const specIdByCode = new Map();
DATA.specs.forEach((sp, idx) => {
  const id = idx + 1;
  specIdByCode.set(sp.code, id);
  lines.push(
    `INSERT OR IGNORE INTO specializations (id, code, name, faculty_name, display_order) VALUES (${id}, ${sqlVal(sp.code)}, ${sqlVal(sp.name)}, ${sqlVal(sp.teacher)}, ${id});`
  );
});
lines.push('');

// 3. Subjects (Core 1, Core 2, Compulsory Sem 3 & 4, Specialization Electives Sem 3 & 4)
lines.push('-- 3. Subjects (54 total: Sem 1 core, Sem 2 core, Sem 3/4 compulsory & electives)');
const subjectIdByNorm = new Map();
const subjectMetaByNorm = new Map();
let nextSubjId = 1;

function addSubject({ code, name, type, semester, credits, isCompulsory, isQualifying, specId, displayOrder }) {
  const norm = normCode(code);
  const id = nextSubjId++;
  const syllabusTitle = SYLLABUS.names[norm] || SYLLABUS.names[code] || name;
  const maxInternal = isQualifying ? 100 : type === 'Practical' ? 30 : type === 'Project' ? 0 : 30;
  const maxExternal = isQualifying ? 0 : type === 'Practical' ? 70 : type === 'Project' ? 100 : 70;
  const maxTotal = 100;
  subjectIdByNorm.set(norm, id);
  subjectMetaByNorm.set(norm, { id, code, norm, type, semester, isQualifying });
  lines.push(
    `INSERT OR IGNORE INTO subjects (id, code, normalized_code, name, syllabus_title, subject_type, semester_number, credits, max_internal, max_external, max_total, is_compulsory, is_qualifying, specialization_id, display_order) VALUES (${id}, ${sqlVal(code)}, ${sqlVal(norm)}, ${sqlVal(name)}, ${sqlVal(syllabusTitle)}, ${sqlVal(type)}, ${semester}, ${credits}, ${maxInternal}, ${maxExternal}, ${maxTotal}, ${isCompulsory ? 1 : 0}, ${isQualifying ? 1 : 0}, ${sqlVal(specId)}, ${displayOrder});`
  );
}

DATA.core1.forEach((row, i) => {
  const [code, name, type, credits] = row;
  addSubject({
    code,
    name,
    type,
    semester: 1,
    credits,
    isCompulsory: true,
    isQualifying: normCode(code) === 'BVC151',
    specId: null,
    displayOrder: i + 1,
  });
});

DATA.core2.forEach((row, i) => {
  const [code, name, type, credits] = row;
  addSubject({
    code,
    name,
    type,
    semester: 2,
    credits,
    isCompulsory: true,
    isQualifying: false,
    specId: null,
    displayOrder: i + 1,
  });
});

// Compulsory Sem 3 & Sem 4 subjects defined in renderSpecial() of the HTML file
addSubject({
  code: 'BMB301',
  name: 'STRATEGIC MANAGEMENT',
  type: 'Theory',
  semester: 3,
  credits: 3,
  isCompulsory: true,
  isQualifying: false,
  specId: null,
  displayOrder: 1,
});
addSubject({
  code: 'BMB308',
  name: 'SUMMER TRAINING PROJECT REPORT & VIVA VOCE',
  type: 'Project',
  semester: 3,
  credits: 4,
  isCompulsory: true,
  isQualifying: false,
  specId: null,
  displayOrder: 2,
});
addSubject({
  code: 'BVE401',
  name: 'UNIVERSAL HUMAN VALUES AND PROFESSIONAL ETHICS',
  type: 'Theory',
  semester: 4,
  credits: 3,
  isCompulsory: true,
  isQualifying: false,
  specId: null,
  displayOrder: 1,
});
addSubject({
  code: 'BMB406',
  name: 'RESEARCH PROJECT REPORT & VIVA VOCE',
  type: 'Project',
  semester: 4,
  credits: 10,
  isCompulsory: true,
  isQualifying: false,
  specId: null,
  displayOrder: 2,
});

// Specialization electives (Sem 3 & Sem 4)
DATA.specs.forEach((sp) => {
  const specId = specIdByCode.get(sp.code);
  sp.sem3.forEach(([code, rawName], i) => {
    const cleanName = SYLLABUS.names[normCode(code)] || rawName;
    addSubject({
      code,
      name: cleanName,
      type: 'Theory',
      semester: 3,
      credits: 3,
      isCompulsory: false,
      isQualifying: false,
      specId,
      displayOrder: 10 + i,
    });
  });
  sp.sem4.forEach(([code, rawName], i) => {
    const cleanName = SYLLABUS.names[normCode(code)] || rawName;
    addSubject({
      code,
      name: cleanName,
      type: 'Theory',
      semester: 4,
      credits: 3,
      isCompulsory: false,
      isQualifying: false,
      specId,
      displayOrder: 10 + i,
    });
  });
});
lines.push('');

// 4. Syllabus units
lines.push('-- 4. Syllabus Units (from SYLLABUS.units)');
const preferredOrder = ['I', 'II', 'III', 'IV', 'V', '1', '2', '3', '4', '5', 'COURSE'];
let unitCount = 0;
Object.entries(SYLLABUS.units).forEach(([code, unitsObj]) => {
  const subjectId = subjectIdByNorm.get(normCode(code));
  if (!subjectId) {
    throw new Error(`Syllabus subject not found in subjects map: ${code}`);
  }
  const keys = [
    ...new Set([
      ...preferredOrder.filter((k) => unitsObj[k]),
      ...Object.keys(unitsObj),
    ]),
  ];
  keys.forEach((uk, idx) => {
    const u = unitsObj[uk];
    if (!u || !u.text) return;
    unitCount++;
    lines.push(
      `INSERT OR IGNORE INTO syllabus_units (subject_id, unit_key, heading, content, sort_order) VALUES (${subjectId}, ${sqlVal(uk)}, ${sqlVal(u.heading || `UNIT ${uk}`)}, ${sqlVal(u.text)}, ${idx + 1});`
    );
  });
});
lines.push('');

// 5. Students (22 active + 1 cancelled overview profile, sorted by roll number)
lines.push('-- 5. Students (22 active + 1 cancelled profile from DATA.students & DATA.overviewProfiles)');
const allStudents = [
  ...sortedStudents.map((s, activeIdx) => ({ kind: 'active', s, activeIdx })),
  ...(DATA.overviewProfiles || []).map((s) => ({ kind: 'overview', s, activeIdx: null })),
].sort((a, b) => String(a.s.roll).localeCompare(String(b.s.roll), undefined, { numeric: true }));

const studentIdByRoll = new Map();
let nextSemResId = 1;
let nextMarkCount = 0;
let copCount = 0;

allStudents.forEach((entry, idx) => {
  const studentId = idx + 1;
  const s = entry.s;
  studentIdByRoll.set(s.roll, studentId);

  if (entry.kind === 'active') {
    const cgpa = Number(((s.sgpa1 + s.sgpa2) / 2).toFixed(4));
    lines.push(
      `INSERT OR IGNORE INTO students (id, roll_no, enrollment_no, name, hindi_name, father_name, gender, institute_id, course_id, branch_id, admission_status, status_note, source_page, result_status, total_marks, max_marks, overall_cgpa) VALUES (${studentId}, ${sqlVal(s.roll)}, ${sqlVal(s.enroll)}, ${sqlVal(s.name)}, NULL, ${sqlVal(s.father)}, NULL, NULL, NULL, NULL, 'ACTIVE', NULL, ${sqlVal(s.page)}, ${sqlVal(s.result)}, ${s.total}, 2000, ${cgpa});`
    );
  } else {
    const status = s.cancelled ? 'CANCELLED' : 'ACTIVE';
    lines.push(
      `INSERT OR IGNORE INTO students (id, roll_no, enrollment_no, name, hindi_name, father_name, gender, institute_id, course_id, branch_id, admission_status, status_note, source_page, result_status, total_marks, max_marks, overall_cgpa) VALUES (${studentId}, ${sqlVal(s.roll)}, NULL, ${sqlVal(s.name)}, NULL, NULL, NULL, NULL, NULL, NULL, ${sqlVal(status)}, ${sqlVal(s.status || null)}, NULL, ${sqlVal(s.cancelled ? 'CANCELLED' : 'PENDING')}, NULL, 2000, NULL);`
    );
  }
});
lines.push('');

// 6. Student Specializations
lines.push('-- 6. Student Specialization Assignments (from STUDENT_SPECS)');
let specAssignCount = 0;
allStudents.forEach((entry) => {
  if (entry.kind !== 'active') return;
  const studentId = studentIdByRoll.get(entry.s.roll);
  const codes = STUDENT_SPECS[entry.s.roll] || [];
  codes.forEach((code, slotIdx) => {
    const specId = specIdByCode.get(code);
    if (!specId) throw new Error(`Unknown spec code ${code} for ${entry.s.roll}`);
    specAssignCount++;
    lines.push(
      `INSERT OR IGNORE INTO student_specializations (student_id, specialization_id, slot_order) VALUES (${studentId}, ${specId}, ${slotIdx + 1});`
    );
  });
});
lines.push('');

// 7. Session results, Semester results, Marks, and COPs
lines.push('-- 7. Session Results, Semester Results, Subject Marks & Carry Over Papers');
allStudents.forEach((entry) => {
  if (entry.kind !== 'active') return;
  const s = entry.s;
  const studentId = studentIdByRoll.get(s.roll);
  const copNormList =
    s.result === 'PCP' && s.cop
      ? String(s.cop)
          .split(',')
          .map(normCode)
          .filter(Boolean)
      : [];
  const copSet = new Set(copNormList);

  lines.push(
    `INSERT OR IGNORE INTO student_session_results (student_id, session_id, semesters_label, result_status, marks_obtained, max_marks, cop_codes, is_latest) VALUES (${studentId}, 1, '1,2', ${sqlVal(s.result)}, ${s.total}, 2000, ${sqlVal(s.cop || null)}, 1);`
  );

  // Use ANKIV_MARKS override for roll 2501540700003 exactly as the HTML does
  const studentMarksObj = s.roll === '2501540700003' ? ANKIV_MARKS : mappedMarks[String(entry.activeIdx + 1)];
  if (!studentMarksObj) {
    throw new Error(`Missing marks for student ${s.roll} (${s.name})`);
  }

  [1, 2].forEach((sem) => {
    const core = sem === 1 ? DATA.core1 : DATA.core2;
    const key = sem === 1 ? 's1' : 's2';
    const parity = sem === 1 ? 'Odd' : 'Even';
    const theoryCount = core.filter((x) => x[2] === 'Theory').length;
    const practicalCount = core.filter((x) => x[2] === 'Practical').length;
    const marksArr = studentMarksObj[key] || [];
    const expectedSum = sem === 1 ? s.s1 : s.s2;
    const sgpa = sem === 1 ? s.sgpa1 : s.sgpa2;
    const semResId = nextSemResId++;

    lines.push(
      `INSERT OR IGNORE INTO student_semester_results (id, student_id, session_id, semester_number, parity, total_subjects, theory_subjects, practical_subjects, marks_obtained, max_marks, result_status, sgpa, declared_on) VALUES (${semResId}, ${studentId}, 1, ${sem}, ${sqlVal(parity)}, ${core.length}, ${theoryCount}, ${practicalCount}, ${expectedSum}, 1000, ${sqlVal(s.result)}, ${sgpa}, NULL);`
    );

    let actualSum = 0;
    core.forEach((subjRow, i) => {
      const [code, , type] = subjRow;
      const norm = normCode(code);
      const subjectId = subjectIdByNorm.get(norm);
      const pair = marksArr[i] || [null, null];
      const intAbs = pair[0] === 'ABS' ? 1 : 0;
      const extAbs = pair[1] === 'ABS' ? 1 : 0;
      const intVal = typeof pair[0] === 'number' ? pair[0] : null;
      const extVal = typeof pair[1] === 'number' ? pair[1] : null;
      const absent = intAbs || extAbs;
      // Preserve exact HTML formula: ABS yields total = 25 (e.g. SONI KUMARI BMB103/BMB104)
      const total = absent ? 25 : intVal !== null ? intVal + (extVal || 0) : null;
      actualSum += total || 0;

      const isSports = norm === 'BVC151';
      const isCopFailed = copSet.has(norm);
      const grade = gradeFor(total || 0, isSports, isCopFailed, s.name, norm);

      nextMarkCount++;
      lines.push(
        `INSERT OR IGNORE INTO student_marks (student_id, semester_result_id, subject_id, subject_type, internal_marks, external_marks, total_marks, is_internal_absent, is_external_absent, back_paper_marks, back_paper_code, is_grace_pass, grade, is_cop_failed, attempt_number) VALUES (${studentId}, ${semResId}, ${subjectId}, ${sqlVal(type)}, ${sqlVal(intVal)}, ${sqlVal(extVal)}, ${sqlVal(total)}, ${intAbs}, ${extAbs}, NULL, NULL, 0, ${sqlVal(grade)}, ${isCopFailed ? 1 : 0}, 1);`
      );
    });

    if (actualSum !== expectedSum) {
      throw new Error(`Mark sum mismatch for ${s.roll} sem ${sem}: actual=${actualSum}, expected=${expectedSum}`);
    }
  });

  copNormList.forEach((norm) => {
    const meta = subjectMetaByNorm.get(norm);
    if (!meta) throw new Error(`Unknown COP subject ${norm} for ${s.roll}`);
    copCount++;
    lines.push(
      `INSERT OR IGNORE INTO student_carry_over_papers (student_id, subject_id, origin_semester, status) VALUES (${studentId}, ${meta.id}, ${meta.semester}, 'OPEN');`
    );
  });
});

lines.push('');
lines.push(
  `-- Verification totals: ${DATA.specs.length} specializations, ${nextSubjId - 1} subjects, ${unitCount} syllabus units, ${allStudents.length} students (${sortedStudents.length} active + ${(DATA.overviewProfiles || []).length} cancelled), ${specAssignCount} spec assignments, ${nextMarkCount} marks rows, ${copCount} COP rows.`
);
lines.push('');

fs.mkdirSync(path.dirname(OUT_SQL), { recursive: true });
fs.writeFileSync(OUT_SQL, lines.join('\n'), 'utf8');
console.log(
  `Wrote ${OUT_SQL}\n` +
    `  Specializations: ${DATA.specs.length}\n` +
    `  Subjects: ${nextSubjId - 1}\n` +
    `  Syllabus units: ${unitCount}\n` +
    `  Students: ${allStudents.length} (${sortedStudents.length} active, ${(DATA.overviewProfiles || []).length} cancelled)\n` +
    `  Spec assignments: ${specAssignCount}\n` +
    `  Marks rows: ${nextMarkCount}\n` +
    `  COP rows: ${copCount}\n` +
    `  PDF-only rows seeded: 0`
);
