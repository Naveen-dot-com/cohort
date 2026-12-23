/**
 * Cohort — Zero-Dependency Vector A4 PDF Export Engine (PDF 1.4)
 *
 * Why a native PDF writer instead of window.print()?
 *   - Guarantees identical fixed A4 layout (595.28 x 841.89 pt) on iPhone, Android,
 *     tablet, and desktop — zero viewport reflow or mobile stacked cards.
 *   - Bakes exact Cohort palette colors (Warm Linen #F5F2EB, Paper #FFFDF9,
 *     Sage #8FA392 / #465E4A, Terracotta #C28E76, Charcoal #2F3437) directly into
 *     vector drawing commands — never stripped by browser print defaults.
 *   - Instant offline-capable .pdf download with crisp vector text & charts.
 */
import { titleCase } from './ui.js';

const A4_W = 595.28;
const A4_H = 841.89;
const M = 32; // Page margin (pt)
const CW = A4_W - M * 2;

const C = {
  linen:      [0.961, 0.949, 0.922], // #F5F2EB
  linenDeep:  [0.918, 0.898, 0.855], // #EAE5DA
  paper:      [1.000, 0.992, 0.976], // #FFFDF9
  paperSoft:  [0.980, 0.969, 0.945], // #FAF7F1
  sageHero:   [0.239, 0.322, 0.259], // #3D5242
  sageHero2:  [0.322, 0.420, 0.341], // #526B57
  sage:       [0.561, 0.639, 0.573], // #8FA392
  sageMid:    [0.494, 0.592, 0.510], // #7E9782
  sageDark:   [0.275, 0.369, 0.290], // #465E4A
  sageSoft:   [0.902, 0.925, 0.902], // soft sage fill
  charcoal:   [0.184, 0.204, 0.216], // #2F3437
  muted:      [0.373, 0.400, 0.416], // #5F666A
  subtle:     [0.463, 0.486, 0.498], // #767C7F
  line:       [0.855, 0.843, 0.816], // hairline
  terra:      [0.761, 0.557, 0.463], // #C28E76
  terraDark:  [0.549, 0.310, 0.208], // #8C4F35
  terraSoft:  [0.961, 0.918, 0.894], // soft terracotta fill
  sand:       [0.784, 0.686, 0.510], // #C8AF82
  sandSoft:   [0.957, 0.933, 0.882],
  rose:       [0.706, 0.416, 0.416], // #B46A6A
  roseDark:   [0.498, 0.208, 0.208], // #7F3535
  roseSoft:   [0.980, 0.937, 0.933], // #FAF0EE
  white:      [1.000, 1.000, 1.000],
};

