// truecommit: check that a commit does what its message says.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze } from './analyze.js';
import { parseMessage, cleanMessage } from './message.js';
import { RULES, SEVERITY_ORDER } from './rules.js';
import { createMatcher } from './paths.js';
import * as git from './git.js';

export { analyze, parseMessage, cleanMessage, RULES, SEVERITY_ORDER };
export { classifyPath } from './paths.js';
export { tokenize, tokenizeFile } from './lexer.js';

export const CONFIG_FILE_NAME = '.truecommit.json';
const CONFIG_KEYS = new Set(['$schema', 'failOn', 'exclude', 'rules', 'paths']);
const PATH_KEYS = new Set(['docs', 'tests', 'ci']);
const LEVELS = new Set(['none', 'low', 'medium', 'high']);
const RULE_SETTINGS = new Set(['off', 'low', 'medium', 'high']);

const isGlobList = (v) => Array.isArray(v) && v.every((p) => typeof p === 'string' && p.trim() !== '');

export function normalizeConfig(raw, source = 'config') {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${source}: expected a JSON object.`);
  for (const k of Object.keys(raw)) {
    if (!CONFIG_KEYS.has(k)) throw new Error(`${source}: unknown key "${k}". Allowed keys: failOn, exclude, rules, paths.`);
  }
  const out = {};
  if (raw.failOn !== undefined) {
    if (!LEVELS.has(raw.failOn)) throw new Error(`${source}: "failOn" must be one of high, medium, low, none.`);
    out.failOn = raw.failOn;
  }
  if (raw.exclude !== undefined) {
    if (!isGlobList(raw.exclude)) throw new Error(`${source}: "exclude" must be an array of non-empty glob strings.`);
    out.exclude = raw.exclude.slice();
  }
  if (raw.rules !== undefined) {
    if (!raw.rules || typeof raw.rules !== 'object' || Array.isArray(raw.rules)) throw new Error(`${source}: "rules" must be an object such as { "TC013": "off" }.`);
    out.rules = Object.create(null);
    for (const [id, v] of Object.entries(raw.rules)) {
      if (!Object.hasOwn(RULES, id)) throw new Error(`${source}: unknown rule "${id}". Run "truecommit --list-rules" to see rule IDs.`);
      if (!RULE_SETTINGS.has(v)) throw new Error(`${source}: rule ${id} must be "off", "low", "medium" or "high".`);
      out.rules[id] = v;
    }
  }
  if (raw.paths !== undefined) {
    if (!raw.paths || typeof raw.paths !== 'object' || Array.isArray(raw.paths)) throw new Error(`${source}: "paths" must be an object with docs, tests and/or ci glob lists.`);
    out.paths = {};
    for (const [k, v] of Object.entries(raw.paths)) {
      if (!PATH_KEYS.has(k)) throw new Error(`${source}: unknown key "paths.${k}". Allowed: docs, tests, ci.`);
      if (!isGlobList(v)) throw new Error(`${source}: "paths.${k}" must be an array of non-empty glob strings.`);
      out.paths[k] = v.slice();
    }
  }
  return out;
}

export function loadConfigFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new Error(`Cannot read config file ${path}: ${err.code || err.message}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (err) {
    throw new Error(`Config file ${path} is not valid JSON: ${err.message}`);
  }
  return normalizeConfig(parsed, path);
}

/** Turn a normalized config into the options analyze() takes. */
export function analysisOptions(config = {}) {
  const paths = config.paths || {};
  return {
    rules: config.rules || null,
    exclude: createMatcher(config.exclude),
    paths: {
      docs: createMatcher(paths.docs),
      tests: createMatcher(paths.tests),
      ci: createMatcher(paths.ci)
    }
  };
}

function withRevert(cwd, parsed, sha, parent, opts) {
  if (!parsed.revertOf) return opts;
  return { ...opts, revert: git.checkRevert(cwd, sha, parent, parsed.revertOf) };
}

/** Check one commit. */
export function checkCommit(cwd, rev, { config = {}, message = null } = {}) {
  const sha = git.resolveCommit(cwd, rev);
  const info = git.commitInfo(cwd, sha);
  const parsed = parseMessage(message ?? info.message);
  const base = { id: info.id, author: info.author, date: info.date, subject: parsed.subject, message: parsed.message };
  if (info.parents.length > 1 && message === null) {
    return { ...base, skipped: 'merge commit', claims: [], findings: [], files: [], verdict: 'skipped' };
  }
  const parent = info.parents[0] || null;
  const changes = git.commitChanges(cwd, sha, parent);
  const opts = withRevert(cwd, parsed, sha, parent, analysisOptions(config));
  return { ...base, ...analyze(parsed, changes, opts) };
}

/** Check every commit in a range such as origin/main..HEAD (merge commits are skipped). */
export function checkRange(cwd, range, { config = {} } = {}) {
  const commits = git.listRange(cwd, range);
  return commits.map((c) => checkCommit(cwd, c.id, { config }));
}

/** Check the combined change of a range against one message (a pull request title or squash message). */
export function checkSquash(cwd, range, message, { config = {} } = {}) {
  const m = /^(.+?)(\.\.\.?)(.+)$/.exec(range);
  if (!m) throw new git.GitError(`Expected a range like base..head, got: ${range}`);
  const baseRev = git.resolveCommit(cwd, m[1]);
  const headRev = git.resolveCommit(cwd, m[3]);
  const from = git.mergeBase(cwd, baseRev, headRev) || baseRev;
  const parsed = parseMessage(message);
  const changes = git.treeChanges(cwd, from, headRev);
  const opts = analysisOptions(config);
  return { id: null, label: 'combined', range, subject: parsed.subject, message: parsed.message, ...analyze(parsed, changes, opts) };
}

/** Check staged changes against a message (for commit-msg hooks). */
export function checkStaged(cwd, message, { config = {} } = {}) {
  const parsed = parseMessage(message);
  const changes = git.stagedChanges(cwd);
  return { id: null, label: 'staged', subject: parsed.subject, message: parsed.message, ...analyze(parsed, changes, analysisOptions(config)) };
}

/** Load .truecommit.json as it is in a given commit (for pull requests: the base branch). */
export function loadConfigAt(cwd, rev) {
  const text = git.showFile(cwd, rev, CONFIG_FILE_NAME);
  if (text === null) return {};
  let parsed;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch (err) {
    throw new Error(`${CONFIG_FILE_NAME} at ${rev.slice(0, 12)} is not valid JSON: ${err.message}`);
  }
  return normalizeConfig(parsed, `${CONFIG_FILE_NAME} at ${rev.slice(0, 12)}`);
}

export function loadRepoConfig(cwd) {
  const root = git.repoRoot(cwd);
  return loadConfigFile(join(root, CONFIG_FILE_NAME));
}

export { git };
