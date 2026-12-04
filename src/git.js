// Everything that talks to git. Uses only plumbing commands with fixed argument lists (no shell).

import { spawnSync } from 'node:child_process';

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const MAX_BLOB = 2 * 1024 * 1024;
const MAX_BUFFER = 1024 * 1024 * 1024;

export class GitError extends Error {}

function git(cwd, args, { input, allowFail = false, encoding = 'utf8' } = {}) {
  const res = spawnSync('git', ['-c', 'core.quotepath=off', '-c', 'diff.noprefix=false', ...args], {
    cwd,
    input: input === undefined ? undefined : Buffer.from(input, "utf8"),
    encoding: encoding === 'buffer' ? 'buffer' : 'utf8',
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_PAGER: 'cat', LC_ALL: 'C' }
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') throw new GitError('git is not installed or not on PATH.');
    throw new GitError(`git ${args[0]} failed: ${res.error.message}`);
  }
  if (res.status !== 0) {
    if (allowFail) return null;
    const err = (encoding === 'buffer' ? res.stderr.toString('utf8') : res.stderr).trim();
    throw new GitError(err || `git ${args[0]} exited with code ${res.status}`);
  }
  return res.stdout;
}

export function repoRoot(cwd) {
  const out = git(cwd, ['rev-parse', '--show-toplevel'], { allowFail: true });
  if (out === null) throw new GitError('Not inside a git repository.');
  return out.trim();
}

