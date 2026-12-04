// Output formats. Commit messages, paths and code excerpts are untrusted: every format escapes them.

import { RULES, SEVERITY_ORDER } from './rules.js';

const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u{E0000}-\u{E007F}]|[\u{E0100}-\u{E01EF}]/gu;

/** Make untrusted text safe to print on one terminal line. */
export function safe(s) {
  return String(s ?? '')
    .replace(/\r\n|\r|\n/g, ' ')
    .replace(/\t/g, ' ')
    .replace(INVISIBLE, (ch) => `⟦U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟧`);
}

export function shortId(r) {
  if (r.id) return r.id.slice(0, 7);
  return r.label || 'change';
}

export function worstSeverity(findings) {
  let w = 0;
  for (const f of findings) w = Math.max(w, SEVERITY_ORDER[f.severity] || 0);
  return w;
}

export function countBySeverity(results) {
  const c = { high: 0, medium: 0, low: 0 };
  for (const r of results) for (const f of r.findings) c[f.severity]++;
  return c;
}

export function failed(results, failOn) {
  if (failOn === 'none') return false;
  const min = SEVERITY_ORDER[failOn];
  return results.some((r) => r.findings.some((f) => SEVERITY_ORDER[f.severity] >= min));
}

// ---------- text ----------

function painter(color) {
  const wrap = (open, close) => (s) => (color ? `\u001b[${open}m${s}\u001b[${close}m` : s);
  return {
    red: wrap(31, 39),
    green: wrap(32, 39),
    yellow: wrap(33, 39),
    cyan: wrap(36, 39),
    dim: wrap(2, 22),
    bold: wrap(1, 22)
  };
}

function location(f) {
  if (!f.file) return '';
  if (f.line) return `${safe(f.file)}:${f.line}`;
  if (f.oldLine) return `${safe(f.file)} (removed line ${f.oldLine})`;
  return safe(f.file);
}

function wrap(text, width, indent) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && cur.length + 1 + w.length > width) {
      lines.push(cur);
      cur = w;
    } else {
      cur = cur ? `${cur} ${w}` : w;
    }
  }
  if (cur) lines.push(cur);
  return lines.join(`\n${' '.repeat(indent)}`);
}

function clip(text, max) {
  return text.length > max ? `${text.slice(0, Math.max(0, max - 3))}...` : text;
}

export function formatText(results, { color = false, quiet = false, verbose = false, failOn = 'high', width = 100 } = {}) {
  const w = Math.max(60, Math.min(Number(width) || 100, 160));
  const p = painter(color);
  const sevLabel = { high: p.red('HIGH  '), medium: p.yellow('MEDIUM'), low: p.cyan('LOW   ') };
  const lines = [];
  for (const r of results) {
    const worst = worstSeverity(r.findings);
    if (quiet && r.findings.length === 0) continue;
    let mark;
    let tail = '';
    if (r.verdict === 'skipped') {
      mark = p.dim('-');
      tail = p.dim(`skipped: ${r.skipped}`);
    } else if (r.verdict === 'mismatch') {
      mark = p.red('✗');
    } else if (worst > 0) {
      mark = p.yellow('!');
      tail = r.verdict === 'verified' ? p.dim(`claim holds (${r.claims.map((c) => c.label).join(', ')}), but:`) : '';
    } else if (r.verdict === 'verified') {
      mark = p.green('✓');
      tail = p.dim(`checked: ${r.claims.map((c) => c.label).join(', ')}`);
    } else {
      mark = p.dim('·');
      tail = p.dim('no claim to check');
    }
    const subject = safe(r.subject || '(empty message)');
    const head = `${mark} ${p.bold(shortId(r))}  ${subject.length > 72 ? `${subject.slice(0, 69)}...` : subject}`;
    lines.push(tail ? `${head}  ${tail}` : head);
    if (r.verdict === 'mismatch' || (verbose && r.claims.length)) {
      if (r.claims.length) lines.push(p.dim(`    claims: ${r.claims.map((c) => `${c.label} (${safe(c.source)})`).join('; ')}`));
    }
    const sorted = r.findings.slice().sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity]);
    for (const f of sorted) {
      lines.push(`    ${sevLabel[f.severity]}  ${p.dim(f.rule)}  ${wrap(safe(f.message), w - 19, 19)}`);
      if (f.file && (f.line || f.oldLine || f.excerpt)) {
        const loc = location(f);
        const room = w - 19 - loc.length - 2;
        const ex = f.excerpt && room > 10 ? `  ${p.dim(clip(safe(f.excerpt), room))}` : '';
        lines.push(`${' '.repeat(19)}${loc}${ex}`);
      }
    }
    if (verbose && r.files && r.files.length) {
      for (const file of r.files) lines.push(p.dim(`      ${file.status} ${file.kind.padEnd(8)} ${safe(file.path)}${file.oldPath ? ` (from ${safe(file.oldPath)})` : ''}`));
    }
  }
  const checked = results.filter((r) => r.verdict !== 'skipped');
  const mism = checked.filter((r) => r.verdict === 'mismatch').length;
  const ver = checked.filter((r) => r.verdict === 'verified').length;
  const unc = checked.filter((r) => r.verdict === 'unchecked').length;
  const skipped = results.length - checked.length;
  const c = countBySeverity(results);
  if (lines.length) lines.push('');
  const what = checked.length === 1 && results.length === 1 ? '1 change checked' : `${checked.length} commit(s) checked`;
  lines.push(`${what}: ${mism} mismatch, ${ver} verified, ${unc} with no checkable claim${skipped ? `, ${skipped} merge(s) skipped` : ''}.`);
  lines.push(`Findings: ${c.high} high, ${c.medium} medium, ${c.low} low.${failOn !== 'none' && failed(results, failOn) ? ` Failing because of ${failOn} or worse (--fail-on ${failOn}).` : ''}`);
  return `${lines.join('\n')}\n`;
}

