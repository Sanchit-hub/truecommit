// Read a commit message and work out what it claims the commit does.

const CONVENTIONAL_RE = /^([A-Za-z]+)(?:\(([^)\r\n]*)\))?(!)?:[ \t]*(.*)$/;

// Conventional Commit type -> claim kind.
const TYPE_CLAIMS = {
  docs: 'docs',
  doc: 'docs',
  style: 'style',
  format: 'style',
  test: 'test',
  tests: 'test',
  ci: 'ci',
  build: 'build',
  deps: 'deps',
  release: 'version',
  revert: 'revert',
  refactor: 'refactor',
  typo: 'typo'
};
const KNOWN_TYPES = new Set(['feat', 'feature', 'fix', 'bugfix', 'hotfix', 'chore', 'security', 'wip', 'init', 'merge', ...Object.keys(TYPE_CLAIMS)]);

export const CLAIM_LABELS = {
  docs: 'documentation only',
  style: 'formatting only',
  typo: 'a typo fix',
  test: 'tests only',
  ci: 'CI configuration only',
  build: 'build or dependency changes only',
  deps: 'a dependency update',
  version: 'a version bump',
  revert: 'a revert',
  refactor: 'a refactor (no behaviour change)',
  nocode: 'no code changes'
};

const VERSION_RE = /\bv?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)\b/;
const KNOWN_FILE_NAMES = /^(readme|changelog|license|licence|contributing|code_of_conduct|security|authors|makefile|dockerfile|codeowners|notice|copying|history)$/i;
const FILE_EXTS = new Set([
  'md', 'mdx', 'rst', 'txt', 'adoc', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'mts', 'cts', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift',
  'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'json', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'sh', 'bash', 'zsh', 'css', 'scss',
  'less', 'html', 'htm', 'vue', 'svelte', 'sql', 'lua', 'xml', 'gradle', 'lock', 'env', 'dart', 'scala', 'ex', 'exs', 'pl', 'r',
  'jl', 'nim', 'zig', 'tf', 'proto', 'graphql', 'svg', 'png', 'jpg', 'gif', 'ipynb'
]);
const VAGUE_RE = /^(update[ds]?|updating|changes?|changed|fix(e[sd])?|fixing|wip|tmp|temp|stuff|misc|minor|tweaks?|cleanup|clean up|more|again|test(ing)?|asdf+|foo|bar|work|done|save|commit|edits?|edited|progress|\.+|-+|ok|oops|small (fix|change)s?|minor (fix|change|update)s?|some (fix|change)s?|refactor|improvements?|updates?)$/i;

function firstLine(msg) {
  const i = msg.indexOf('\n');
  return (i === -1 ? msg : msg.slice(0, i)).trim();
}

