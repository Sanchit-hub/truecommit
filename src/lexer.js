// A small multi-language lexer. It splits source text into code, string and comment tokens,
// which is enough to tell "only comments changed" from "only formatting changed" from "code changed".
// It is a heuristic, not a compiler: see docs/limits.md.

import { baseName, extOf } from './paths.js';

const C_BLOCK = [['/*', '*/']];

const FAMILIES = {
  js: { line: ['//'], block: C_BLOCK, quotes: ['"', "'"], template: true, regex: true },
  c: { line: ['//'], block: C_BLOCK, quotes: ['"'], charQuote: true, cppRaw: true },
  jvm: { line: ['//'], block: C_BLOCK, quotes: ['"'], triple: ['"""'], charQuote: true },
  cs: { line: ['//'], block: C_BLOCK, quotes: ['"'], charQuote: true, verbatim: true, triple: ['"""'] },
  swift: { line: ['//'], block: C_BLOCK, nested: true, quotes: ['"'], triple: ['"""'], swiftRaw: true },
  go: { line: ['//'], block: C_BLOCK, quotes: ['"'], charQuote: true, raw: ['`'] },
  rust: { line: ['//'], block: C_BLOCK, nested: true, quotes: ['"'], charQuote: true, rustRaw: true },
  php: { line: ['//', '#'], block: C_BLOCK, quotes: ['"', "'"], phpAttr: true, heredoc: /^<<<([ \t]*)(['"]?)([A-Za-z_]\w*)\2/, heredocIndent: true },
  py: { line: ['#'], quotes: ['"', "'"], triple: ['"""', "'''"], pyPrefix: true, indent: true, docstrings: true },
  hash: { line: ['#'], quotes: ['"', "'"], singleLine: true, hashBoundary: true },
  shell: { line: ['#'], quotes: ['"', "'"], hashBoundary: true, heredoc: /^<<(-?)[ \t]*(['"]?)([A-Za-z_][\w.-]*)\2/ },
  yaml: { line: ['#'], quotes: ['"', "'"], singleLine: true, hashBoundary: true, indent: true, yamlBlocks: true },
  toml: { line: ['#'], quotes: ['"', "'"], triple: ['"""', "'''"], singleLine: true },
  rb: { line: ['#'], quotes: ['"', "'"], regex: true, rubyDoc: true, heredoc: /^<<([-~]?)(['"`]?)([A-Za-z_]\w*)\2/ },
  perl: { line: ['#'], quotes: ['"', "'"], regex: true, pod: true, heredoc: /^<<(~?)(['"]?)([A-Za-z_]\w*)\2/ },
  sql: { line: ['--'], block: C_BLOCK, quotes: ["'", '"'] },
  lua: { line: ['--'], block: [['--[[', ']]']], quotes: ['"', "'"] },
  hs: { line: ['--'], block: [['{-', '-}']], nested: true, quotes: ['"'] },
  css: { block: C_BLOCK, quotes: ['"', "'"] },
  scss: { line: ['//'], block: C_BLOCK, quotes: ['"', "'"] },
  html: { block: [['<!--', '-->']], quotes: [] },
  json: { quotes: ['"'] },
  jsonc: { line: ['//'], block: C_BLOCK, quotes: ['"'] },
  ini: { line: [';', '#'], quotes: ['"'], singleLine: true, lineStartComments: true },
  lisp: { line: [';'], quotes: ['"'] },
  erl: { line: ['%'], quotes: ['"'] },
  tex: { line: ['%'], quotes: [] },
  bat: { line: ['::'], quotes: ['"'], remComments: true, singleLine: true },
  ps: { line: ['#'], block: [['<#', '#>']], quotes: ['"', "'"] },
  ml: { block: [['(*', '*)']], nested: true, quotes: ['"'] },
  plain: { quotes: [] }
};

const EXT_FAMILY = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', mts: 'js', cts: 'js', tsx: 'js', svelte: 'html', vue: 'html', astro: 'js',
  c: 'c', h: 'c', cc: 'c', cpp: 'c', cxx: 'c', hpp: 'c', hh: 'c', hxx: 'c', ino: 'c', m: 'c', mm: 'c', proto: 'c', thrift: 'c',
  java: 'jvm', kt: 'jvm', kts: 'jvm', scala: 'jvm', groovy: 'jvm', gradle: 'jvm', dart: 'jvm', sol: 'c', zig: 'c', v: 'c', d: 'c',
  sv: 'c', move: 'rust', cairo: 'rust', graphql: 'hash', gql: 'hash', fs: 'ml', fsx: 'ml', ml: 'ml', mli: 'ml',
  cs: 'cs', swift: 'swift', go: 'go', rs: 'rust', php: 'php',
  py: 'py', pyi: 'py', pyx: 'py',
  sh: 'shell', bash: 'shell', zsh: 'shell', ksh: 'shell', fish: 'hash', r: 'hash', jl: 'hash', nim: 'hash', cr: 'rb', ex: 'hash', exs: 'hash',
  tf: 'shell', tfvars: 'shell', hcl: 'shell', nix: 'hash', cmake: 'hash', mk: 'hash', awk: 'hash', tcl: 'hash', star: 'py', bzl: 'py',
  coffee: 'hash', rego: 'hash', cue: 'jsonc', dhall: 'hs', elm: 'hs', hs: 'hs',
  yaml: 'yaml', yml: 'yaml', toml: 'toml', ini: 'ini', cfg: 'ini', conf: 'hash', properties: 'ini', env: 'hash', editorconfig: 'ini',
  rb: 'rb', erb: 'html', pl: 'perl', pm: 'perl',
  sql: 'sql', lua: 'lua',
  css: 'css', scss: 'scss', less: 'scss', styl: 'scss', sass: 'scss',
  html: 'html', htm: 'html', xhtml: 'html', xml: 'html', plist: 'html', svg: 'html', hbs: 'html', handlebars: 'html', mustache: 'html',
  ejs: 'html', njk: 'html', liquid: 'html', jinja: 'html', jinja2: 'html', j2: 'html', twig: 'html',
  json: 'json', jsonc: 'jsonc', json5: 'jsonc',
  clj: 'lisp', cljs: 'lisp', cljc: 'lisp', edn: 'lisp', el: 'lisp', lisp: 'lisp', scm: 'lisp', rkt: 'lisp',
  erl: 'erl', hrl: 'erl', tex: 'tex', sty: 'tex', bat: 'bat', cmd: 'bat', ps1: 'ps', psm1: 'ps'
};

const NAME_FAMILY = [
  [/^(makefile|gnumakefile|.*\.mk)$/i, 'hash'],
  [/^(dockerfile|containerfile)([.-].*)?$|\.dockerfile$/i, 'shell'],
  [/^(cmakelists\.txt)$/i, 'hash'],
  [/^(rakefile|gemfile|podfile|vagrantfile|brewfile|fastfile|guardfile|.*\.gemspec)$/i, 'rb'],
  [/^(justfile|procfile|\.env(\..*)?|\.gitignore|\.dockerignore|\.gitattributes|\.npmrc|\.yarnrc|codeowners|\.editorconfig|pipfile|requirements.*\.(txt|in)|constraints.*\.txt)$/i, 'hash'],
  [/^(jenkinsfile)$/i, 'jvm'],
  [/^(build|workspace|module)(\.bazel)?$/i, 'py']
];

// Files where leading indentation is part of the program.
const INDENT_FILES = /^(makefile|gnumakefile)$|\.(py|pyi|pyx|yaml|yml|coffee|nim|haml|pug|jade|sass|slim|mk|star|bzl)$/i;

export function familyOf(path) {
  const b = baseName(path);
  for (const [re, fam] of NAME_FAMILY) if (re.test(b)) return fam;
  const ext = extOf(path);
  return EXT_FAMILY[ext] || null;
}

export function isIndentSensitive(path) {
  return INDENT_FILES.test(baseName(path));
}

const REGEX_PREV = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await', 'and', 'or', 'not', 'if', 'unless', 'when', 'while', 'until', 'split', 'grep', 'map']);
const WORD_RE = /[A-Za-z_$\u00C0-\uFFFF][\w$\u00C0-\uFFFF]*|\d[\w.]*|[^\s]/y;

function startsAt(text, i, s) {
  return text.startsWith(s, i);
}

/**
 * Tokenize text. Returns an array of { k, v, line } where k is:
 *   'c' code, 's' string literal, 'm' comment, 'n' a new logical line's indentation (indent-sensitive files only).
 */
export function tokenize(text, family, { indent = false } = {}) {
  if (family === 'html') return tokenizeHtml(text);
  const cfg = FAMILIES[family] || FAMILIES.plain;
  const out = [];
  const n = text.length;
  let i = 0;
  let line = 1;
  let depth = 0; // bracket depth, for indentation tracking
  let lineStart = true; // no code/string token yet on this line
  let lineIndent = '';
  let contLine = false; // previous line ended with a backslash
  const templateStack = []; // JS: brace depth at each open ${
  const pendingHeredocs = [];

  const lastCode = () => {
    for (let k = out.length - 1; k >= 0; k--) {
      if (out[k].k === 'c' || out[k].k === 's') return out[k];
    }
    return null;
  };
  const push = (k, v, startLine, extra) => {
    if ((k === 'c' || k === 's') && lineStart) {
      if (indent && depth === 0 && !contLine) out.push({ k: 'n', v: lineIndent, line: startLine });
      lineStart = false;
    }
    const tok = { k, v, line: startLine };
    if (extra) Object.assign(tok, extra);
    out.push(tok);
    return tok;
  };
  const countLines = (s) => {
    let c = 0;
    for (let p = s.indexOf('\n'); p !== -1; p = s.indexOf('\n', p + 1)) c++;
    return c;
  };
  const newline = () => {
    const prev = out.length ? out[out.length - 1] : null;
    contLine = !!(prev && prev.k === 'c' && prev.v === '\\' && prev.line === line);
    line++;
    lineStart = true;
    let j = i + 1;
    while (j < n && (text[j] === ' ' || text[j] === '\t')) j++;
    lineIndent = text.slice(i + 1, j);
  };
  // initial indentation
  {
    let j = 0;
    while (j < n && (text[j] === ' ' || text[j] === '\t')) j++;
    lineIndent = text.slice(0, j);
  }

  // Read a quoted string starting at i with delimiter q; returns end index (exclusive).
  const readQuoted = (start, q, { escapes = true, multiline = !cfg.singleLine, doubledQuote = false } = {}) => {
    let j = start + q.length;
    while (j < n) {
      const ch = text[j];
      if (escapes && ch === '\\') {
        j += 2;
        continue;
      }
      if (startsAt(text, j, q)) {
        if (doubledQuote && startsAt(text, j + q.length, q)) {
          j += q.length * 2;
          continue;
        }
        return j + q.length;
      }
      if (ch === '\n' && !multiline) return j; // unterminated on this line
      j++;
    }
    return n;
  };

  while (i < n) {
    const ch = text[i];

    if (ch === '\n') {
      const blockIndent = cfg.yamlBlocks ? yamlBlockStart(i) : null;
      newline();
      i++;
      if (pendingHeredocs.length) {
        // Heredoc bodies are data, even when their lines start with '#'.
        const start = i;
        let p = i;
        while (pendingHeredocs.length) {
          const h = pendingHeredocs.shift();
          for (;;) {
            if (p >= n) break;
            const e = text.indexOf('\n', p);
            const lineEndIdx = e === -1 ? n : e;
            const content = text.slice(p, lineEndIdx).replace(/\r$/, '');
            p = e === -1 ? n : e + 1;
            if ((h.indented ? content.trim() : content) === h.delim || (h.indented && content.trim().startsWith(h.delim) && /^[;,)\s]*$/.test(content.trim().slice(h.delim.length)))) break;
          }
        }
        const end = p > start && text[p - 1] === '\n' ? p - 1 : p;
        if (end > start) {
          const v = text.slice(start, end);
          const tok = push('s', v, line);
          tok.endLine = line + countLines(v);
          line = tok.endLine;
        }
        i = end;
        continue;
      }
      if (blockIndent !== null) {
        // YAML block scalar (key: | or key: >): its lines are a string, not comments.
        let p = i;
        let last = i;
        for (;;) {
          if (p >= n) break;
          const e = text.indexOf('\n', p);
          const lineEndIdx = e === -1 ? n : e;
          const content = text.slice(p, lineEndIdx);
          const ind = /^[ \t]*/.exec(content)[0].length;
          if (content.trim() !== '' && ind <= blockIndent) break;
          last = lineEndIdx;
          p = e === -1 ? n : e + 1;
        }
        if (last > i) {
          const v = text.slice(i, last);
          const tok = push('s', v, line);
          tok.endLine = line + countLines(v);
          line = tok.endLine;
          i = last;
          continue;
        }
      }
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }

    // JS template continuation: a '}' that closes a ${ ... } expression.
    if (cfg.template && ch === '}' && templateStack.length && templateStack[templateStack.length - 1] === 0) {
      templateStack.pop();
      i = readTemplate(i + 1, i);
      continue;
    }

    // Line-start-only comment forms.
    const atLineBegin = isLineBegin(i);
    if (cfg.rubyDoc && atLineBegin && startsAt(text, i, '=begin')) {
      const end = text.indexOf('\n=end', i);
      const stop = end === -1 ? n : Math.min(n, text.indexOf('\n', end + 1) === -1 ? n : text.indexOf('\n', end + 1));
      const v = text.slice(i, stop);
      push('m', v, line);
      line += countLines(v);
      i = stop;
      continue;
    }
    if (cfg.pod && atLineBegin && /^=[a-z]/.test(text.slice(i, i + 2))) {
      const end = text.indexOf('\n=cut', i);
      const stop = end === -1 ? n : (text.indexOf('\n', end + 1) === -1 ? n : text.indexOf('\n', end + 1));
      const v = text.slice(i, stop);
      push('m', v, line);
      line += countLines(v);
      i = stop;
      continue;
    }
    if (cfg.remComments && atLineBegin && /^rem(\s|$)/i.test(text.slice(i, i + 4))) {
      const stop = lineEnd(i);
      push('m', text.slice(i, stop), line);
      i = stop;
      continue;
    }
    if (cfg.lineStartComments && !atLineBegin && (ch === ';' || ch === '#')) {
      // INI: ; and # only start comments at the beginning of a line.
      i = readCode(i);
      continue;
    }

    // Block comments (checked before line comments so '--[[' wins over '--').
    let matched = false;
    if (cfg.block) {
      for (const [open, close] of cfg.block) {
        if (startsAt(text, i, open)) {
          const end = findBlockEnd(i + open.length, open, close);
          const v = text.slice(i, end);
          push('m', v, line);
          line += countLines(v);
          i = end;
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;

    if (cfg.line) {
      for (const open of cfg.line) {
        if (!startsAt(text, i, open)) continue;
        if (open === '#' && cfg.hashBoundary && i > 0 && !/[\s;|&(]/.test(text[i - 1])) continue;
        if (open === '#' && cfg.phpAttr && text[i + 1] === '[') continue;
        const stop = lineEnd(i);
        push('m', text.slice(i, stop), line);
        i = stop;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // Strings.
    if (cfg.rustRaw && (ch === 'r' || (ch === 'b' && text[i + 1] === 'r')) && isWordStart(i)) {
      const m = /^b?r(#*)"/.exec(text.slice(i, i + 260));
      if (m) {
        const close = `"${m[1]}`;
        const endIdx = text.indexOf(close, i + m[0].length);
        const end = endIdx === -1 ? n : endIdx + close.length;
        emitString(i, end);
        continue;
      }
    }
    if (cfg.cppRaw && (ch === 'R' || ch === 'u' || ch === 'U' || ch === 'L') && isWordStart(i)) {
      const m = /^(?:u8|u|U|L)?R"([^()\\\s]{0,16})\(/.exec(text.slice(i, i + 40));
      if (m) {
        const close = `)${m[1]}"`;
        const endIdx = text.indexOf(close, i + m[0].length);
        const end = endIdx === -1 ? n : endIdx + close.length;
        emitString(i, end);
        continue;
      }
    }
    if (cfg.swiftRaw && ch === '#') {
      const m = /^(#+)("""|")/.exec(text.slice(i, i + 260));
      if (m) {
        const close = `${m[2]}${m[1]}`;
        const endIdx = text.indexOf(close, i + m[0].length);
        const end = endIdx === -1 ? n : endIdx + close.length;
        emitString(i, end);
        continue;
      }
    }
    if (cfg.verbatim && (ch === '@' || ch === '$') && /^(\$@|@\$|@)"/.test(text.slice(i, i + 3))) {
      const q = text.indexOf('"', i);
      const end = readQuoted(q, '"', { escapes: false, multiline: true, doubledQuote: true });
      emitString(i, end);
      continue;
    }
    if (cfg.pyPrefix && /[rRbBuUfFtT]/.test(ch) && isWordStart(i)) {
      const m = /^([rRbBuUfFtT]{1,2})("""|'''|"|')/.exec(text.slice(i, i + 5));
      if (m) {
        const q = m[2];
        const end = readQuoted(i + m[1].length, q, { multiline: q.length === 3 });
        emitString(i, end);
        continue;
      }
    }
    if (cfg.triple) {
      let t = null;
      for (const q of cfg.triple) if (startsAt(text, i, q)) t = q;
      if (t) {
        const end = readQuoted(i, t, { multiline: true });
        emitString(i, end);
        continue;
      }
    }
    if (cfg.raw && cfg.raw.includes(ch)) {
      const end = readQuoted(i, ch, { escapes: false, multiline: true });
      emitString(i, end);
      continue;
    }
    if (cfg.template && ch === '`') {
      i = readTemplate(i + 1, i);
      continue;
    }
    if (cfg.charQuote && ch === "'") {
      const m = /^'(?:\\(?:x[0-9a-fA-F]{1,8}|u\{?[0-9a-fA-F]{1,8}\}?|[0-7]{1,3}|.)|[^'\\\n]{1,4})'/.exec(text.slice(i, i + 16));
      if (m) {
        emitString(i, i + m[0].length);
        continue;
      }
      // Not a char literal (e.g. a Rust lifetime): treat as code.
      push('c', "'", line);
      i++;
      continue;
    }
    if (cfg.quotes.includes(ch)) {
      if (!(ch === "'" && cfg.singleLine && isApostropheInWord(i))) {
        const end = readQuoted(i, ch, { multiline: cfg.pyPrefix ? false : !cfg.singleLine });
        emitString(i, end);
        continue;
      }
    }
    if (cfg.regex && ch === '/') {
      const end = readRegex(i);
      // Read a regex where one is allowed, and also where reading '/' as division would let a
      // comment start inside what could be a regex (e.g. "if (x) /\/*/.test(y); evil(); // */").
      if (end !== -1 && (regexAllowed() || /\/\*|\/\//.test(text.slice(i + 1, end - 1)))) {
        emitString(i, end);
        continue;
      }
    }

    if (cfg.heredoc && ch === '<') {
      const m = cfg.heredoc.exec(text.slice(i, i + 80));
      if (m) {
        pendingHeredocs.push({ delim: m[3], indented: !!m[1] || !!cfg.heredocIndent });
        push('c', m[0], line);
        i += m[0].length;
        continue;
      }
    }

    i = readCode(i);
  }

  if (cfg.docstrings) markDocstrings(out);
  return out;

  // ----- helpers that close over the loop state -----

  // If the line ending at newline index p opens a YAML block scalar, return that line's indentation.
  function yamlBlockStart(p) {
    let st = text.lastIndexOf('\n', p - 1) + 1;
    const lineTextRaw = text.slice(st, p).replace(/\r$/, '');
    const m = /^([ \t]*)(?:-[ \t]+)*(?:[^#\s][^#]*?:[ \t]+|-[ \t]+)?[|>][-+0-9]*[ \t]*(#.*)?$/.exec(lineTextRaw);
    if (!m || !/[|>]/.test(lineTextRaw)) return null;
    if (!/:[ \t]+[|>]|^[ \t]*-[ \t]+[|>]|^[ \t]*[|>]/.test(lineTextRaw)) return null;
    return m[1].length;
  }
  function isLineBegin(p) {
    let j = p - 1;
    while (j >= 0 && (text[j] === ' ' || text[j] === '\t')) j--;
    return j < 0 || text[j] === '\n';
  }
  function lineEnd(p) {
    const e = text.indexOf('\n', p);
    return e === -1 ? n : e;
  }
  function isWordStart(p) {
    return p === 0 || !/[\w$]/.test(text[p - 1]);
  }
  function isApostropheInWord(p) {
    return p > 0 && /[A-Za-z]/.test(text[p - 1]) && /[A-Za-z]/.test(text[p + 1] || '');
  }
  function findBlockEnd(from, open, close) {
    if (!cfg.nested) {
      const e = text.indexOf(close, from);
      return e === -1 ? n : e + close.length;
    }
    let d = 1;
    let j = from;
    while (j < n) {
      if (startsAt(text, j, open)) {
        d++;
        j += open.length;
      } else if (startsAt(text, j, close)) {
        d--;
        j += close.length;
        if (d === 0) return j;
      } else {
        j++;
      }
    }
    return n;
  }
  function emitString(start, end) {
    const v = text.slice(start, end);
    const tok = push('s', v, line);
    tok.endLine = line + countLines(v);
    tok.first = out.length >= 2 ? out[out.length - 2].k === 'n' || isLineBegin(start) : true;
    tok.depth = depth;
    tok.cont = contLine;
    // update line counting and indentation for multi-line strings
    line = tok.endLine;
    i = end;
  }
  function regexAllowed() {
    const prev = lastCode();
    if (!prev) return true;
    if (prev.k === 's') return false;
    if (REGEX_PREV.has(prev.v)) return true;
    if (REGEX_KEYWORDS.has(prev.v)) return true;
    return false;
  }
  function readRegex(start) {
    let j = start + 1;
    let inClass = false;
    if (text[j] === '/' || text[j] === '*') return -1; // that is a comment, handled earlier
    while (j < n) {
      const c = text[j];
      if (c === '\n') return -1;
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) {
        j++;
        while (j < n && /[a-z]/i.test(text[j])) j++;
        return j;
      }
      j++;
    }
    return -1;
  }
  // Read template literal text from p (just after ` or }) until ` or ${. Returns new index.
  function readTemplate(p, startForToken) {
    let j = p;
    while (j < n) {
      const c = text[j];
      if (c === '\\') {
        j += 2;
        continue;
      }
      if (c === '`') {
        j++;
        emitTemplatePiece(startForToken, j);
        return j;
      }
      if (c === '$' && text[j + 1] === '{') {
        j += 2;
        emitTemplatePiece(startForToken, j);
        templateStack.push(0);
        return j;
      }
      j++;
    }
    emitTemplatePiece(startForToken, n);
    return n;
  }
  function emitTemplatePiece(start, end) {
    const v = text.slice(start, end);
    const tok = push('s', v, line);
    tok.endLine = line + countLines(v);
    line = tok.endLine;
  }
  function readCode(p) {
    WORD_RE.lastIndex = p;
    const m = WORD_RE.exec(text);
    const v = m ? m[0] : text[p];
    if (v === '(' || v === '[' || v === '{') {
      depth++;
      if (cfg.template && templateStack.length && v === '{') templateStack[templateStack.length - 1]++;
    } else if (v === ')' || v === ']' || v === '}') {
      depth = Math.max(0, depth - 1);
      if (cfg.template && templateStack.length && v === '}') templateStack[templateStack.length - 1]--;
    }
    push('c', v, line);
    return p + v.length;
  }
}

// HTML-like markup: comments, tags with quoted attribute values, and <script>/<style> bodies
// handed to the JS/CSS lexers. Text between tags is code (it is what the page shows).
function tokenizeHtml(text) {
  const out = [];
  const n = text.length;
  let i = 0;
  let line = 1;
  const count = (s) => {
    let c = 0;
    for (let p = s.indexOf('\n'); p !== -1; p = s.indexOf('\n', p + 1)) c++;
    return c;
  };
  const words = (s, k = 'c') => {
    const re = /[A-Za-z_$\u00C0-\uFFFF][\w$:.\-\u00C0-\uFFFF]*|\d[\w.]*|\S/g;
    let m;
    let last = 0;
    while ((m = re.exec(s)) !== null) {
      line += count(s.slice(last, m.index));
      last = m.index;
      out.push({ k, v: m[0], line });
    }
    line += count(s.slice(last));
  };
  while (i < n) {
    if (text.startsWith('<!--', i)) {
      const e = text.indexOf('-->', i + 4);
      const end = e === -1 ? n : e + 3;
      const v = text.slice(i, end);
      out.push({ k: 'm', v, line });
      line += count(v);
      i = end;
      continue;
    }
    if (text[i] === '<' && /[A-Za-z\/!?]/.test(text[i + 1] || '')) {
      // a tag: read to '>' honouring quoted attribute values
      let j = i + 1;
      const parts = [];
      let segStart = i;
      while (j < n && text[j] !== '>') {
        if (text[j] === '"' || text[j] === "'") {
          const q = text[j];
          const e = text.indexOf(q, j + 1);
          const end = e === -1 ? n : e + 1;
          parts.push(['c', text.slice(segStart, j)]);
          parts.push(['s', text.slice(j, end)]);
          j = end;
          segStart = j;
          continue;
        }
        j++;
      }
      const tagEnd = Math.min(n, j + 1);
      parts.push(['c', text.slice(segStart, tagEnd)]);
      for (const [k, v] of parts) {
        if (k === 's') {
          out.push({ k: 's', v, line });
          line += count(v);
        } else {
          words(v);
        }
      }
      const tagText = text.slice(i, tagEnd);
      i = tagEnd;
      const raw = /^<(script|style)\b/i.exec(tagText);
      if (raw && !/\/>$/.test(tagText)) {
        const closeRe = new RegExp(`</${raw[1]}\\s*>`, 'ig');
        closeRe.lastIndex = i;
        const cm = closeRe.exec(text);
        const bodyEnd = cm ? cm.index : n;
        const body = text.slice(i, bodyEnd);
        const lang = /\blang\s*=\s*["']?(\w+)/i.exec(tagText);
        const fam = raw[1].toLowerCase() === 'style'
          ? (lang && /^(scss|sass|less|stylus)$/i.test(lang[1]) ? 'scss' : 'css')
          : (lang && /^(json)$/i.test(lang[1]) ? 'json' : 'js');
        const typeAttr = /\btype\s*=\s*["']?([\w/+.-]+)/i.exec(tagText);
        const isData = raw[1].toLowerCase() === 'script' && typeAttr && !/(java|ecma)script|module|babel|jsx|typescript/i.test(typeAttr[1]);
        if (isData) {
          if (body) {
            out.push({ k: 's', v: body, line });
            line += count(body);
          }
        } else {
          for (const t of tokenize(body, fam)) out.push({ ...t, line: t.line + line - 1, endLine: t.endLine ? t.endLine + line - 1 : undefined });
          line += count(body);
        }
        i = bodyEnd;
      }
      continue;
    }
    // text up to the next tag or comment
    let j = text.indexOf('<', i + 1);
    if (j === -1) j = n;
    words(text.slice(i, j));
    i = j;
  }
  return out;
}

// Python: a string literal that is a whole statement (a docstring or a bare string) does nothing,
// so treat it as a comment.
function markDocstrings(tokens) {
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.k !== 's' || !t.first || t.depth !== 0 || t.cont) continue;
    const prev = tokens[k - 1];
    if (prev && prev.k !== 'n' && prev.k !== 'm') continue;
    // the next code token must be on a later line
    let next = null;
    for (let j = k + 1; j < tokens.length; j++) {
      if (tokens[j].k === 'c' || tokens[j].k === 's') {
        next = tokens[j];
        break;
      }
    }
    if (next && next.line <= (t.endLine || t.line)) continue;
    t.k = 'm';
  }
}

/** Language family + indentation flag for a path, or null when the file is not code we can lex. */
export function lexInfo(path) {
  const fam = familyOf(path);
  if (!fam) return null;
  return { family: fam, indent: isIndentSensitive(path) };
}

export function tokenizeFile(path, text) {
  const info = lexInfo(path) || { family: 'plain', indent: false };
  return tokenize(text, info.family, { indent: info.indent });
}