// ---------- json ----------

export function formatJson(results, { version, failOn }) {
  return `${JSON.stringify({
    tool: 'truecommit',
    version,
    failOn,
    failed: failed(results, failOn),
    summary: { ...countBySeverity(results), commits: results.length, mismatches: results.filter((r) => r.verdict === 'mismatch').length },
    results: results.map((r) => ({
      id: r.id,
      label: r.label,
      subject: r.subject,
      author: r.author,
      date: r.date,
      verdict: r.verdict,
      skipped: r.skipped,
      claims: r.claims.map(({ kind, explicit, source, label }) => ({ kind, explicit, source, label })),
      findings: r.findings,
      files: r.files
    }))
  }, null, 2)}\n`;
}

// ---------- markdown (GitHub step summary, PR comments) ----------

const MD_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '|': '&#124;', '`': '&#96;', '*': '&#42;', _: '&#95;', '[': '&#91;', ']': '&#93;', '\\': '&#92;', '~': '&#126;', '!': '&#33;', '@': '&#64;', '#': '&#35;', $: '&#36;', ':': '&#58;' };

export function mdEscape(s) {
  return safe(s).replace(/[&<>"|`*_[\]\\~!@#$:]/g, (ch) => MD_ESCAPE[ch]);
}

export function formatMarkdown(results, { failOn = 'high' } = {}) {
  const c = countBySeverity(results);
  const icon = { high: '\u{1F534} high', medium: '\u{1F7E0} medium', low: '\u{1F535} low' };
  const out = [];
  out.push('## truecommit');
  out.push('');
  const mism = results.filter((r) => r.verdict === 'mismatch').length;
  out.push(mism
    ? `**${mism} commit(s) do something different from what their message says.** Findings: ${c.high} high, ${c.medium} medium, ${c.low} low.`
    : `Every message matches its change. Findings: ${c.high} high, ${c.medium} medium, ${c.low} low.`);
  out.push('');
  out.push('| | Commit | Message | Result |');
  out.push('|---|---|---|---|');
  for (const r of results) {
    const worst = worstSeverity(r.findings);
    const mark = r.verdict === 'skipped' ? '➖' : r.verdict === 'mismatch' ? '❌' : worst ? '⚠\uFE0F' : r.verdict === 'verified' ? '✅' : '⬜';
    const result = r.verdict === 'skipped' ? `skipped (${r.skipped})` : r.verdict === 'mismatch' ? 'message does not match the change' : r.verdict === 'verified' ? `checked: ${r.claims.map((x) => x.label).join(', ')}` : 'no claim to check';
    out.push(`| ${mark} | <code>${mdEscape(shortId(r))}</code> | ${mdEscape(r.subject || '(empty)')} | ${mdEscape(result)} |`);
  }
  const withFindings = results.filter((r) => r.findings.length);
  if (withFindings.length) {
    out.push('');
    out.push('### Findings');
    out.push('');
    out.push('| Severity | Rule | Commit | Finding | Where |');
    out.push('|---|---|---|---|---|');
    for (const r of withFindings) {
      for (const f of r.findings.slice().sort((a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity])) {
        const where = f.file ? `<code>${mdEscape(f.file)}${f.line ? `&#58;${f.line}` : ''}</code>` : '';
        out.push(`| ${icon[f.severity]} | ${f.rule} | <code>${mdEscape(shortId(r))}</code> | ${mdEscape(f.message)} | ${where} |`);
      }
    }
  }
  out.push('');
  out.push(`<sub>Fails on ${mdEscape(failOn)} or worse. Rules: https&#58;//github.com/Sanchit-hub/truecommit/blob/main/docs/rules.md</sub>`);
  return `${out.join('\n')}\n`;
}

// ---------- GitHub Actions annotations ----------

function escData(s) {
  return String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

function escProp(s) {
  return escData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');
}

export function formatGithub(results) {
  const level = { high: 'error', medium: 'warning', low: 'notice' };
  const out = [];
  for (const r of results) {
    for (const f of r.findings) {
      const props = [];
      if (f.file) props.push(`file=${escProp(safe(f.file))}`);
      if (f.file && f.line) props.push(`line=${f.line}`);
      props.push(`title=${escProp(`truecommit ${f.rule} (${shortId(r)})`)}`);
      const msg = `${shortId(r)} "${safe(r.subject)}": ${safe(f.message)}${f.excerpt ? `\n${safe(f.excerpt)}` : ''}\n${RULES[f.rule].help}`;
      out.push(`::${level[f.severity]} ${props.join(',')}::${escData(msg)}`);
    }
  }
  return out.length ? `${out.join('\n')}\n` : '';
}