export function resolveCommit(cwd, rev) {
  const out = git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${rev}^{commit}`], { allowFail: true });
  if (out === null) throw new GitError(`Unknown commit: ${rev}`);
  return out.trim();
}

export function commitExists(cwd, sha) {
  return git(cwd, ['cat-file', '-e', `${sha}^{commit}`], { allowFail: true }) !== null;
}

/** List commits in a range such as main..HEAD, oldest first. Returns [{ id, parents }]. */
export function listRange(cwd, range) {
  if (range.startsWith('-')) throw new GitError(`Invalid range: ${range}`);
  const out = git(cwd, ['rev-list', '--reverse', '--parents', range, '--']);
  return out.split('\n').filter(Boolean).map((l) => {
    const [id, ...parents] = l.split(' ');
    return { id, parents };
  });
}

export function commitInfo(cwd, sha) {
  const out = git(cwd, ['show', '-s', '--format=%H%x00%P%x00%an%x00%aI%x00%B', sha]);
  const [id, parents, author, date, ...rest] = out.split('\0');
  return { id, parents: parents.split(' ').filter(Boolean), author, date, message: rest.join('\0').replace(/\n$/, '') };
}

export function mergeBase(cwd, a, b) {
  const out = git(cwd, ['merge-base', a, b], { allowFail: true });
  return out ? out.trim() : null;
}

function parseRaw(out) {
  // :oldmode newmode oldsha newsha status\0path\0[path2\0]
  const parts = out.split('\0');
  const entries = [];
  let i = 0;
  while (i < parts.length) {
    const head = parts[i];
    if (!head || !head.startsWith(':')) {
      i++;
      continue;
    }
    const [oldMode, newMode, oldSha, newSha, statusField] = head.slice(1).split(' ');
    const status = statusField[0];
    const score = statusField.length > 1 ? Number(statusField.slice(1)) : null;
    let path = parts[i + 1];
    let oldPath = path;
    i += 2;
    if (status === 'R' || status === 'C') {
      oldPath = path;
      path = parts[i];
      i++;
    }
    entries.push({ oldMode, newMode, oldSha, newSha, status, score, path, oldPath });
  }
  return entries;
}

const ZERO = /^0+$/;

/** Read blobs by sha. Returns Map sha -> { size, buffer|null } (buffer null when larger than MAX_BLOB). */
function readBlobs(cwd, shas) {
  const result = new Map();
  const want = [...new Set(shas.filter((s) => s && !ZERO.test(s)))];
  if (want.length === 0) return result;
  const check = git(cwd, ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], { input: `${want.join('\n')}\n` });
  const small = [];
  for (const line of check.split('\n')) {
    const [sha, type, size] = line.split(' ');
    if (!sha || type !== 'blob') continue;
    const n = Number(size);
    if (n > MAX_BLOB) result.set(sha, { size: n, buffer: null });
    else small.push(sha);
  }
  if (small.length) {
    const buf = git(cwd, ['cat-file', '--batch'], { input: `${small.join('\n')}\n`, encoding: 'buffer' });
    let pos = 0;
    while (pos < buf.length) {
      const nl = buf.indexOf(0x0a, pos);
      if (nl === -1) break;
      const header = buf.slice(pos, nl).toString('utf8');
      const [sha, type, size] = header.split(' ');
      if (type === 'missing') {
        pos = nl + 1;
        continue;
      }
      const n = Number(size);
      const start = nl + 1;
      result.set(sha, { size: n, buffer: buf.slice(start, start + n) });
      pos = start + n + 1;
    }
  }
  return result;
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

function decode(buf) {
  let s = buf.toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  return s.replace(/\r\n/g, '\n');
}

function toChanges(cwd, entries) {
  const shas = [];
  for (const e of entries) {
    // Submodules (160000) point at commits, not blobs.
    if (e.oldMode !== '160000') shas.push(e.oldSha);
    if (e.newMode !== '160000') shas.push(e.newSha);
  }
  const blobs = readBlobs(cwd, shas);
  return entries.map((e) => {
    const c = { path: e.path, oldPath: e.oldPath, status: e.status, score: e.score, oldMode: e.oldMode, newMode: e.newMode, before: null, after: null };
    const load = (sha, mode, side) => {
      if (ZERO.test(sha) || mode === '000000') return;
      if (mode === '160000') {
        c[side] = `Subproject commit ${sha}\n`;
        return;
      }
      const blob = blobs.get(sha);
      if (!blob) return;
      if (!blob.buffer) {
        c[`${side}Large`] = true;
        return;
      }
      if (isBinary(blob.buffer)) {
        c[`${side}Binary`] = true;
        return;
      }
      c[side] = decode(blob.buffer);
    };
    load(e.oldSha, e.oldMode, 'before');
    load(e.newSha, e.newMode, 'after');
    if (e.status === 'A') c.before = null;
    if (e.status === 'D') c.after = null;
    return c;
  });
}

/** The changes a commit makes relative to its first parent (or to nothing, for a root commit). */
export function commitChanges(cwd, sha, parent) {
  const args = parent
    ? ['diff-tree', '-r', '-M', '--no-commit-id', '-z', '--raw', '--no-abbrev', parent, sha]
    : ['diff-tree', '-r', '--root', '--no-commit-id', '-z', '--raw', '--no-abbrev', sha];
  return toChanges(cwd, parseRaw(git(cwd, args)));
}

/** Changes between two trees or commits (used for squash checks). */
export function treeChanges(cwd, from, to) {
  return toChanges(cwd, parseRaw(git(cwd, ['diff-tree', '-r', '-M', '-z', '--raw', '--no-abbrev', from || EMPTY_TREE, to])));
}

/** Staged changes (index vs HEAD), for commit-msg hooks. */
export function stagedChanges(cwd) {
  const head = git(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], { allowFail: true });
  const base = head ? head.trim() : EMPTY_TREE;
  return toChanges(cwd, parseRaw(git(cwd, ['diff-index', '--cached', '-r', '-M', '-z', '--raw', '--no-abbrev', base])));
}

function patchId(cwd, diffArgs) {
  const diff = git(cwd, ['diff', '--no-color', '--no-ext-diff', '--full-index', '--binary', ...diffArgs]);
  if (!diff.trim()) return '';
  const out = git(cwd, ['patch-id', '--stable'], { input: diff });
  return out.split(' ')[0] || '';
}

function nameSet(cwd, a, b) {
  const out = git(cwd, ['diff', '--name-only', '-z', '--no-renames', a, b]);
  return new Set(out.split('\0').filter(Boolean));
}

/**
 * Check whether `sha` (with first parent `parent`) is an exact revert of `target`.
 * Returns { target, found, exact, extraFiles, missingFiles }.
 */
export function checkRevert(cwd, sha, parent, target) {
  if (!commitExists(cwd, target)) return { target, found: false };
  const full = resolveCommit(cwd, target);
  const tinfo = commitInfo(cwd, full);
  const tparent = tinfo.parents[0] || EMPTY_TREE;
  const base = parent || EMPTY_TREE;
  const exact = patchId(cwd, [full, tparent]) === patchId(cwd, [base, sha]);
  if (exact) return { target: full, found: true, exact: true };
  const mine = nameSet(cwd, base, sha);
  const theirs = nameSet(cwd, tparent, full);
  return {
    target: full,
    found: true,
    exact: false,
    extraFiles: [...mine].filter((f) => !theirs.has(f)),
    missingFiles: [...theirs].filter((f) => !mine.has(f))
  };
}

export function gitPath(cwd, name) {
  const out = git(cwd, ['rev-parse', '--git-path', name]);
  return out.trim();
}


/** Read a file as it is in a commit, or null if it does not exist there. */
export function showFile(cwd, rev, path) {
  const out = git(cwd, ['cat-file', 'blob', `${rev}:${path}`], { allowFail: true });
  return out === null ? null : out;
}

export { EMPTY_TREE };
