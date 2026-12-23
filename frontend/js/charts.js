/**
 * Cohort Responsive SVG Charting Suite
 * Strictly tailored to Warm Linen (#F5F2EB), Muted Sage (#8FA392),
 * Warm Terracotta (#C28E76), Soft Charcoal (#2F3437), and Muted Sand (#C8AF82).
 */
import { esc, titleCase } from './ui.js';

function getTooltip() {
  return document.getElementById('chartTooltip');
}

function showTip(e, html) {
  const tip = getTooltip();
  if (!tip) return;
  tip.innerHTML = html;
  const rect = e.currentTarget.getBoundingClientRect();
  const x = Math.max(90, Math.min(window.innerWidth - 90, rect.left + rect.width / 2));
  const y = Math.max(64, rect.top);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
  tip.classList.add('show');
}

function hideTip() {
  getTooltip()?.classList.remove('show');
}

function bindTipTargets(container) {
  container.querySelectorAll('[data-tip]').forEach((el) => {
    const html = el.getAttribute('data-tip');
    el.addEventListener('pointerenter', (e) => showTip(e, html));
    el.addEventListener('pointerleave', hideTip);
    el.addEventListener('focus', (e) => showTip(e, html));
    el.addEventListener('blur', hideTip);
  });
}

function barColor(avg) {
  if (avg >= 70) return '#7E9782'; // Sage
  if (avg >= 60) return '#C8AF82'; // Warm Sand
  return '#C28E76';                // Warm Terracotta
}

/**
 * Rounded Vertical Bar Chart for Subject-wise Class Averages.
 */
export function renderSubjectBarChart(container, items) {
  if (!container) return;
  if (!items || !items.length) {
    container.innerHTML = `<div class="empty-state">No subject data available.</div>`;
    return;
  }

  const count = items.length;
  const padL = 36;
  const padR = 72; // Generous right gutter so the Mean pill never overlaps BMB252
  const padT = 24;
  const padB = 54;
  const step = count > 12 ? 46 : 64;
  const plotW = Math.max(600, count * step);
  const w = padL + plotW + padR;
  const h = 294;
  const plotH = h - padT - padB;
  const barW = Math.min(34, Math.max(20, step * 0.56));
  const mean = items.reduce((a, x) => a + x.average, 0) / count;
  const meanY = padT + plotH - (Math.min(100, mean) / 100) * plotH;

  const gridLines = [0, 25, 50, 75, 100]
    .map((val) => {
      const y = padT + plotH - (val / 100) * plotH;
      return `
        <line x1="${padL}" y1="${y}" x2="${padL + plotW}" y2="${y}" stroke="rgba(47,52,55,0.08)" stroke-dasharray="${val === 0 ? '' : '3 4'}"/>
        <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="#767C7F" font-weight="500">${val}</text>
      `;
    })
    .join('');

  const bars = items
    .map((item, i) => {
      const val = Math.max(0, Math.min(100, Number(item.average) || 0));
      const bh = (val / 100) * plotH;
      const cx = padL + (plotW / count) * (i + 0.5);
      const x = cx - barW / 2;
      const y = padT + plotH - bh;
      const color = item.type === 'Practical' ? '#5E7863' : barColor(val);
      const top1 = item.top3?.[0] ? `${esc(titleCase(item.top3[0].name))} (${item.top3[0].total})` : '—';
      const tip = `<strong>${esc(item.code)} · ${val.toFixed(1)}/100</strong>${esc(titleCase(item.name))}<br>Range ${item.min}–${item.max} · Top: ${top1}`;
      const labelShort = item.code.replace(/\s+/g, '');

      return `
        <g tabindex="0" role="img" aria-label="${esc(item.code)} ${esc(item.name)} average ${val.toFixed(1)}" data-tip="${esc(tip)}" style="cursor:pointer;outline:none">
          <rect x="${cx - step * 0.44}" y="${padT}" width="${step * 0.88}" height="${plotH}" rx="8" fill="transparent"/>
          <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="6" fill="${color}" fill-opacity="0.92"/>
          <text x="${cx}" y="${Math.max(12, y - 6)}" text-anchor="middle" font-size="9.5" font-weight="680" fill="#2F3437" style="paint-order:stroke;stroke:#FFFDF9;stroke-width:3px;stroke-linejoin:round">${val.toFixed(0)}</text>
          <text x="${cx}" y="${h - 32}" text-anchor="middle" font-size="9.2" font-weight="640" fill="#4F565A">${esc(labelShort)}</text>
          <text x="${cx}" y="${h - 18}" text-anchor="middle" font-size="8.5" fill="#767C7F">S${item.semester}</text>
        </g>
      `;
    })
    .join('');

  const meanPillX = padL + plotW + 6;

  container.innerHTML = `
    <div class="chart-scroll">
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Subject-wise class average bar chart">
        <title>Subject-wise class averages</title>
        ${gridLines}
        <line x1="${padL}" y1="${meanY}" x2="${padL + plotW + 5}" y2="${meanY}" stroke="#465E4A" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.8"/>
        <g>
          <rect x="${meanPillX}" y="${meanY - 10}" width="62" height="20" rx="10" fill="#465E4A"/>
          <text x="${meanPillX + 31}" y="${meanY + 3.5}" text-anchor="middle" font-size="9.2" font-weight="680" fill="#FFFDF9">Mean ${mean.toFixed(1)}</text>
        </g>
        ${bars}
      </svg>
    </div>
    <div class="chart-legend">
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#7E9782"></i>70+ avg</span>
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#5E7863"></i>Practical</span>
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#C8AF82"></i>60–69.9</span>
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#C28E76"></i>&lt;60 avg</span>
    </div>
  `;

  bindTipTargets(container);
}