function sanitize(raw) {
  return String(raw ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2014/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\u00B7/g, '|')
    .replace(/\u2192/g, '->')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function pdfEsc(str) {
  return sanitize(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function n(v) {
  return Number(v).toFixed(2);
}

// Conservative Helvetica character width estimator (pt per 1pt font size)
function estWidth(str, size, bold = false) {
  const s = sanitize(str);
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if ('ilI.,:;|! '.includes(ch)) w += 0.28;
    else if ('mwMW'.includes(ch)) w += 0.82;
    else if (ch >= 'A' && ch <= 'Z') w += 0.66;
    else if (ch >= '0' && ch <= '9') w += 0.56;
    else w += 0.52;
  }
  return w * size * (bold ? 1.05 : 1.0);
}

function fitText(str, maxW, size, bold = false) {
  const s = sanitize(str);
  if (estWidth(s, size, bold) <= maxW) return s;
  let cut = s.length;
  while (cut > 1 && estWidth(`${s.slice(0, cut)}...`, size, bold) > maxW) cut--;
  return `${s.slice(0, cut).trim()}...`;
}

function rgbFill(c) {
  return `${n(c[0])} ${n(c[1])} ${n(c[2])} rg`;
}
function rgbStroke(c) {
  return `${n(c[0])} ${n(c[1])} ${n(c[2])} RG`;
}

// Convert top-down y to PDF bottom-up y
function py(topY) {
  return A4_H - topY;
}

class CohortPdf {
  constructor(title) {
    this.title = title;
    this.pages = [];
    this.cur = [];
    this.y = M;
    this.newPage();
  }

  newPage() {
    if (this.cur.length) this.pages.push(this.cur);
    this.cur = [];
    // Warm Linen full-bleed background
    this.rect(0, 0, A4_W, A4_H, C.linen);
    this.y = M;
  }

  ensureSpace(heightNeeded, onBreak) {
    if (this.y + heightNeeded > A4_H - 42) {
      this.newPage();
      if (typeof onBreak === 'function') onBreak();
    }
  }

  rect(x, y, w, h, fill, stroke = null, strokeW = 0.6) {
    const ops = [];
    if (fill) ops.push(rgbFill(fill));
    if (stroke) ops.push(`${rgbStroke(stroke)} ${n(strokeW)} w`);
    ops.push(`${n(x)} ${n(py(y + h))} ${n(w)} ${n(h)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
    this.cur.push(ops.join(' '));
  }

  roundRect(x, y, w, h, r, fill, stroke = null, strokeW = 0.6) {
    const rr = Math.min(r, w / 2, h / 2);
    const k = 0.55228475 * rr;
    const x0 = x;
    const x1 = x + w;
    const y0 = py(y + h); // bottom
    const y1 = py(y);     // top
    const ops = [];
    if (fill) ops.push(rgbFill(fill));
    if (stroke) ops.push(`${rgbStroke(stroke)} ${n(strokeW)} w`);
    ops.push(
      `${n(x0 + rr)} ${n(y0)} m`,
      `${n(x1 - rr)} ${n(y0)} l`,
      `${n(x1 - rr + k)} ${n(y0)} ${n(x1)} ${n(y0 + rr - k)} ${n(x1)} ${n(y0 + rr)} c`,
      `${n(x1)} ${n(y1 - rr)} l`,
      `${n(x1)} ${n(y1 - rr + k)} ${n(x1 - rr + k)} ${n(y1)} ${n(x1 - rr)} ${n(y1)} c`,
      `${n(x0 + rr)} ${n(y1)} l`,
      `${n(x0 + rr - k)} ${n(y1)} ${n(x0)} ${n(y1 - rr + k)} ${n(x0)} ${n(y1 - rr)} c`,
      `${n(x0)} ${n(y0 + rr)} l`,
      `${n(x0)} ${n(y0 + rr - k)} ${n(x0 + rr - k)} ${n(y0)} ${n(x0 + rr)} ${n(y0)} c`,
      fill && stroke ? 'B' : fill ? 'f' : 'S'
    );
    this.cur.push(ops.join(' '));
  }

  line(x1, y1, x2, y2, stroke = C.line, w = 0.6, dashed = false) {
    const dash = dashed ? '[3 3] 0 d' : '[] 0 d';
    this.cur.push(`${rgbStroke(stroke)} ${n(w)} w ${dash} ${n(x1)} ${n(py(y1))} m ${n(x2)} ${n(py(y2))} l S [] 0 d`);
  }

  circle(cx, cy, r, fill) {
    const k = 0.55228475 * r;
    const y = py(cy);
    this.cur.push(
      `${rgbFill(fill)} ` +
        `${n(cx + r)} ${n(y)} m ` +
        `${n(cx + r)} ${n(y + k)} ${n(cx + k)} ${n(y + r)} ${n(cx)} ${n(y + r)} c ` +
        `${n(cx - k)} ${n(y + r)} ${n(cx - r)} ${n(y + k)} ${n(cx - r)} ${n(y)} c ` +
        `${n(cx - r)} ${n(y - k)} ${n(cx - k)} ${n(y - r)} ${n(cx)} ${n(y - r)} c ` +
        `${n(cx + k)} ${n(y - r)} ${n(cx + r)} ${n(y - k)} ${n(cx + r)} ${n(y)} c f`
    );
  }

  text(str, x, y, size = 10, color = C.charcoal, bold = false, align = 'left') {
    const safe = pdfEsc(str);
    const fontKey = bold ? '/F2' : '/F1';
    let tx = x;
    if (align === 'right') tx = x - estWidth(str, size, bold);
    else if (align === 'center') tx = x - estWidth(str, size, bold) / 2;
    this.cur.push(`BT ${fontKey} ${n(size)} Tf ${rgbFill(color)} 1 0 0 1 ${n(tx)} ${n(py(y))} Tm (${safe}) Tj ET`);
  }

  pill(label, x, y, bg, fg, padX = 7, h = 14, size = 7.2) {
    const w = estWidth(label, size, true) + padX * 2;
    this.roundRect(x, y, w, h, h / 2, bg);
    this.text(label, x + w / 2, y + h / 2 + size * 0.34, size, fg, true, 'center');
    return w;
  }

  headerBanner(title, subtitle, rightBadge = '') {
    const h = 68;
    this.roundRect(M, this.y, CW, h, 14, C.sageHero);
    // Subtle lighter accent band right corner
    this.roundRect(M + CW - 140, this.y, 140, h, 14, C.sageHero2);
    // Brand mark: white C ring + terracotta dot
    const mx = M + 26;
    const my = this.y + h / 2;
    this.roundRect(M + 14, this.y + 18, 32, 32, 9, C.sageHero2, C.white, 0.45);
    this.circle(mx + 4, my, 9.5, C.linen);
    this.circle(mx + 4, my, 5.2, C.sageHero2);
    this.rect(mx + 6.5, my - 4.2, 9, 8.4, C.sageHero2);
    this.circle(mx + 12.2, my, 2.7, C.terra);

    this.text('COHORT  |  MBA ACADEMIC PORTAL', M + 56, this.y + 22, 6.8, C.linenDeep, true);
    this.text(fitText(title, CW - 190, 16, true), M + 56, this.y + 40, 16, C.white, true);
    this.text(fitText(subtitle, CW - 190, 8.5, false), M + 56, this.y + 54, 8.5, C.linenDeep, false);

    if (rightBadge) {
      const bw = Math.max(66, estWidth(rightBadge, 8, true) + 20);
      this.roundRect(M + CW - bw - 14, this.y + 23, bw, 22, 11, C.paper);
      this.text(rightBadge, M + CW - bw / 2 - 14, this.y + 37, 8, C.sageDark, true, 'center');
    }
    this.y += h + 14;
  }

  kpiStrip(items) {
    const gap = 8;
    const count = items.length;
    const cw = (CW - gap * (count - 1)) / count;
    const ch = 56;
    this.ensureSpace(ch + 12);
    items.forEach((item, i) => {
      const x = M + i * (cw + gap);
      this.roundRect(x, this.y, cw, ch, 10, C.paper, C.line, 0.6);
      if (item.accent) {
        this.roundRect(x + 12, this.y, cw - 24, 2.5, 1.2, item.accent);
      }
      this.text(item.label.toUpperCase(), x + 11, this.y + 16, 6.2, C.subtle, true);
      this.text(fitText(item.value, cw - 20, 16.5, true), x + 11, this.y + 36, 16.5, item.color || C.charcoal, true);
      this.text(fitText(item.sub || '', cw - 20, 7, false), x + 11, this.y + 48, 7, C.muted, false);
    });
    this.y += ch + 14;
  }

  sectionLabel(eyebrow, title) {
    this.ensureSpace(34);
    if (eyebrow) {
      this.text(eyebrow.toUpperCase(), M, this.y + 8, 6.5, C.subtle, true);
      this.text(title, M, this.y + 21, 11.5, C.charcoal, true);
      this.y += 28;
    } else {
      this.text(title, M, this.y + 12, 11.5, C.charcoal, true);
      this.y += 20;
    }
  }

  table(columns, rows, opts = {}) {
    const headerH = 22;
    const rowH = opts.rowH || 19;
    const padX = 7;

    const drawHeader = () => {
      this.roundRect(M, this.y, CW, headerH, 6, C.linenDeep);
      let cx = M;
      columns.forEach((col) => {
        const tx = col.align === 'right' ? cx + col.w - padX : col.align === 'center' ? cx + col.w / 2 : cx + padX;
        this.text(col.label.toUpperCase(), tx, this.y + 13.5, 6.4, C.muted, true, col.align || 'left');
        cx += col.w;
      });
      this.y += headerH;
    };

    this.ensureSpace(headerH + rowH * 2);
    drawHeader();

    rows.forEach((r, idx) => {
      const cells = Array.isArray(r) ? r : r.cells;
      const meta = Array.isArray(r) ? {} : r;
      this.ensureSpace(rowH + 6, () => drawHeader());
      const bg = meta.bg || (idx % 2 === 1 ? C.paperSoft : C.paper);
      this.rect(M, this.y, CW, rowH, bg, C.line, 0.35);
      let cx = M;
      columns.forEach((col, ci) => {
        const val = cells[ci];
        const txt = typeof val === 'object' ? val.text : String(val ?? '-');
        const colColor = (typeof val === 'object' && val.color) || meta.color || C.charcoal;
        const isBold = Boolean((typeof val === 'object' && val.bold) || meta.bold);
        const fsize = (typeof val === 'object' && val.size) || 7.6;
        const tx = col.align === 'right' ? cx + col.w - padX : col.align === 'center' ? cx + col.w / 2 : cx + padX;
        this.text(fitText(txt, col.w - padX * 1.8, fsize, isBold), tx, this.y + rowH / 2 + 2.6, fsize, colColor, isBold, col.align || 'left');
        cx += col.w;
      });
      this.y += rowH;
    });
    this.y += 12;
  }

  buildBytes() {
    if (this.cur.length) {
      this.pages.push(this.cur);
      this.cur = [];
    }

    const total = this.pages.length;
    const stamp = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
    // Stamp consistent footer onto every page
    this.pages.forEach((ops, idx) => {
      this.cur = ops;
      this.line(M, A4_H - 28, A4_W - M, A4_H - 28, C.line, 0.5);
      this.text(`Cohort  |  Generated ${stamp}`, M, A4_H - 16, 6.8, C.subtle, false);
      this.text(`Page ${idx + 1} of ${total}`, A4_W - M, A4_H - 16, 6.8, C.subtle, true, 'right');
    });

    const objects = [];
    const addObj = (body) => {
      objects.push(body);
      return objects.length;
    };

    const catalogId = addObj('');
    const pagesId = addObj('');
    const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');

    const pageIds = [];
    for (const ops of this.pages) {
      const stream = ops.join('\n');
      const contentId = addObj(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const pid = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${n(A4_W)} ${n(A4_H)}] ` +
          `/Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R >> >> /Contents ${contentId} 0 R >>`
      );
      pageIds.push(pid);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    const chunks = ['%PDF-1.4\n'];
    const offsets = [0];
    let pos = chunks[0].length;
    objects.forEach((body, idx) => {
      offsets.push(pos);
      const entry = `${idx + 1} 0 obj\n${body}\nendobj\n`;
      chunks.push(entry);
      pos += entry.length;
    });

    const xrefPos = pos;
    chunks.push(`xref\n0 ${objects.length + 1}\n`);
    chunks.push('0000000000 65535 f \n');
    for (let i = 1; i <= objects.length; i++) {
      chunks.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    chunks.push(
      `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
    );

    return new Blob([chunks.join('')], { type: 'application/pdf' });
  }

  download(filename) {
    const blob = this.buildBytes();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 800);
  }
}

function statusColors(status) {
  const s = String(status || '').toUpperCase();
  if (s === 'PASS') return { bg: C.sageSoft, fg: C.sageDark };
  if (s === 'PCP') return { bg: C.terraSoft, fg: C.terraDark };
  return { bg: C.roseSoft, fg: C.roseDark };
}

/* ------------------------------------------------------------------------- */
/* 1. Student Academic Report PDF (Student & Admin)                          */
/* ------------------------------------------------------------------------- */
export function exportStudentReportPdf(detail, cohortRow, classSize) {
  const pdf = new CohortPdf(`${detail.name} Academic Report`);
  const sem1 = detail.semesters.find((s) => s.semesterNumber === 1) || { marksObtained: 0, sgpa: 0, subjects: [] };
  const sem2 = detail.semesters.find((s) => s.semesterNumber === 2) || { marksObtained: 0, sgpa: 0, subjects: [] };
  const cgpa = ((Number(sem1.sgpa || 0) + Number(sem2.sgpa || 0)) / 2).toFixed(2);
  const specs = (detail.specializations || []).map((sp) => `${titleCase(sp.name)} (${sp.code})`).join(' | ');
  const pct = detail.percentage ?? (detail.totalMarks ? detail.totalMarks / 20 : 0);
  const risk = detail.risk || cohortRow?.risk || 'Low';

  pdf.headerBanner(
    titleCase(detail.name),
    `Roll ${detail.rollNo}${detail.enrollmentNo ? `  |  Enr. ${detail.enrollmentNo}` : ''}${specs ? `  |  ${specs}` : ''}`,
    detail.resultStatus
  );

  pdf.kpiStrip([
    { label: 'CGPA', value: cgpa, sub: 'After 2 semesters', accent: C.sage, color: C.sageDark },
    { label: 'Overall Score', value: `${pct.toFixed(1)}%`, sub: `${detail.totalMarks ?? 0} / ${detail.maxMarks} marks` },
    { label: 'Class Rank', value: `#${cohortRow?.rank ?? '-'}`, sub: `of ${classSize} active students` },
    {
      label: 'Academic Risk',
      value: risk,
      sub: `Result: ${detail.resultStatus}`,
      accent: risk === 'High' ? C.rose : risk === 'Medium' ? C.terra : C.sage,
      color: risk === 'High' ? C.roseDark : risk === 'Medium' ? C.terraDark : C.sageDark,
    },
  ]);

  // Semester progress bars card
  pdf.roundRect(M, pdf.y, CW, 56, 10, C.paper, C.line, 0.6);
  const halfW = (CW - 36) / 2;
  [
    { sem: 'SEMESTER 1', marks: sem1.marksObtained || 0, sgpa: Number(sem1.sgpa || 0), rank: cohortRow?.rankS1, bar: C.sageMid, x: M + 12 },
    { sem: 'SEMESTER 2', marks: sem2.marksObtained || 0, sgpa: Number(sem2.sgpa || 0), rank: cohortRow?.rankS2, bar: C.terra, x: M + 24 + halfW },
  ].forEach((b) => {
    pdf.text(b.sem, b.x, pdf.y + 15, 6.5, C.subtle, true);
    pdf.text(`${(b.marks / 10).toFixed(1)}%`, b.x + halfW, pdf.y + 16, 11, C.charcoal, true, 'right');
    pdf.roundRect(b.x, pdf.y + 23, halfW, 7, 3.5, C.linenDeep);
    pdf.roundRect(b.x, pdf.y + 23, Math.max(6, (b.marks / 1000) * halfW), 7, 3.5, b.bar);
    pdf.text(`${b.marks} / 1000 marks`, b.x, pdf.y + 42, 7.2, C.muted);
    pdf.text(`SGPA ${b.sgpa.toFixed(2)}  |  Rank #${b.rank ?? '-'}`, b.x + halfW, pdf.y + 42, 7.2, C.charcoal, true, 'right');
  });
  pdf.y += 68;

  if (detail.cop) {
    pdf.roundRect(M, pdf.y, CW, 24, 8, C.terraSoft, C.terra, 0.6);
    pdf.text(`Carry Over Papers (COP): ${detail.cop}`, M + 12, pdf.y + 14.5, 8, C.terraDark, true);
    pdf.y += 34;
  }

  // Sem 1 & Sem 2 Marks tables
  [sem1, sem2].forEach((sem) => {
    if (!sem?.subjects?.length) return;
    pdf.sectionLabel(`Semester ${sem.semesterNumber} (${sem.parity})`, `Subject-wise Marks — SGPA ${Number(sem.sgpa || 0).toFixed(2)}`);
    const cols = [
      { label: 'Code', w: 58 },
      { label: 'Subject', w: 235 },
      { label: 'Type', w: 54 },
      { label: 'Int', w: 42, align: 'right' },
      { label: 'Ext', w: 42, align: 'right' },
      { label: 'Total', w: 52, align: 'right' },
      { label: 'Grade', w: CW - 483, align: 'center' },
    ];
    const rows = sem.subjects.map((sub) => {
      const isAbs = sub.isInternalAbsent || sub.isExternalAbsent;
      return {
        bg: sub.isCopFailed ? C.roseSoft : null,
        color: sub.isCopFailed ? C.roseDark : C.charcoal,
        cells: [
          { text: sub.code, bold: true },
          titleCase(sub.name),
          sub.type,
          sub.isInternalAbsent ? 'ABS' : sub.internal ?? '-',
          sub.isExternalAbsent ? 'ABS' : sub.external ?? '-',
          { text: isAbs ? 'ABSENT' : String(sub.total ?? '-'), bold: true },
          { text: sub.isQualifying ? '-' : sub.grade || '-', bold: true },
        ],
      };
    });
    pdf.table(cols, rows, { rowH: 18 });
  });

  // Focus & Strong Summary Box
  pdf.ensureSpace(78);
  const fw = (CW - 12) / 2;
  const focus = (detail.focusAreas || []).slice(0, 3);
  const strong = (detail.strongAreas || []).slice(0, 3);
  [
    { title: 'Priority Focus Areas', list: focus, color: C.terraDark, x: M },
    { title: 'Top Theory Strengths', list: strong, color: C.sageDark, x: M + fw + 12 },
  ].forEach((box) => {
    pdf.roundRect(box.x, pdf.y, fw, 66, 10, C.paper, C.line, 0.6);
    pdf.text(box.title.toUpperCase(), box.x + 12, pdf.y + 16, 6.8, box.color, true);
    if (!box.list.length) {
      pdf.text('None in this category.', box.x + 12, pdf.y + 34, 7.8, C.muted);
    } else {
      box.list.forEach((item, idx) => {
        const ly = pdf.y + 31 + idx * 14;
        pdf.text(fitText(titleCase(item.name), fw - 66, 7.6, false), box.x + 12, ly, 7.6, C.charcoal);
        pdf.text(`${item.total}/100`, box.x + fw - 12, ly, 7.8, box.color, true, 'right');
      });
    }
  });
  pdf.y += 76;

  pdf.download(`Cohort_${detail.rollNo}_Report.pdf`);
}

/* ------------------------------------------------------------------------- */
/* 2. Class Leaderboard PDF (All 3 Roles)                                    */
/* ------------------------------------------------------------------------- */
export function exportLeaderboardPdf(list, analytics, filterNote = 'All active students') {
  const pdf = new CohortPdf('Cohort Class Leaderboard');
  pdf.headerBanner('Class Leaderboard', `${filterNote}  |  ${list.length} student(s) shown`, `${analytics.classSize} Active`);

  pdf.kpiStrip([
    { label: 'Class Strength', value: String(analytics.classSize), sub: 'Active records', accent: C.sage, color: C.sageDark },
    { label: 'Class Average', value: `${analytics.avgOverallPct.toFixed(1)}%`, sub: `${Math.round(analytics.avgOverallMarks)} / 2000 marks` },
    { label: 'Highest Score', value: String(analytics.topScore?.totalMarks ?? 0), sub: titleCase(analytics.topScore?.name || '-') },
    { label: 'Pass Rate', value: `${analytics.passRate.toFixed(1)}%`, sub: `${analytics.resultCounts.PASS} PASS | ${analytics.resultCounts.PCP} PCP | ${analytics.resultCounts.PWG} PWG`, accent: C.terra },
  ]);

  const cols = [
    { label: 'Rank', w: 38, align: 'center' },
    { label: 'Student', w: 158 },
    { label: 'Roll No', w: 80 },
    { label: 'S1', w: 38, align: 'right' },
    { label: 'S2', w: 38, align: 'right' },
    { label: 'Total', w: 46, align: 'right' },
    { label: '%', w: 40, align: 'right' },
    { label: 'CGPA', w: 38, align: 'right' },
    { label: 'Status', w: 42, align: 'center' },
    { label: 'Risk', w: CW - 518, align: 'center' },
  ];

  const rows = list.map((s) => {
    const sc = statusColors(s.resultStatus);
    const rCol = s.risk === 'High' ? C.roseDark : s.risk === 'Medium' ? C.terraDark : C.sageDark;
    return {
      cells: [
        { text: `#${s.rank}`, bold: true },
        { text: titleCase(s.name), bold: true },
        { text: s.rollNo, color: C.muted, size: 7.0 },
        String(s.s1Marks),
        String(s.s2Marks),
        { text: String(s.totalMarks), bold: true },
        `${s.percentage.toFixed(1)}%`,
        s.cgpa.toFixed(2),
        { text: s.resultStatus, color: sc.fg, bold: true },
        { text: s.risk, color: rCol, bold: true },
      ],
    };
  });

  pdf.table(cols, rows, { rowH: 18 });
  pdf.download('Cohort_Class_Leaderboard.pdf');
}

/* ------------------------------------------------------------------------- */
/* 3. Class Analytics PDF (Faculty & Admin — Vector Charts!)                 */
/* ------------------------------------------------------------------------- */
export function exportAnalyticsPdf(analytics) {
  const pdf = new CohortPdf('Cohort Class Analytics');
  pdf.headerBanner('Class Analytics', 'Cohort performance, subject averages & standing distribution', `${analytics.classSize} Students`);

  pdf.kpiStrip([
    { label: 'Class Strength', value: String(analytics.classSize), sub: 'Active records', accent: C.sage, color: C.sageDark },
    { label: 'Cohort Average', value: `${analytics.avgOverallPct.toFixed(1)}%`, sub: `${analytics.avgCgpa.toFixed(2)} CGPA` },
    { label: 'Pass Rate', value: `${analytics.passRate.toFixed(1)}%`, sub: `${analytics.resultCounts.PASS} of ${analytics.classSize} PASS`, color: C.sageDark },
    { label: 'Needs Attention', value: String(analytics.attentionCount), sub: `${analytics.resultCounts.PCP} PCP | ${analytics.resultCounts.PWG} PWG`, accent: C.terra, color: C.terraDark },
  ]);

  // Vector Subject-wise Bar Chart Card
  const subjectsAll = [...analytics.sem1Subjects, ...analytics.sem2Subjects];
  const chartH = 152;
  pdf.roundRect(M, pdf.y, CW, chartH, 10, C.paper, C.line, 0.6);
  pdf.text('SUBJECT-WISE CLASS AVERAGE (OUT OF 100)', M + 12, pdf.y + 15, 6.8, C.subtle, true);

  const px0 = M + 28;
  const py0 = pdf.y + 28;
  const pw = CW - 84;
  const ph = 92;
  [0, 50, 100].forEach((v) => {
    const gy = py0 + ph - (v / 100) * ph;
    pdf.line(px0, gy, px0 + pw, gy, C.line, 0.4, v > 0);
    pdf.text(String(v), px0 - 5, gy + 2.5, 6, C.subtle, false, 'right');
  });

  const slot = pw / Math.max(1, subjectsAll.length);
  const bw = Math.min(16, slot * 0.64);
  const mean = subjectsAll.length ? subjectsAll.reduce((a, x) => a + x.average, 0) / subjectsAll.length : 0;
  const my = py0 + ph - (mean / 100) * ph;

  subjectsAll.forEach((item, i) => {
    const bh = (Math.max(0, Math.min(100, item.average)) / 100) * ph;
    const cx = px0 + slot * (i + 0.5);
    const col = item.type === 'Practical' ? C.sageDark : item.average >= 70 ? C.sageMid : item.average >= 60 ? C.sand : C.terra;
    pdf.roundRect(cx - bw / 2, py0 + ph - bh, bw, Math.max(2, bh), 2.5, col);
    pdf.text(String(Math.round(item.average)), cx, py0 + ph - bh - 3, 5.2, C.charcoal, true, 'center');
    pdf.text(item.code.replace('BMB', '').replace('BVC', 'V'), cx, py0 + ph + 9, 5.1, C.muted, false, 'center');
    pdf.text(`S${item.semester}`, cx, py0 + ph + 16, 4.6, C.subtle, false, 'center');
  });

  pdf.line(px0, my, px0 + pw + 4, my, C.sageDark, 0.85, true);
  pdf.roundRect(px0 + pw + 6, my - 7, 42, 14, 7, C.sageDark);
  pdf.text(`Mean ${mean.toFixed(1)}`, px0 + pw + 27, my + 2.4, 5.5, C.white, true, 'center');
  pdf.y += chartH + 12;

  // Standing stacked bar
  const tot = Math.max(1, (analytics.resultCounts.PASS || 0) + (analytics.resultCounts.PCP || 0) + (analytics.resultCounts.PWG || 0));
  pdf.roundRect(M, pdf.y, CW, 42, 10, C.paper, C.line, 0.6);
  pdf.text('RESULT DISTRIBUTION', M + 12, pdf.y + 14, 6.8, C.subtle, true);
  const bx = M + 12;
  const bbw = CW - 24;
  const pw1 = ((analytics.resultCounts.PASS || 0) / tot) * bbw;
  const pw2 = ((analytics.resultCounts.PCP || 0) / tot) * bbw;
  const pw3 = Math.max(0, bbw - pw1 - pw2);
  if (pw1 > 0) pdf.rect(bx, pdf.y + 20, pw1, 10, C.sageMid);
  if (pw2 > 0) pdf.rect(bx + pw1, pdf.y + 20, pw2, 10, C.terra);
  if (pw3 > 0) pdf.rect(bx + pw1 + pw2, pdf.y + 20, pw3, 10, C.rose);
  pdf.text(
    `PASS: ${analytics.resultCounts.PASS}   |   PCP: ${analytics.resultCounts.PCP}   |   PWG: ${analytics.resultCounts.PWG}`,
    M + CW - 12,
    pdf.y + 14,
    7.2,
    C.charcoal,
    true,
    'right'
  );
  pdf.y += 54;

  // Top 3 Cards (Overall, Sem 1, Sem 2)
  const topOverall = analytics.topOverall || [];
  const gap = 10;
  const tw = (CW - gap * 2) / 3;
  pdf.ensureSpace(78);
  [
    { title: 'Top 3 Overall', list: topOverall, fmt: (x) => `${x.marks} (${Number(x.cgpa || 0).toFixed(2)})` },
    { title: 'Top 3 Semester 1', list: analytics.topS1 || [], fmt: (x) => `${x.marks} (${Number(x.sgpa || 0).toFixed(2)})` },
    { title: 'Top 3 Semester 2', list: analytics.topS2 || [], fmt: (x) => `${x.marks} (${Number(x.sgpa || 0).toFixed(2)})` },
  ].forEach((card, ci) => {
    const cx = M + ci * (tw + gap);
    pdf.roundRect(cx, pdf.y, tw, 72, 10, C.paper, C.line, 0.6);
    pdf.text(card.title.toUpperCase(), cx + 10, pdf.y + 15, 6.6, C.sageDark, true);
    card.list.slice(0, 3).forEach((s, ri) => {
      const ry = pdf.y + 30 + ri * 15;
      pdf.text(`#${ri + 1}`, cx + 10, ry, 7, C.subtle, true);
      pdf.text(fitText(titleCase(s.name), tw - 76, 7.2, false), cx + 25, ry, 7.2, C.charcoal);
      pdf.text(card.fmt(s), cx + tw - 10, ry, 6.8, C.sageDark, true, 'right');
    });
  });
  pdf.y += 84;

  // Subject Breakdown Tables
  [
    { label: `Semester 1 Breakdown (Avg ${analytics.avgS1Marks.toFixed(1)}/1000)`, rows: analytics.sem1Subjects },
    { label: `Semester 2 Breakdown (Avg ${analytics.avgS2Marks.toFixed(1)}/1000)`, rows: analytics.sem2Subjects },
  ].forEach((sec) => {
    pdf.sectionLabel('Subject Analytics', sec.label);
    const cols = [
      { label: 'Code', w: 54 },
      { label: 'Subject', w: 196 },
      { label: 'Type', w: 52 },
      { label: 'Avg', w: 38, align: 'right' },
      { label: 'Range', w: 46, align: 'center' },
      { label: 'Top Scorer', w: CW - 386 },
    ];
    pdf.table(
      cols,
      sec.rows.map((s) => {
        const top = s.top3?.[0];
        return [
          { text: s.code, bold: true },
          titleCase(s.name),
          s.type,
          { text: s.average.toFixed(1), bold: true },
          `${s.min}-${s.max}`,
          top ? `${titleCase(top.name)} (${top.total})` : '-',
        ];
      }),
      { rowH: 18 }
    );
  });

  pdf.download('Cohort_Class_Analytics.pdf');
}

/* ------------------------------------------------------------------------- */
/* 4. Student Comparison PDF (All 3 Roles)                                   */
/* ------------------------------------------------------------------------- */
export function exportComparePdf(data) {
  const pdf = new CohortPdf('Cohort Student Comparison');
  const names = data.students.map((s) => titleCase(s.name)).join('  vs  ');
  pdf.headerBanner('Student Comparison', names, `${data.students.length} Students`);

  // Grouped comparison chart
  const chartH = 140;
  pdf.roundRect(M, pdf.y, CW, chartH, 10, C.paper, C.line, 0.6);
  pdf.text('PERCENTAGE COMPARISON (%)', M + 12, pdf.y + 15, 6.8, C.subtle, true);
  const palette = [C.sageDark, C.sage, C.terra, C.subtle];
  const groups = [
    { label: 'Semester 1', fn: (s) => s.s1Marks / 10 },
    { label: 'Semester 2', fn: (s) => s.s2Marks / 10 },
    { label: 'Overall', fn: (s) => s.totalMarks / 20 },
  ];
  const gx0 = M + 36;
  const gy0 = pdf.y + 28;
  const gw = CW - 56;
  const gh = 78;
  [0, 50, 100].forEach((v) => {
    const gy = gy0 + gh - (v / 100) * gh;
    pdf.line(gx0, gy, gx0 + gw, gy, C.line, 0.4, v > 0);
    pdf.text(`${v}%`, gx0 - 6, gy + 2.5, 6, C.subtle, false, 'right');
  });
  const gslot = gw / groups.length;
  const sCount = data.students.length;
  const bw = Math.min(22, (gslot * 0.65) / sCount);
  groups.forEach((g, gi) => {
    const gcx = gx0 + gslot * (gi + 0.5);
    const totalW = sCount * bw + (sCount - 1) * 4;
    const startX = gcx - totalW / 2;
    data.students.forEach((st, si) => {
      const val = Math.max(0, Math.min(100, g.fn(st)));
      const bh = (val / 100) * gh;
      const x = startX + si * (bw + 4);
      pdf.roundRect(x, gy0 + gh - bh, bw, Math.max(2, bh), 2.5, palette[si % palette.length]);
      pdf.text(`${val.toFixed(0)}%`, x + bw / 2, gy0 + gh - bh - 3, 5.5, C.charcoal, true, 'center');
    });
    pdf.text(g.label, gcx, gy0 + gh + 11, 7.5, C.muted, true, 'center');
  });
  // Legend
  let lx = M + 12;
  data.students.forEach((st, si) => {
    pdf.circle(lx + 4, pdf.y + chartH - 12, 3.2, palette[si % palette.length]);
    const label = fitText(titleCase(st.name), 115, 7, false);
    pdf.text(label, lx + 11, pdf.y + chartH - 9.5, 7, C.charcoal, false);
    lx += Math.min(130, estWidth(label, 7) + 24);
  });
  pdf.y += chartH + 14;

  [
    { sem: 1, key: 's1Marks', rows: data.sem1Subjects },
    { sem: 2, key: 's2Marks', rows: data.sem2Subjects },
  ].forEach((sec) => {
    pdf.sectionLabel('Theory Subject Matrix', `Semester ${sec.sem}`);
    const subjW = 220;
    const bestW = 76;
    const colW = (CW - subjW - bestW) / sCount;
    const cols = [
      { label: 'Subject', w: subjW },
      ...data.students.map((st) => ({
        label: titleCase(st.name.split(' ')[0]),
        w: colW,
        align: 'right',
      })),
      { label: 'Best', w: bestW, align: 'right' },
    ];
    const rows = sec.rows.map((r) => ({
      cells: [
        `${r.code} - ${titleCase(r.name)}`,
        ...r.scores.map((v) => {
          const best = v !== null && r.bestScore !== null && v === r.bestScore;
          return { text: v ?? '-', bold: best, color: best ? C.sageDark : C.charcoal };
        }),
        { text: r.bestScore ?? '-', bold: true, color: C.sageDark },
      ],
    }));
    rows.push({
      bg: C.linenDeep,
      bold: true,
      cells: [
        `Semester ${sec.sem} Total (/1000)`,
        ...data.students.map((st) => String(st[sec.key])),
        '-',
      ],
    });
    pdf.table(cols, rows, { rowH: 18 });
  });

  pdf.download('Cohort_Student_Comparison.pdf');
}
