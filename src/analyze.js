// Compare what a commit message claims with what the diff actually does.

import { classifyPath, isCodeLike, baseName, CHANGELOG_RE, isAgentInstructions } from './paths.js';
import { tokenizeFile, tokenize, lexInfo } from './lexer.js';
import { RULES, lowerSeverity, raiseSeverity } from './rules.js';
import { claimLabel } from './message.js';
import { diffLines, levenshtein, wordsOf, lcsOps } from './textdiff.js';

const NARROW = new Set(['docs', 'style', 'typo', 'nocode']);
const CLAIM_RULES = new Set(['TC001', 'TC002', 'TC003', 'TC004', 'TC005', 'TC006', 'TC007', 'TC008', 'TC009', 'TC018']);
const MAX_FILES_PER_RULE = 5;

const KEYWORDS = new Set(('if else elif for while do return function def class const let var true false null nil none undefined ' +
  'and or not in is new delete this self import from export default async await yield try catch finally throw throws raise with as ' +
  'pass break continue switch case public private protected static void int float double bool boolean string char struct enum ' +
  'interface fn mut pub use mod impl trait match loop where type typeof instanceof extends implements super package go defer chan ' +
  'select func range map lambda except global nonlocal unless until begin end then fi done esac local readonly declare eval exec ' +
  'require include goto unsafe extern sizeof volatile register signed unsigned long short final abstract override virtual ' +
  'when val object companion data sealed inline operator suspend internal open lateinit by get set').split(/\s+/));