/**
 * Result Distribution Donut Chart (PASS / PCP / PWG).
 */
export function renderResultDonutChart(container, counts) {
  if (!container) return;
  const pass = counts?.PASS || 0;
  const pcp = counts?.PCP || 0;
  const pwg = counts?.PWG || 0;
  const total = pass + pcp + pwg;
  const r = 64;
  const circ = 2 * Math.PI * r;

  const segments = [
    { label: 'PASS', value: pass, color: '#7E9782' },
    { label: 'PCP', value: pcp, color: '#C28E76' },
    { label: 'PWG', value: pwg, color: '#B46A6A' },
  ].filter((s) => s.value > 0);

  let offset = 0;
  const gap = segments.length > 1 ? 4 : 0;
  const arcs = segments
    .map((s) => {
      const len = total ? (s.value / total) * circ : 0;
      const drawLen = Math.max(0, len - gap);
      const pct = total ? ((s.value / total) * 100).toFixed(1) : '0.0';
      const tip = `<strong>${esc(s.label)} · ${s.value} student${s.value === 1 ? '' : 's'}</strong>${pct}% of active cohort`;
      const svg = `<circle cx="90" cy="90" r="${r}" fill="none" stroke="${s.color}" stroke-width="20" stroke-linecap="butt"
        stroke-dasharray="${drawLen} ${circ - drawLen}" stroke-dashoffset="${-offset}"
        transform="rotate(-90 90 90)" tabindex="0" role="img" aria-label="${esc(s.label)} ${s.value}"
        data-tip="${esc(tip)}" style="cursor:pointer;outline:none;transition:stroke-width 150ms ease"/>`;
      offset += len;
      return svg;
    })
    .join('');

  container.innerHTML = `
    <div style="display:grid;place-items:center;padding:0.25rem 0;">
      <svg viewBox="0 0 180 180" style="max-width:190px;width:100%;" role="img" aria-label="Result distribution donut chart">
        <title>Result distribution: ${pass} PASS, ${pcp} PCP, ${pwg} PWG</title>
        <circle cx="90" cy="90" r="${r}" fill="none" stroke="rgba(47,52,55,0.08)" stroke-width="20"/>
        ${arcs}
        <text x="90" y="88" text-anchor="middle" font-size="30" font-weight="720" fill="#2F3437" style="font-variant-numeric:tabular-nums">${total}</text>
        <text x="90" y="106" text-anchor="middle" font-size="10" font-weight="660" fill="#767C7F" letter-spacing="0.08em">STUDENTS</text>
      </svg>
    </div>
    <div class="chart-legend">
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#7E9782"></i>PASS <b>${pass}</b></span>
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#C28E76"></i>PCP <b>${pcp}</b></span>
      <span class="chart-legend-item"><i class="legend-swatch" style="background:#B46A6A"></i>PWG <b>${pwg}</b></span>
    </div>
  `;

  bindTipTargets(container);
}

/**
 * Score Distribution Histogram (cohort percentage bands).
 */