/** Remove git comment lines and everything after a scissors line, like `git commit --cleanup=strip`. */
export function cleanMessage(raw) {
  const lines = String(raw).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (const l of lines) {
    if (/^# -+ >8 -+$/.test(l)) break;
    if (l.startsWith('#')) continue;
    out.push(l);
  }
  return out.join('\n').replace(/^\s*\n+/, '').replace(/\s+$/, '');
}

function mentionedFiles(text) {
  const found = new Set();
  const re = /(?:^|[\s`'"(\[,:])((?:\.{0,2}\/)?(?:[\w@.-]+\/)*[\w@-][\w@.-]*?(?:\.([A-Za-z][A-Za-z0-9]{0,7}))?)(?=$|[\s`'"),\].:;!?])/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    let token = m[1].replace(/^\.\//, '');
    const ext = (m[2] || '').toLowerCase();
    const base = token.split('/').pop();
    if (ext && FILE_EXTS.has(ext) && !/^\d+(\.\d+)+$/.test(token)) {
      found.add(token);
    } else if (!ext && KNOWN_FILE_NAMES.test(base) && /^[A-Z]/.test(base)) {
      found.add(token);
    } else if (!ext && token.includes('/') && /^[\w.-]+(\/[\w.-]+)+$/.test(token) && !/^\d/.test(token) && !token.includes('//')) {
      // a path such as src/parser or docs/guide
      found.add(token.replace(/\/$/, ''));
    }
  }
  return [...found];
}

/**
 * Parse a commit message.
 * Returns { subject, body, type, scope, breaking, claims: [{ kind, explicit, source }], mentions, version,
 *           depName, depTo, revertOf, vague }
 */
export function parseMessage(raw) {
  const message = cleanMessage(raw);
  const subject = firstLine(message);
  const body = message.slice(subject.length).trim();
  const result = {
    message,
    subject,
    body,
    type: null,
    scope: null,
    breaking: false,
    claims: [],
    mentions: [],
    version: null,
    depName: null,
    depFrom: null,
    depTo: null,
    revertOf: null,
    merge: false,
    vague: false
  };
  const add = (kind, explicit, source) => {
    if (!result.claims.some((c) => c.kind === kind)) result.claims.push({ kind, explicit, source });
  };

  let text = subject;
  const cm = CONVENTIONAL_RE.exec(subject);
  if (cm && KNOWN_TYPES.has(cm[1].toLowerCase())) {
    result.type = cm[1].toLowerCase();
    result.scope = cm[2] ? cm[2].trim() : null;
    result.breaking = !!cm[3] || /^BREAKING[ -]CHANGE:/m.test(body);
    text = cm[4].trim();
    const kind = TYPE_CLAIMS[result.type];
    if (kind) add(kind, true, `${cm[1]}:`);
    const scope = (result.scope || '').toLowerCase();
    if ((result.type === 'chore' || result.type === 'build' || result.type === 'fix') && /^(deps|deps-dev|dependencies|dev-deps|npm|yarn|pnpm|pip|cargo|bundler|gomod)$/.test(scope)) {
      add('deps', true, `${cm[1]}(${result.scope}):`);
    }
    if (result.type === 'chore' && /^(release|version|bump)$/.test(scope)) add('version', true, `${cm[1]}(${result.scope}):`);
    if (result.type === 'chore' && /^(docs?|readme)$/.test(scope)) add('docs', true, `${cm[1]}(${result.scope}):`);
    if (result.type === 'chore' && /^(ci|workflows?|actions)$/.test(scope)) add('ci', true, `${cm[1]}(${result.scope}):`);
    if (result.type === 'chore' && /^(format|formatting|fmt|style|prettier)$/.test(scope)) add('style', true, `${cm[1]}(${result.scope}):`);
    if (result.type === 'merge') result.merge = true;
  } else if (/^(\p{Extended_Pictographic}|:[a-z0-9_+-]+:)/u.test(subject)) {
    // gitmoji: a few unambiguous ones
    const g = subject;
    if (/^(📝|:memo:)/u.test(g)) add('docs', true, 'gitmoji 📝');
    else if (/^(🎨|:art:)/u.test(g)) add('style', true, 'gitmoji 🎨');
    else if (/^(✏\uFE0F|✏|:pencil2:)/u.test(g)) add('typo', true, 'gitmoji ✏\uFE0F');
    else if (/^(✅|:white_check_mark:)/u.test(g)) add('test', true, 'gitmoji ✅');
    else if (/^(👷|💚|:construction_worker:|:green_heart:)/u.test(g)) add('ci', true, 'gitmoji 👷');
    else if (/^(🔖|:bookmark:)/u.test(g)) add('version', true, 'gitmoji 🔖');
    else if (/^(⬆\uFE0F|⬆|⬇\uFE0F|⬇|:arrow_up:|:arrow_down:)/u.test(g)) add('deps', true, 'gitmoji ⬆\uFE0F');
    else if (/^(⏪|:rewind:)/u.test(g)) add('revert', true, 'gitmoji ⏪');
    text = g.replace(/^(\p{Extended_Pictographic}\uFE0F?|:[a-z0-9_+-]+:)\s*/u, '');
  }

  // Merges and reverts written by git itself.
  if (/^Merge (branch|pull request|remote-tracking branch|tag|commit) /.test(subject) || /^Merge [0-9a-f]{7,40} into /.test(subject)) {
    result.merge = true;
  }
  const rv = /This reverts commit ([0-9a-f]{7,64})/.exec(message);
  if (rv) result.revertOf = rv[1];
  if (/^Revert "/.test(subject) || /^revert\b/i.test(subject) || rv) add('revert', !!rv || /^Revert "/.test(subject), rv ? 'This reverts commit' : 'Revert');

  // Keyword claims from the subject (weaker than an explicit type). A subject that lists several
  // changes ("rewrite docs, clean up typing") makes no narrow claim about the whole commit.
  const t = text;
  const multi = /,|;|\s(and|&|\+|plus|also)\s/i.test(t);
  const behaviourType = ['feat', 'feature', 'fix', 'bugfix', 'hotfix', 'perf', 'refactor', 'security'].includes(result.type);
  if (/\btypos?\b|\bspelling\b|\bmis-?spell(ed|ing|ings)?\b|\bgrammar\b/i.test(t)) { if (!multi) add('typo', false, 'mentions typo'); }
  if (/^(re-?format(ted|ting)?|format(ted|ting)?( code| files| sources?| with \w+)?|run (prettier|black|gofmt|rustfmt|clang-format|ruff format|cargo fmt|go fmt)|apply (prettier|black|gofmt|rustfmt|clang-format|formatting)|fix (whitespace|indentation|formatting|lint( errors| warnings)?)|whitespace( only| fixes?)?|indentation( only)?|lint( only| fixes)?|prettier)\b/i.test(t)) {
    if (!multi && !behaviourType) add('style', false, 'describes formatting');
  }
  if (/^(update|fix|add|improve|clarify|edit|correct|expand|tweak|rewrite|polish|reword|document|write)\s+(the\s+|a\s+|some\s+|more\s+)?(readme|docs|documentation|comments?|docstrings?|changelog|contributing( guide)?|license|code comments|jsdoc|javadoc)\b(?!\s+(build|generator|script|site|config|deploy|workflow|command|tool|link checker))/i.test(t) ||
      /^(readme|docs|documentation)\b(?!\s+(build|generator|script|site|config|deploy|workflow))/i.test(t) ||
      /\b(docs?|documentation|comments?) only\b/i.test(t) || /^\[(docs?|skip ci)\]/i.test(t)) {
    if (!multi && !behaviourType) add('docs', false, 'describes documentation');
  }
  // "No code changes" counts in the subject, or as a line of its own in the body. Mentioned inside a
  // longer sentence ("adds checks for docs-only commits") it describes something else.
  const NOCODE = /\bno (code|source|functional) changes?\b|\bcomments? only\b|\bdocs? only\b|\bonly (comments|docs|documentation)\b/i;
  const NOCODE_LINE = /^\s*(?:[-*]\s*)?(?:this (?:commit|change|pr) (?:has|makes|contains) )?(?:no (?:code|source|functional) changes?|(?:docs?|documentation|comments?) only(?: changes?)?|only (?:comments|docs|documentation)(?: changed?)?)(?: in this (?:commit|change|pr))?[.!]?\s*$/im;
  if ((!behaviourType && !multi && NOCODE.test(t)) || NOCODE_LINE.test(body)) add('nocode', false, 'says no code changes');
  if (/^(add|update|fix|improve|expand|extend|increase|refactor|rename|cleanup|clean up)\s+(the\s+|more\s+|missing\s+|some\s+)?(unit\s+|integration\s+|e2e\s+|end-to-end\s+|regression\s+|snapshot\s+)?(tests?|specs?|test cases?|test coverage|snapshots?)\b(?!\s+(runner|command|script|framework|harness)\b)/i.test(t) || /\btests? only\b/i.test(t)) {
    if (!multi && !behaviourType) add('test', false, 'describes tests');
  }
  if (!multi && !behaviourType && /^(update|fix|add|tweak|bump)\s+(the\s+)?(ci|ci config(uration)?|workflows?|github actions?( workflows?)?|pipelines?|travis|circleci|gitlab ci)\b/i.test(t)) add('ci', false, 'describes CI');

  // Dependency bumps (Dependabot, Renovate and people).
  let dm = /^(?:bump|update|upgrade|downgrade)\s+(?:dependency\s+|dep\s+|module\s+|package\s+)?(@?[\w.-]+(?:\/[\w.-]+)*)\s+(?:from\s+v?([\w.+-]+)\s+)?to\s+v?([\w.+-]+)/i.exec(t);
  if (dm && !behaviourType && !/^(the|version|deps|dependencies|all|packages?)$/i.test(dm[1])) {
    result.depName = dm[1];
    result.depFrom = dm[2] || null;
    result.depTo = dm[3].replace(/[.,;]$/, '');
    add('deps', !!dm[2], dm[2] ? `"${dm[0].split(/\s+/)[0]} ... from ... to"` : 'describes a dependency update');
  } else if (!behaviourType && /^(bump|update|upgrade|refresh|regenerate)\s+(all\s+|the\s+)?([\w.-]+[ -])?(dependencies|deps|packages|requirements|lock ?file|package-lock(\.json)?|yarn\.lock|lockfiles?)\b/i.test(t) || /^bump the [\w-]+ group\b/i.test(t)) {
    add('deps', false, 'describes a dependency update');
  }

  // Version bumps and releases.
  const vm = VERSION_RE.exec(subject);
  if (/^(bump(ed)? (the )?version|version bump|prepare (for )?release|cut (a )?release)\b/i.test(t) || /^(release|releasing|publish|tag)\s+(version\s+)?v?\d+\.\d+/i.test(t) || /^v?\d+\.\d+\.\d+(-[\w.]+)?$/.test(t) || (result.claims.some((c) => c.kind === 'version'))) {
    add('version', !!result.claims.find((c) => c.kind === 'version' && c.explicit), 'describes a release');
    if (vm) result.version = vm[1];
  }

  result.mentions = mentionedFiles(subject);
  const bare = text.replace(/[\s.!]+$/, '').trim();
  result.vague = message.trim() === '' || ((bare === '' || VAGUE_RE.test(bare)) && body.length < 20);
  return result;
}

export function claimLabel(kind) {
  return CLAIM_LABELS[kind] || kind;
}