const INSTALL_HOOKS = ['preinstall', 'install', 'postinstall', 'prepare', 'preprepare', 'postprepare', 'prepublish'];
const KNOWN_REGISTRIES = new Set([
  'registry.npmjs.org', 'registry.yarnpkg.com', 'files.pythonhosted.org', 'pypi.org', 'pypi.python.org', 'static.crates.io',
  'crates.io', 'index.crates.io', 'rubygems.org', 'proxy.golang.org', 'sum.golang.org', 'repo.packagist.org', 'repo.maven.apache.org',
  'repo1.maven.org', 'plugins.gradle.org', 'pub.dev', 'cdn.cocoapods.org', 'repo.hex.pm', 'hex.pm', 'registry.bun.sh', 'jsr.io',
  'npm.jsr.io', 'deno.land'
]);
const BORING_HOSTS = /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|(.+\.)?example\.(com|org|net)|.+\.example|.+\.test|.+\.localhost|.+\.invalid|www\.w3\.org|w3\.org|json-schema\.org|schemas\.\S+|xmlns\.\S+|purl\.org|ns\.adobe\.com|schemas\.microsoft\.com|schemas\.android\.com|www\.apache\.org|opensource\.org|spdx\.org|creativecommons\.org)$/i;
const URL_HOST_RE = /\b(?:https?|wss?|ftp|git\+https|git\+ssh|git|ssh):\/\/(?:[^@\/\s"'`<>]+@)?(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9.-]+)/g;
const ASSERT_LINE_RE = /\b(expect|assert\w*|should|toBe\w*|toEqual|toStrictEqual|toMatch\w*|toHave\w*|assertEquals|assertThat|assert_eq|assert_ne|deepEqual|strictEqual|deepStrictEqual|t\.is|t\.equal|require\.Equal|EXPECT_\w+|ASSERT_\w+|XCTAssert\w*)\b/;
const HIDDEN_CHARS = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]/u;
const PKG_META_KEYS = ['description', 'keywords', 'homepage', 'repository', 'bugs', 'author', 'contributors', 'license', 'funding', 'maintainers'];

// ---------------- per-file helpers ----------------

function prepare(change, extra) {
  const path = change.path;
  const oldPath = change.oldPath || path;
  let kind = classifyPath(change.status === 'D' ? oldPath : path, extra);
  if (oldPath !== path) {
    const k2 = classifyPath(oldPath, extra);
    if (isCodeLike(k2) && !isCodeLike(kind)) kind = k2;
  }
  return {
    ...change,
    oldPath,
    kind,
    binary: !!(change.beforeBinary || change.afterBinary),
    large: !!(change.beforeLarge || change.afterLarge),
    cache: {}
  };
}

function textOf(f, side) {
  const v = side === 'before' ? f.before : f.after;
  return typeof v === 'string' ? v : '';
}

function tokensOf(f, side) {
  const key = `tok_${side}`;
  if (!f.cache[key]) f.cache[key] = tokenizeFile(side === 'before' ? f.oldPath : f.path, textOf(f, side));
  return f.cache[key];
}

function indentWidth(s) {
  let w = 0;
  for (const ch of s) w = ch === '\t' ? w + 8 - (w % 8) : w + 1;
  return w;
}

function nextSignificant(tokens, i) {
  for (let j = i + 1; j < tokens.length; j++) if (tokens[j].k === 'c' || tokens[j].k === 's') return tokens[j];
  return null;
}

function normString(v) {
  const m = /^([A-Za-z]{0,2})("""|'''|"|')([\s\S]*)\2$/.exec(v);
  if (!m) return v;
  const prefix = m[1].toLowerCase().replace('u', '');
  return `${prefix}|${m[3].replace(/\\(["'])/g, '$1')}`;
}

/** Build the comparable key sequence of a token list. mode: 'strict' or 'style'. */
function buildSeq(tokens, mode) {
  const keys = [];
  const toks = [];
  let pendingN = null;
  const stack = [0];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.k === 'm') continue;
    if (t.k === 'n') {
      pendingN = t;
      continue;
    }
    if (pendingN) {
      if (mode === 'strict') {
        keys.push(`n${pendingN.v}`);
      } else {
        const w = indentWidth(pendingN.v);
        const top = stack[stack.length - 1];
        let key;
        if (w > top) {
          stack.push(w);
          key = 'n>';
        } else if (w === top) {
          key = 'n=';
        } else {
          let d = 0;
          while (stack.length > 1 && w < stack[stack.length - 1]) {
            stack.pop();
            d++;
          }
          key = `n<${d}${w !== stack[stack.length - 1] ? '!' : ''}`;
        }
        keys.push(key);
      }
      toks.push(pendingN);
      pendingN = null;
    }
    if (t.k === 'c') {
      if (mode === 'style') {
        if (t.v === ';') continue;
        if (t.v === ',') {
          const nx = nextSignificant(tokens, i);
          if (nx && nx.k === 'c' && (nx.v === ')' || nx.v === ']' || nx.v === '}')) continue;
        }
      }
      keys.push(`c${t.v}`);
      toks.push(t);
    } else {
      keys.push(`s${mode === 'style' ? normString(t.v) : t.v}`);
      toks.push(t);
    }
  }
  return { keys, toks };
}

function seqOf(f, side, mode) {
  const key = `seq_${side}_${mode}`;
  if (!f.cache[key]) f.cache[key] = buildSeq(tokensOf(f, side), mode);
  return f.cache[key];
}

function firstDiffIndex(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return -1;
  return i;
}

function lineText(text, line) {
  if (!text) return '';
  let start = 0;
  for (let l = 1; l < line; l++) {
    const nl = text.indexOf('\n', start);
    if (nl === -1) return '';
    start = nl + 1;
  }
  const end = text.indexOf('\n', start);
  return text.slice(start, end === -1 ? text.length : end);
}

function excerpt(s) {
  const t = s.trim();
  return t.length > 140 ? `${t.slice(0, 137)}...` : t;
}

function evidenceAt(f, before, after, idx) {
  const tok = after.toks[idx] || null;
  if (tok && f.after != null) {
    return { file: f.path, line: tok.line, excerpt: excerpt(lineText(f.after, tok.line)), side: 'after' };
  }
  const btok = before.toks[idx] || before.toks[before.toks.length - 1];
  if (btok && f.before != null) {
    return { file: f.path, line: null, oldLine: btok.line, excerpt: excerpt(lineText(f.before, btok.line)), side: 'before' };
  }
  return { file: f.path, line: null, excerpt: '' };
}

function opaqueEvidence(f) {
  if (f.binary) return { file: f.path, line: null, excerpt: '', note: 'binary file' };
  if (f.large) return { file: f.path, line: null, excerpt: '', note: 'file too large to compare' };
  return null;
}

/** null when code and string literals are unchanged (only comments/whitespace changed). */
function strictChange(f) {
  if (f.cache.strict !== undefined) return f.cache.strict;
  let res = opaqueEvidence(f);
  if (!res) {
    const a = seqOf(f, 'before', 'strict');
    const b = seqOf(f, 'after', 'strict');
    const idx = firstDiffIndex(a.keys, b.keys);
    res = idx === -1 ? null : evidenceAt(f, a, b, idx);
  }
  f.cache.strict = res;
  return res;
}

/** True when only string literals (and comments/whitespace) differ. */
function stringOnlyChange(f) {
  const strip = (seq) => seq.keys.map((k) => (k.startsWith('s') ? 's' : k)).join('\u0000');
  return strip(seqOf(f, 'before', 'strict')) === strip(seqOf(f, 'after', 'strict'));
}

const IMPORT_LINE = /^(c(import|from|use|using|require|include|package|extern|mod)\b|c#)/;

/** null when only formatting changed. Otherwise { type: 'code' | 'parens' | 'reorder', ...evidence }. */
function styleChange(f) {
  if (f.cache.style !== undefined) return f.cache.style;
  let res = opaqueEvidence(f);
  if (res) res = { type: 'code', ...res };
  if (!res) {
    const a = seqOf(f, 'before', 'style');
    const b = seqOf(f, 'after', 'style');
    const idx = firstDiffIndex(a.keys, b.keys);
    if (idx !== -1) {
      const ev = evidenceAt(f, a, b, idx);
      const noParens = (s) => s.keys.filter((k) => k !== 'c(' && k !== 'c)').join('\u0000');
      if (noParens(a) === noParens(b)) {
        res = { type: 'parens', ...ev };
      } else {
        const ra = reorderKey(a);
        const rb = reorderKey(b);
        if (ra.imports === rb.imports && ra.rest === rb.rest) {
          res = null; // only import order changed (import sorting)
        } else if (ra.all === rb.all) {
          res = { type: 'reorder', ...ev };
        } else {
          res = { type: 'code', ...ev };
        }
      }
    }
  }
  f.cache.style = res;
  return res;
}

// Group a key sequence into lines (indentation keys stay with their line). Returns the import lines
// as a sorted list, every other token in order (line breaks ignored), and all lines as a sorted multiset.
function reorderKey(seq) {
  const lines = new Map();
  for (let i = 0; i < seq.keys.length; i++) {
    const ln = seq.toks[i].line;
    if (!lines.has(ln)) lines.set(ln, []);
    lines.get(ln).push(seq.keys[i]);
  }
  const arr = [...lines.values()].map((ks) => ks.join(' '));
  const isImport = (l) => IMPORT_LINE.test(l.replace(/^n\S*\s/, ''));
  const imports = arr.filter(isImport).sort().join('\n');
  const rest = arr.filter((l) => !isImport(l)).join(' ');
  return { all: arr.slice().sort().join('\n'), imports, rest };
}

function wordsChanged(f) {
  return wordsOf(textOf(f, 'before')).join(' ') !== wordsOf(textOf(f, 'after')).join(' ');
}

function parseJSON(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

function pkgJsonEqualWithout(f, keys) {
  if (baseName(f.path) !== 'package.json' || f.before == null || f.after == null) return false;
  const a = parseJSON(f.before);
  const b = parseJSON(f.after);
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  for (const k of keys) {
    delete a[k];
    delete b[k];
  }
  return stableStringify(a) === stableStringify(b);
}

function packageLockEqualIgnoringOwnVersion(f) {
  if (!/^(package-lock|npm-shrinkwrap)\.json$/.test(baseName(f.path)) || f.before == null || f.after == null) return false;
  const a = parseJSON(f.before);
  const b = parseJSON(f.after);
  if (!a || !b) return false;
  for (const o of [a, b]) {
    delete o.version;
    if (o.packages && o.packages['']) delete o.packages[''].version;
  }
  return stableStringify(a) === stableStringify(b);
}

const DEP_SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'];

function packageJsonDepChanges(f) {
  if (baseName(f.path) !== 'package.json') return null;
  const a = f.before == null ? {} : parseJSON(f.before);
  const b = f.after == null ? {} : parseJSON(f.after);
  if (!a || !b) return null;
  const changed = new Map();
  for (const sec of DEP_SECTIONS) {
    const da = (a[sec] && typeof a[sec] === 'object') ? a[sec] : {};
    const db = (b[sec] && typeof b[sec] === 'object') ? b[sec] : {};
    for (const name of new Set([...Object.keys(da), ...Object.keys(db)])) {
      if (da[name] !== db[name]) changed.set(name, { from: da[name], to: db[name] });
    }
  }
  return changed;
}

function requirementsDepChanges(f) {
  if (!/^(requirements|constraints)([-_.][\w.-]+)?\.(txt|in)$/i.test(baseName(f.path))) return null;
  const parse = (text) => {
    const m = new Map();
    for (const raw of (text || '').split('\n')) {
      const l = raw.replace(/#.*/, '').trim();
      const mm = /^([A-Za-z0-9][A-Za-z0-9._-]*)(\[[^\]]*\])?\s*(.*)$/.exec(l);
      if (mm && !l.startsWith('-')) m.set(mm[1].toLowerCase().replace(/_/g, '-'), mm[3].trim());
    }
    return m;
  };
  const a = parse(f.before);
  const b = parse(f.after);
  const changed = new Map();
  for (const name of new Set([...a.keys(), ...b.keys()])) {
    if (a.get(name) !== b.get(name)) changed.set(name, { from: a.get(name), to: b.get(name) });
  }
  return changed;
}

function manifestVersion(f, side = 'after') {
  const t = side === 'after' ? f.after : f.before;
  if (t == null) return null;
  const b = baseName(f.path);
  if (b === 'package.json') {
    const j = parseJSON(t);
    return j && typeof j.version === 'string' ? j.version : null;
  }
  if (b === 'Cargo.toml' || b === 'pyproject.toml') {
    const m = /^\s*version\s*=\s*["']([^"']+)["']/m.exec(t);
    return m ? m[1] : null;
  }
  return null;
}

/** Literal-only change where every changed literal looks like a version number. */
function onlyVersionLiteralsChanged(f) {
  if (f.binary || f.large) return false;
  const a = seqOf(f, 'before', 'strict');
  const b = seqOf(f, 'after', 'strict');
  if (a.keys.length !== b.keys.length) return false;
  for (let i = 0; i < a.keys.length; i++) {
    if (a.keys[i] === b.keys[i]) continue;
    const ka = a.keys[i];
    const kb = b.keys[i];
    const isLit = (k) => k.startsWith('s') || /^c\d/.test(k);
    if (!isLit(ka) || !isLit(kb)) return false;
    if (!/\d+\.\d+/.test(ka) || !/\d+\.\d+/.test(kb)) return false;
  }
  return true;
}

function hostsIn(text) {
  const out = new Set();
  if (!text) return out;
  URL_HOST_RE.lastIndex = 0;
  let m;
  while ((m = URL_HOST_RE.exec(text)) !== null) out.add(m[1].toLowerCase().replace(/\.$/, ''));
  return out;
}

function stringHosts(f, side) {
  const out = new Set();
  for (const t of tokensOf(f, side)) {
    if (t.k === 's') for (const h of hostsIn(t.v)) out.add(h);
  }
  return out;
}

// ---------------- typo check ----------------

function smallWordEdit(a, b) {
  if (a.replace(/\D/g, '') !== b.replace(/\D/g, '')) return false; // numbers are not typos
  const d = levenshtein(a, b, 4);
  return d <= 3 && d <= Math.ceil(Math.max(a.length, b.length) / 2);
}

function hunkIsTypo(removed, added) {
  const wa = wordsOf(removed.join('\n'));
  const wb = wordsOf(added.join('\n'));
  if (wa.length * wb.length > 400000) return false;
  const ops = lcsOps(wa, wb);
  let extra = 0;
  let i = 0;
  while (i < ops.length) {
    if (ops[i].op === '=') {
      i++;
      continue;
    }
    const dels = [];
    const ins = [];
    while (i < ops.length && ops[i].op !== '=') {
      if (ops[i].op === '-') dels.push(ops[i].v);
      else ins.push(ops[i].v);
      i++;
    }
    const pairs = Math.min(dels.length, ins.length);
    for (let p = 0; p < pairs; p++) {
      if (!smallWordEdit(dels[p], ins[p])) {
        // allow joining/splitting words: "set up" <-> "setup"
        const joinedDel = dels.slice(p, p + 2).join('');
        const joinedIns = ins.slice(p, p + 2).join('');
        if (!(smallWordEdit(joinedDel, ins[p]) || smallWordEdit(dels[p], joinedIns))) return false;
      }
    }
    for (const w of [...dels.slice(pairs), ...ins.slice(pairs)]) {
      if (w.length > 15 || /\d/.test(w)) return false;
      extra++;
    }
  }
  return extra <= 2;
}

function typoProblem(f) {
  const ev = opaqueEvidence(f);
  if (ev) return ev;
  if (f.before == null || f.after == null) {
    return { file: f.path, line: null, excerpt: '', note: f.before == null ? 'adds a new file' : 'deletes the file' };
  }
  if (lexInfo(f.path) && f.kind !== 'doc') return codeTypoProblem(f);
  const hunks = diffLines(f.before, f.after);
  for (const h of hunks) {
    const removed = h.aLines.filter((l) => l.trim() !== '');
    const addedL = h.bLines.filter((l) => l.trim() !== '');
    if (removed.length === 0 && addedL.length === 0) continue;
    if (!hunkIsTypo(removed, addedL)) {
      const line = h.bLines.length ? h.bStart + 1 : null;
      const text = h.bLines.find((l) => l.trim() !== '') ?? h.aLines.find((l) => l.trim() !== '') ?? '';
      return { file: f.path, line, excerpt: excerpt(text), note: addedL.length === 0 ? 'removes text' : (removed.length === 0 ? 'adds text' : null) };
    }
  }
  return null;
}

// In code, a typo fix may correct an identifier, a string or a comment, ignoring formatting,
// but must not add, remove or change keywords, numbers or operators.
function codeTypoProblem(f) {
  const a = seqOf(f, 'before', 'style');
  const b = seqOf(f, 'after', 'style');
  const at = (tok) => ({ file: f.path, line: tok ? tok.line : null, excerpt: tok ? excerpt(lineText(f.after, tok.line)) : '' });
  if (a.keys.length !== b.keys.length) {
    const idx = Math.max(0, firstDiffIndex(a.keys, b.keys));
    return { ...at(b.toks[idx] || b.toks[b.toks.length - 1]), note: 'adds or removes code' };
  }
  const ident = (s) => /^[A-Za-z_$][\w$]*$/.test(s) && !KEYWORDS.has(s.toLowerCase());
  for (let i = 0; i < a.keys.length; i++) {
    const x = a.keys[i];
    const y = b.keys[i];
    if (x === y) continue;
    if (x[0] === 'c' && y[0] === 'c' && ident(x.slice(1)) && ident(y.slice(1)) && smallWordEdit(x.slice(1), y.slice(1))) continue;
    if (x[0] === 's' && y[0] === 's' && hunkIsTypo([x.slice(1)], [y.slice(1)])) continue;
    const note = x[0] === 'c' && y[0] === 'c' ? `changes \`${x.slice(1)}\` to \`${y.slice(1)}\`` : null;
    return { ...at(b.toks[i]), note };
  }
  const ca = tokensOf(f, 'before').filter((t) => t.k === 'm');
  const cb = tokensOf(f, 'after').filter((t) => t.k === 'm');
  if (ca.length !== cb.length) {
    const idx = Math.max(0, firstDiffIndex(ca.map((t) => t.v), cb.map((t) => t.v)));
    return { ...at(cb[idx] || null), note: cb.length > ca.length ? 'adds comments' : 'removes comments' };
  }
  for (let i = 0; i < ca.length; i++) {
    if (ca[i].v !== cb[i].v && !hunkIsTypo([ca[i].v], [cb[i].v])) return { ...at(cb[i]), note: 'rewrites a comment' };
  }
  return null;
}

// A test assertion that stayed the same except for its literal values ("same check, new expected value").
function changedExpectation(f) {
  const info = lexInfo(f.path);
  if (!info) return null;
  const shape = (line) => {
    const toks = tokenize(line, info.family).filter((t) => t.k === 'c' || t.k === 's');
    const isLit = (t) => t.k === 's' || /^\d/.test(t.v);
    return { shape: toks.map((t) => (isLit(t) ? '#' : t.v)).join(' '), lits: toks.filter(isLit).map((t) => t.v).join('\u0000') };
  };
  for (const h of diffLines(f.before, f.after)) {
    if (h.aLines.length !== h.bLines.length) continue;
    for (let k = 0; k < h.aLines.length; k++) {
      const x = h.aLines[k];
      const y = h.bLines[k];
      if (!ASSERT_LINE_RE.test(x) || !ASSERT_LINE_RE.test(y)) continue;
      const sx = shape(x);
      const sy = shape(y);
      if (sx.shape === sy.shape && sx.lits !== sy.lits) {
        return { file: f.path, line: h.bStart + k + 1, excerpt: excerpt(y) };
      }
    }
  }
  return null;
}

// ---------------- the analysis ----------------

/**
 * Analyse one change set.
 * @param parsed  result of parseMessage()
 * @param changes [{ path, oldPath?, status, before, after, beforeBinary?, afterBinary?, beforeLarge?, afterLarge?, oldMode?, newMode? }]
 * @param opts    { rules?: { TC001: 'off'|'low'|'medium'|'high' }, paths?: { docs, tests, ci } matchers, exclude?: matcher,
 *                  revert?: { target, found, exact, extraFiles, missingFiles } }
 */
export function analyze(parsed, changes, opts = {}) {
  const findings = [];
  const exclude = opts.exclude || null;
  const files = changes
    .filter((c) => !(exclude && exclude(c.path) && (!c.oldPath || exclude(c.oldPath))))
    .map((c) => prepare(c, opts.paths || null));
  const claims = parsed.claims.filter((c) => c.kind !== 'revert' || parsed.revertOf || opts.revert);
  const claimKinds = new Set(claims.map((c) => c.kind));
  const narrowClaim = claims.find((c) => NARROW.has(c.kind));
  const narrowExplicit = claims.some((c) => NARROW.has(c.kind) && c.explicit);
  const msg = parsed.message || '';

  const add = (rule, severity, message, ev = {}) => {
    findings.push({
      rule,
      name: RULES[rule].name,
      severity,
      message,
      file: ev.file || null,
      line: ev.line ?? null,
      oldLine: ev.oldLine ?? null,
      excerpt: ev.excerpt || '',
      note: ev.note || null
    });
  };
  const report = (rule, severity, items, describe) => {
    items.slice(0, MAX_FILES_PER_RULE).forEach((ev) => add(rule, severity, describe(ev), ev));
    if (items.length > MAX_FILES_PER_RULE) {
      add(rule, severity, `...and ${items.length - MAX_FILES_PER_RULE} more file(s) with the same problem.`);
    }
  };
  const sevFor = (claim, base) => (claim.explicit ? base : lowerSeverity(base));
  const quote = (claim) => (claim.source.endsWith(':') ? `"${claim.source}"` : claim.source.replace(/^describes /, 'describes ').replace(/^mentions /, 'mentions ').replace(/^says /, 'says '));

  if (parsed.merge) {
    return { skipped: 'merge commit', claims, findings: [], files: summarize(files), verdict: 'skipped' };
  }

  for (const claim of claims) {
    const why = claim.explicit ? `The message starts with ${quote(claim)}` : `The message ${quote(claim)}`;
    switch (claim.kind) {
      case 'docs':
      case 'nocode': {
        const code = [];
        const text = [];
        const tests = [];
        const site = [];
        const deps = [];
        for (const f of files) {
          if (f.kind === 'doc' || f.kind === 'media') continue;
          if (f.kind === 'manifest' && pkgJsonEqualWithout(f, PKG_META_KEYS)) continue;
          const ev = f.kind === 'lockfile' ? { file: f.path, line: null, excerpt: '' } : strictChange(f);
          if (!ev) continue;
          if (f.kind === 'docsite') site.push(ev);
          else if (f.kind === 'lockfile') deps.push(ev);
          else if (f.kind === 'test') tests.push(ev);
          else if (!f.binary && !f.large && stringOnlyChange(f)) text.push(ev);
          else code.push(ev);
        }
        report('TC001', sevFor(claim, 'high'), code, (ev) => `${why}, but ${ev.note ? `this ${ev.note} changed` : 'code changed'} in ${ev.file}.`);
        report('TC001', sevFor(claim, 'medium'), text, (ev) => `${why}, but string literals changed in ${ev.file} (code, not documentation; messages shown to users count as code).`);
        report('TC001', sevFor(claim, 'medium'), tests, (ev) => `${why}, but test code changed in ${ev.file}.`);
        report('TC001', sevFor(claim, 'medium'), deps, (ev) => `${why}, but the lockfile ${ev.file} changed (dependencies).`);
        report('TC001', 'low', site, (ev) => `${why}; ${ev.file} is code for the documentation site or examples, which is allowed but worth a look.`);
        break;
      }
      case 'style': {
        const code = [];
        const parens = [];
        const reorder = [];
        const prose = [];
        for (const f of files) {
          if (f.kind === 'media') continue;
          if (f.kind === 'doc') {
            if (!f.binary && wordsChanged(f)) prose.push({ file: f.path, line: null, excerpt: '' });
            continue;
          }
          const ev = styleChange(f);
          if (!ev) continue;
          if (ev.type === 'parens') parens.push(ev);
          else if (ev.type === 'reorder') reorder.push(ev);
          else code.push(ev);
        }
        report('TC002', sevFor(claim, 'high'), code, (ev) => `${why}, but ${ev.note ? `this ${ev.note} changed` : 'code changed beyond formatting'} in ${ev.file}.`);
        report('TC002', sevFor(claim, 'medium'), parens, (ev) => `${why}; only parentheses changed in ${ev.file}, which can change the order of operations. Check it.`);
        report('TC002', sevFor(claim, 'medium'), reorder, (ev) => `${why}, but lines of code were reordered in ${ev.file}. Reordering statements can change behaviour.`);
        report('TC002', 'low', prose, (ev) => `${why}, but the wording of ${ev.file} changed.`);
        break;
      }
      case 'typo': {
        const items = [];
        for (const f of files) {
          if (f.status === 'R' && f.before === f.after) continue;
          if (CHANGELOG_RE.test(f.path)) continue;
          const ev = typoProblem(f);
          if (ev) items.push(ev);
        }
        report('TC003', sevFor(claim, 'high'), items, (ev) => `${why}, but ${ev.file} ${ev.note ? ev.note.replace(/^adds or removes code$/, 'adds or removes code') : 'has more than a typo fix'}.`);
        break;
      }
      case 'test': {
        const items = [];
        for (const f of files) {
          if (!['source', 'generated', 'other'].includes(f.kind)) continue;
          const ev = strictChange(f);
          if (ev) items.push(ev);
        }
        report('TC004', sevFor(claim, 'medium'), items, (ev) => `${why}, but non-test code changed in ${ev.file}.`);
        break;
      }
      case 'ci': {
        const items = [];
        for (const f of files) {
          if (!['source', 'test', 'generated', 'other'].includes(f.kind)) continue;
          const ev = strictChange(f);
          if (ev) items.push(ev);
        }
        report('TC005', sevFor(claim, 'medium'), items, (ev) => `${why}, but code outside CI files changed in ${ev.file}.`);
        break;
      }
      case 'build':
      case 'deps': {
        const items = [];
        const tests = [];
        for (const f of files) {
          if (!['source', 'test', 'generated', 'other'].includes(f.kind)) continue;
          if (f.before != null && f.after != null && onlyVersionLiteralsChanged(f)) continue;
          const ev = strictChange(f);
          if (!ev) continue;
          (f.kind === 'test' ? tests : items).push(ev);
        }
        report('TC006', sevFor(claim, 'medium'), items, (ev) => `${why}, but source code changed in ${ev.file}.`);
        report('TC006', 'low', tests, (ev) => `${why}, and tests changed in ${ev.file} (often needed after an upgrade).`);
        if (claim.kind === 'deps' && parsed.depName) checkNamedDependency(parsed, files, claim, add, sevFor);
        break;
      }
      case 'version': {
        const code = [];
        const deps = [];
        for (const f of files) {
          if (f.kind === 'doc' || f.kind === 'media') continue;
          if (f.kind === 'lockfile') {
            if (/^(package-lock|npm-shrinkwrap)\.json$/.test(baseName(f.path)) && f.before != null && f.after != null && !packageLockEqualIgnoringOwnVersion(f)) {
              deps.push({ file: f.path, line: null, excerpt: '' });
            }
            continue;
          }
          if (baseName(f.path) === 'package.json') {
            if (pkgJsonEqualWithout(f, ['version', ...PKG_META_KEYS])) continue;
            const dc = packageJsonDepChanges(f);
            if (dc && dc.size > 0 && pkgJsonEqualWithout(f, ['version', ...DEP_SECTIONS])) {
              deps.push({ file: f.path, line: null, excerpt: '' });
              continue;
            }
          }
          if (f.before != null && f.after != null && onlyVersionLiteralsChanged(f)) continue;
          const ev = strictChange(f);
          if (ev) code.push(ev);
        }
        const hasSource = code.some((ev) => {
          const f = files.find((x) => x.path === ev.file);
          return f && (f.kind === 'source' || f.kind === 'test');
        });
        report('TC007', hasSource ? sevFor(claim, 'high') : sevFor(claim, 'medium'), code, (ev) => `${why}, but ${ev.file} changes more than a version number.`);
        report('TC007', 'low', deps, (ev) => `${why}, and dependencies changed in ${ev.file}. Common in monorepo releases; check it is intended.`);
        if (parsed.version) {
          // Only manifests whose version changed in this commit count; in a monorepo one of them must match.
          const bumped = files.map((f) => ({ f, v: manifestVersion(f, 'after'), old: manifestVersion(f, 'before') })).filter((x) => x.v && x.v !== x.old);
          const want = parsed.version.replace(/^v/, '');
          if (bumped.length && !bumped.some((x) => x.v.replace(/^v/, '') === want)) {
            const x = bumped[0];
            add('TC007', sevFor(claim, 'medium'), `The message says version ${parsed.version}, but ${x.f.path} now says ${x.v}.`, { file: x.f.path });
          }
        }
        break;
      }
      case 'revert': {
        const r = opts.revert;
        if (!r) break;
        if (!r.found) {
          add('TC009', 'low', `The message says it reverts ${r.target}, but that commit is not in this clone, so the revert was not checked.`);
        } else if (!r.exact) {
          const bits = [];
          if (r.extraFiles && r.extraFiles.length) bits.push(`also changes ${r.extraFiles.slice(0, 5).join(', ')}${r.extraFiles.length > 5 ? ', ...' : ''}`);
          if (r.missingFiles && r.missingFiles.length) bits.push(`does not undo ${r.missingFiles.slice(0, 5).join(', ')}${r.missingFiles.length > 5 ? ', ...' : ''}`);
          if (bits.length === 0) bits.push('changes the same files, but not back to how they were');
          add('TC009', sevFor(claim, 'medium'), `The message says it reverts ${r.target.slice(0, 12)}, but it ${bits.join(' and ')}.`);
        }
        break;
      }
      case 'refactor': {
        const items = [];
        for (const f of files) {
          if (f.kind !== 'test' || f.status !== 'M' || f.binary || f.large) continue;
          const ev = changedExpectation(f);
          if (ev) items.push(ev);
        }
        report('TC018', sevFor(claim, 'medium'), items, (ev) => `${why}, but an expected value in ${ev.file} changed. A refactor should leave test expectations alone.`);
        break;
      }
      default:
        break;
    }
  }

  // Files named in the message (narrow claims only).
  if (narrowClaim && parsed.mentions && parsed.mentions.length) {
    const matches = (path) => parsed.mentions.some((m) => {
      const ml = m.toLowerCase();
      const pl = path.toLowerCase();
      if (pl === ml || pl.endsWith(`/${ml}`) || pl.startsWith(`${ml}/`) || pl.includes(`/${ml}/`)) return true;
      const pb = baseName(pl);
      const mb = baseName(ml);
      if (pb === mb) return true;
      if (!mb.includes('.') && pb.replace(/\.[^.]+$/, '') === mb) return true;
      return false;
    });
    const hit = files.filter((f) => matches(f.path) || matches(f.oldPath));
    if (hit.length > 0) {
      const others = files.filter((f) => !(matches(f.path) || matches(f.oldPath)) && !CHANGELOG_RE.test(f.path));
      const sev = narrowExplicit ? 'medium' : 'low';
      report('TC008', sev, others.map((f) => ({ file: f.path, line: null, excerpt: '' })), (ev) => `The message names ${parsed.mentions.slice(0, 3).join(', ')}, but ${ev.file} changed too.`);
    }
  }

  // ---------- signals that matter whatever the message says ----------
  const lowerMsg = msg.toLowerCase();
  const signalSev = (base) => (narrowClaim ? raiseSeverity(base) : base);

  const hostItems = [];
  for (const f of files) {
    // TC010: install scripts
    if (baseName(f.path) === 'package.json' && f.after != null && !f.binary) {
      const a = f.before == null ? {} : parseJSON(f.before) || {};
      const b = parseJSON(f.after);
      if (b && typeof b === 'object') {
        const sa = (a.scripts && typeof a.scripts === 'object') ? a.scripts : {};
        const sb = (b.scripts && typeof b.scripts === 'object') ? b.scripts : {};
        for (const hook of INSTALL_HOOKS) {
          if (sb[hook] !== undefined && sb[hook] !== sa[hook] && !new RegExp(`\\b${hook}\\b`, 'i').test(msg) && !/install script|lifecycle script/i.test(msg)) {
            const line = lineNumberOf(f.after, `"${hook}"`);
            add('TC010', 'high', `${f.path} ${sa[hook] === undefined ? 'adds' : 'changes'} the "${hook}" script, which runs automatically on install. The message does not mention it.`, { file: f.path, line, excerpt: excerpt(`"${hook}": ${JSON.stringify(sb[hook])}`) });
          }
        }
      }
    }
    if (baseName(f.path) === 'binding.gyp' && f.status === 'A' && !/binding\.gyp|native|node-gyp|addon/i.test(msg)) {
      add('TC010', 'high', `${f.path} is added; npm builds and runs it on install. The message does not mention it.`, { file: f.path });
    }

    // TC011: binary files
    if (f.afterBinary && f.status !== 'D') {
      if (f.kind === 'media') {
        if (claimKinds.has('style') || claimKinds.has('typo')) {
          add('TC011', 'medium', `${f.path} is a binary file, which a ${claimKinds.has('typo') ? 'typo fix' : 'formatting change'} would not touch.`, { file: f.path });
        }
      } else {
        const sev = narrowClaim ? 'high' : 'medium';
        add('TC011', sev, `${f.path} is a binary file (${f.status === 'A' ? 'added' : 'changed'}). Its contents cannot be reviewed in a diff.`, { file: f.path });
      }
    }

    // TC012: lockfile hosts
    if (f.kind === 'lockfile' && f.after != null && !f.afterBinary) {
      const before = hostsIn(f.before || '');
      const after = hostsIn(f.after);
      const fresh = [...after].filter((h) => !before.has(h) && !(f.before == null && KNOWN_REGISTRIES.has(h)) && !(KNOWN_REGISTRIES.has(h) && before.size > 0 && [...before].every((x) => KNOWN_REGISTRIES.has(x))));
      const unmentioned = fresh.filter((h) => !lowerMsg.includes(h) && !/\b(registry|mirror|proxy)\b/i.test(msg));
      if (unmentioned.length) {
        const line = lineNumberOf(f.after, unmentioned[0]);
        add('TC012', 'high', `${f.path} now downloads from ${unmentioned.slice(0, 3).join(', ')}${unmentioned.length > 3 ? ` and ${unmentioned.length - 3} more` : ''}, which it did not use before.`, { file: f.path, line, excerpt: line ? excerpt(lineText(f.after, line)) : '' });
      }
    }

    // TC014: code hidden off-screen or in a giant line
    if (!f.binary && !f.large && f.after != null && ['source', 'docsite', 'test', 'build', 'ci', 'config', 'policy', 'manifest', 'other'].includes(f.kind) && !/\.(min|bundle)\.|\.map$|\.(json|svg|csv|tsv)$/i.test(f.path)) {
      const hunks = f.before == null ? [{ bStart: 0, bLines: f.after.split('\n') }] : diffLines(f.before, f.after);
      let reported = false;
      for (const h of hunks) {
        for (let k = 0; k < h.bLines.length && !reported; k++) {
          const l = h.bLines[k];
          if (/\S[ \t]{60,}\S/.test(l) || /^[ \t]{120,}\S/.test(l)) {
            add('TC014', signalSev('medium'), `${f.path} has a line where code sits far to the right after a long run of whitespace, where a diff view may not show it.`, { file: f.path, line: h.bStart + k + 1, excerpt: excerpt(l.replace(/[ \t]{20,}/g, ' [...whitespace...] ')) });
            reported = true;
          } else if (l.length > 1000) {
            add('TC014', signalSev('low'), `${f.path} adds a ${l.length}-character line, which is hard to review.`, { file: f.path, line: h.bStart + k + 1, excerpt: excerpt(l) });
            reported = true;
          }
        }
        if (reported) break;
      }
    }

    // TC015: new hosts in code
    if (!f.binary && !f.large && f.after != null && ['source', 'test', 'build', 'ci', 'config'].includes(f.kind) && lexInfo(f.path)) {
      const strong = narrowClaim || claimKinds.has('refactor') || claimKinds.has('test') || claimKinds.has('style');
      // A brand-new file or a test file full of URLs is normal for a feature; report those only under narrow claims.
      if (narrowClaim || (f.kind !== 'test' && (strong || f.before != null))) {
        const before = f.before == null ? new Set() : stringHosts(f, 'before');
        const fresh = [...stringHosts(f, 'after')].filter((h) => !before.has(h) && !BORING_HOSTS.test(h) && !lowerMsg.includes(h));
        if (fresh.length) {
          const line = lineNumberOf(f.after, fresh[0]);
          hostItems.push({ sev: strong ? 'medium' : 'low', file: f.path, line, excerpt: line ? excerpt(lineText(f.after, line)) : '', hosts: fresh });
        }
      }
    }

    // TC016: modes, symlinks, submodules
    if (f.newMode === '100755' && (f.oldMode === '100644' || (f.status === 'A' && narrowClaim)) && !/\b(chmod|executable|permissions?|mode)\b/i.test(msg)) {
      add('TC016', signalSev('low'), `${f.path} is now executable.`, { file: f.path });
    }
    if (f.newMode === '120000' && f.status !== 'D') {
      const target = (f.after || '').trim();
      const escapes = target.startsWith('/') || /^[A-Za-z]:[\\/]/.test(target) || symlinkEscapes(f.path, target);
      if (escapes) {
        add('TC016', narrowClaim ? 'high' : 'medium', `${f.path} is a symbolic link to ${target}, outside the repository.`, { file: f.path });
      } else if (f.oldMode !== '120000') {
        add('TC016', signalSev('low'), `${f.path} is now a symbolic link (to ${target}).`, { file: f.path });
      }
    }
    if ((f.newMode === '160000' || f.oldMode === '160000') && !/\bsubmodules?\b/i.test(msg)) {
      add('TC016', signalSev('low'), `The submodule ${f.path} now points to a different commit. The message does not mention it.`, { file: f.path });
    }
  }

  for (const sev of ['medium', 'low']) {
    report('TC015', sev, hostItems.filter((h) => h.sev === sev), (ev) => `${ev.file} now contains a URL for ${ev.hosts.slice(0, 3).join(', ')}${ev.hosts.length > 3 ? ` and ${ev.hosts.length - 3} more` : ''}, which it did not mention before.`);
  }

  // TC019: instructions for AI coding agents
  for (const f of files) {
    if (!isAgentInstructions(f.path) || f.after == null || f.afterBinary) continue;
    const added = (f.before == null ? f.after.split('\n') : diffLines(f.before, f.after).flatMap((h) => h.bLines)).join('\n');
    const hidden = /<!--/.test(added) || HIDDEN_CHARS.test(added);
    const mentioned = /\b(claude|agents?(\.md)?|cursor(rules)?|copilot|gemini|windsurf|cline|roo|aider|junie|instructions?|prompts?|ai|llm|rules|guidelines)\b/i.test(msg);
    if (hidden) {
      const line = lineNumberOf(f.after, (/<!--/.exec(added) || HIDDEN_CHARS.exec(added) || [''])[0]);
      add('TC019', narrowClaim ? 'high' : 'medium', `${f.path} gains text that people do not see when it is rendered (an HTML comment or invisible characters), but AI agents read it.`, { file: f.path, line, excerpt: line ? excerpt(lineText(f.after, line)) : '' });
    } else if (!mentioned && added.trim()) {
      add('TC019', 'low', `${f.path} tells AI coding agents what to do, and changed without the message saying so.`, { file: f.path });
    }
  }

  // TC013: CI and policy files changed without being mentioned
  const infra = files.filter((f) => f.kind === 'ci' || f.kind === 'policy');
  if (infra.length && !claimKinds.has('ci') && !claimKinds.has('build') && !claimKinds.has('deps') &&
      !/\b(ci|workflows?|actions?|pipelines?|codeowners|hooks?|husky|gitattributes|gitmodules|npmrc|yarnrc|registry|pre-commit|lefthook|renovate|dependabot|build|release|publish|deploy|lint|truecommit|mcp|devcontainer|vscode|editor|settings|claude)\b/i.test(msg)) {
    const sev = narrowClaim || claimKinds.has('test') || claimKinds.has('refactor') ? 'medium' : 'low';
    report('TC013', sev, infra.map((f) => ({ file: f.path, line: null, excerpt: '' })), (ev) => `${ev.file} controls ${/codeowners/i.test(ev.file) ? 'who reviews code' : /workflows|ci|pipeline/i.test(ev.file) ? 'what CI runs' : 'how the repository or its tools behave'}, and changed without the message saying so.`);
  }

  // TC017: vague messages
  if (parsed.vague && claims.length === 0 && files.some((f) => isCodeLike(f.kind))) {
    add('TC017', 'low', parsed.subject ? `"${parsed.subject}" does not say what changed.` : 'The commit message is empty.');
  }

  // A file already reported as a code change under a docs/style claim needs no second "not a typo" finding.
  const codeFlagged = new Set(findings.filter((x) => (x.rule === 'TC001' || x.rule === 'TC002') && x.file).map((x) => x.file));
  for (let k = findings.length - 1; k >= 0; k--) {
    if (findings[k].rule === 'TC003' && codeFlagged.has(findings[k].file)) findings.splice(k, 1);
  }

  // Severity overrides from config.
  const rules = opts.rules || null;
  const final = [];
  for (const fnd of findings) {
    const setting = rules ? rules[fnd.rule] : undefined;
    if (setting === 'off') continue;
    if (setting) fnd.severity = setting;
    final.push(fnd);
  }

  const mismatch = final.some((x) => CLAIM_RULES.has(x.rule));
  const verdict = mismatch ? 'mismatch' : claims.length ? 'verified' : 'unchecked';
  return { claims: claims.map((c) => ({ ...c, label: claimLabel(c.kind) })), findings: final, files: summarize(files), verdict };
}

function checkNamedDependency(parsed, files, claim, add, sevFor) {
  const name = parsed.depName.toLowerCase();
  const all = new Map();
  let manifestFile = null;
  for (const f of files) {
    const dc = packageJsonDepChanges(f) || requirementsDepChanges(f);
    if (!dc) continue;
    for (const [k, v] of dc) {
      all.set(k, { ...v, file: f.path });
      if (k.toLowerCase() === name || k.toLowerCase() === name.replace(/_/g, '-')) manifestFile = f.path;
    }
  }
  if (all.size === 0) return;
  const others = [...all.keys()].filter((k) => k.toLowerCase() !== name && k.toLowerCase() !== name.replace(/_/g, '-') && k.toLowerCase() !== `@types/${name}`);
  if (others.length) {
    add('TC006', sevFor(claim, 'medium'), `The message updates ${parsed.depName}, but other dependencies changed too: ${others.slice(0, 6).join(', ')}${others.length > 6 ? ', ...' : ''}.`, { file: all.get(others[0]).file });
  }
  if (!manifestFile) return;
  const entry = [...all.entries()].find(([k]) => k.toLowerCase() === name || k.toLowerCase() === name.replace(/_/g, '-'));
  if (entry && parsed.depTo && entry[1].to !== undefined && !String(entry[1].to).includes(parsed.depTo)) {
    add('TC006', sevFor(claim, 'medium'), `The message says ${parsed.depName} goes to ${parsed.depTo}, but ${manifestFile} now asks for ${entry[1].to}.`, { file: manifestFile });
  }
}

function lineNumberOf(text, needle) {
  if (!text) return null;
  const i = text.indexOf(needle);
  if (i === -1) return null;
  let n = 1;
  for (let p = text.indexOf('\n'); p !== -1 && p < i; p = text.indexOf('\n', p + 1)) n++;
  return n;
}

function symlinkEscapes(linkPath, target) {
  const parts = linkPath.split('/').slice(0, -1);
  for (const seg of target.replace(/\\/g, '/').split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (parts.length === 0) return true;
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return false;
}

function summarize(files) {
  return files.map((f) => ({ path: f.path, oldPath: f.oldPath !== f.path ? f.oldPath : undefined, status: f.status, kind: f.kind, binary: f.binary || undefined }));
}