export function renderScoreHistogram(container, bands) {
  if (!container) return;
  if (!bands || !bands.length) {
    container.innerHTML = `<div class="empty-state">No distribution data.</div>`;
    return;
  }
  const maxVal = Math.max(1, ...bands.map((b) => b.count));
  const w = 420;
  const h = 175;
  const padL = 18;
  const padR = 18;
  const padT = 24;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const slot = plotW / bands.length;
  const bw = Math.min(42, slot * 0.62);

  const cols = bands
    .map((b, i) => {
      const cx = padL + slot * (i + 0.5);
      const bh = (b.count / maxVal) * plotH;
      const y = padT + plotH - bh;
      const fill = i <= 1 ? '#C28E76' : i <= 3 ? '#C8AF82' : '#7E9782';
      const tip = `<strong>${esc(b.label)}</strong>${b.count} student${b.count === 1 ? '' : 's'}`;
      return `
        <g tabindex="0" data-tip="${esc(tip)}" style="cursor:pointer;outline:none">
          <rect x="${cx - slot * 0.45}" y="${padT}" width="${slot * 0.9}" height="${plotH}" fill="transparent"/>
          <rect x="${cx - bw / 2}" y="${y}" width="${bw}" height="${Math.max(b.count ? 4 : 0, bh)}" rx="6" fill="${fill}" fill-opacity="0.9"/>
          <text x="${cx}" y="${Math.max(12, y - 6)}" text-anchor="middle" font-size="10.5" font-weight="680" fill="#2F3437">${b.count}</text>
          <text x="${cx}" y="${h - 12}" text-anchor="middle" font-size="9.5" font-weight="580" fill="#5F666A">${esc(b.label)}</text>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Overall score percentage distribution">
      <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="rgba(47,52,55,0.12)"/>
      ${cols}
    </svg>
  `;
  bindTipTargets(container);
}

/**
 * Grouped Comparison Bar Chart (2–4 students: Sem 1 %, Sem 2 %, Overall %).
 */
export function renderCompareGroupedChart(container, students) {
  if (!container || !students?.length) return;
  const palette = ['#465E4A', '#8FA392', '#C28E76', '#767C7F'];
  const groups = [
    { label: 'Semester 1', getter: (s) => s.s1Marks / 10 },
    { label: 'Semester 2', getter: (s) => s.s2Marks / 10 },
    { label: 'Overall', getter: (s) => s.totalMarks / 20 },
  ];

  const w = 640;
  const h = 230;
  const padL = 38;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const groupW = plotW / groups.length;
  const n = students.length;
  const bw = Math.min(28, (groupW * 0.68) / n);
  const gap = 5;

  const grid = [0, 25, 50, 75, 100]
    .map((v) => {
      const y = padT + plotH - (v / 100) * plotH;
      return `
        <line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(47,52,55,0.08)" stroke-dasharray="${v === 0 ? '' : '3 4'}"/>
        <text x="${padL - 8}" y="${y + 3.5}" text-anchor="end" font-size="10" fill="#767C7F">${v}%</text>
      `;
    })
    .join('');

  const bars = groups
    .map((g, gi) => {
      const gcx = padL + groupW * (gi + 0.5);
      const totalInnerW = n * bw + (n - 1) * gap;
      const startX = gcx - totalInnerW / 2;
      const subBars = students
        .map((st, si) => {
          const val = g.getter(st);
          const bh = (Math.max(0, Math.min(100, val)) / 100) * plotH;
          const x = startX + si * (bw + gap);
          const y = padT + plotH - bh;
          const tip = `<strong>${esc(titleCase(st.name))}</strong>${esc(g.label)}: ${val.toFixed(1)}%`;
          return `
            <g tabindex="0" data-tip="${esc(tip)}" style="cursor:pointer;outline:none">
              <rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="5" fill="${palette[si % palette.length]}"/>
              <text x="${x + bw / 2}" y="${Math.max(12, y - 4)}" text-anchor="middle" font-size="9" font-weight="660" fill="#2F3437">${val.toFixed(0)}</text>
            </g>
          `;
        })
        .join('');
      return `${subBars}<text x="${gcx}" y="${h - 12}" text-anchor="middle" font-size="11" font-weight="640" fill="#4F565A">${esc(g.label)}</text>`;
    })
    .join('');

  container.innerHTML = `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Student comparison grouped bar chart">
      ${grid}
      ${bars}
    </svg>
    <div class="chart-legend">
      ${students
        .map(
          (st, si) =>
            `<span class="chart-legend-item"><i class="legend-swatch" style="background:${palette[si % palette.length]}"></i>${esc(titleCase(st.name))}</span>`
        )
        .join('')}
    </div>
  `;
  bindTipTargets(container);
}
