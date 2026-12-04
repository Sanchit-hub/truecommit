#!/usr/bin/env node
// truecommit command-line interface.

import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, isAbsolute } from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  checkCommit, checkRange, checkSquash, checkStaged, loadConfigFile, loadConfigAt, normalizeConfig, CONFIG_FILE_NAME, RULES, git
} from '../src/index.js';
import { cleanMessage } from '../src/message.js';
import { formatText, formatJson, formatMarkdown, formatGithub, failed, safe } from '../src/format.js';

const pkg = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
const VERSION = pkg.version;
const RULES_URL = 'https://github.com/Sanchit-hub/truecommit/blob/main/docs/rules.md';

const HELP = `truecommit ${VERSION}: check that each commit does what its message says.

Usage:
  truecommit                          check the last commit (HEAD)
  truecommit <commit>                 check one commit
  truecommit <base>..<head>           check every commit in a range
  truecommit --squash "<message>" <base>..<head>
                                      check the whole range against one message
                                      (a pull request title or squash-merge message)
  truecommit -m "<message>"           check staged changes against a message
  truecommit --message-file <file>    the same, reading the message from a file
                                      (this is what the commit-msg hook runs)
  truecommit --github                 in GitHub Actions: check the pull request or push

Options:
  --fail-on <level>     Exit 1 on a finding at or above: high (default), medium, low, none
  --format <format>     text (default), json, markdown, or github (Actions annotations)
  --config <file>       Use this config file instead of ${CONFIG_FILE_NAME}
  --no-config           Ignore ${CONFIG_FILE_NAME}
  --exclude <glob>      Ignore matching files (repeatable)
  --disable <ids>       Turn rules off for this run, e.g. --disable TC013,TC017
  --pr-title            With --github: also check the pull request title against the whole change
  -q, --quiet           Only show commits with findings
  --verbose             Also show each changed file and how it was classified
  --color, --no-color   Force colours on or off (default: on for terminals; NO_COLOR is honoured)
  -C <dir>              Run as if started in <dir>
  --install-hook        Add a commit-msg hook to this repository
  --list-rules          List the checks
  --explain <id>        Explain one check, e.g. --explain TC001
  -h, --help            Show this help
  -v, --version         Show the version

Exit codes: 0 passed, 1 a finding at or above --fail-on, 2 usage or git error.
Docs: https://github.com/Sanchit-hub/truecommit#readme
`;

const HOOK = `#!/bin/sh
# truecommit: check that this commit does what its message says.
# Installed by "truecommit --install-hook". Delete this file to turn the check off.
if [ -x ./node_modules/.bin/truecommit ]; then
  exec ./node_modules/.bin/truecommit --message-file "$1"
elif command -v truecommit >/dev/null 2>&1; then
  exec truecommit --message-file "$1"
else
  echo "truecommit: not installed here, so this commit was not checked (npm i -D truecommit)." >&2
fi
`;

class UsageError extends Error {}

function parseArgs(argv) {
  const o = {
    target: null, failOn: null, format: 'text', config: null, noConfig: false, exclude: [], disable: [],
    message: null, messageFile: null, squash: null, github: false, prTitle: false, quiet: false, verbose: false,
    color: null, cwd: null, installHook: false, listRules: false, explain: null, help: false, version: false
  };
  const need = (i, flag) => {
    if (i + 1 >= argv.length) throw new UsageError(`${flag} needs a value.`);
    return argv[i + 1];
  };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const flag = eq > 0 ? a.slice(0, eq) : a;
    const inline = eq > 0 ? a.slice(eq + 1) : undefined;
    const val = () => {
      if (inline !== undefined) return inline;
      const v = need(i, flag);
      i++;
      return v;
    };
    switch (flag) {
      case '-h': case '--help': o.help = true; break;
      case '-v': case '--version': o.version = true; break;
      case '--fail-on': o.failOn = val(); break;
      case '--format': o.format = val(); break;
      case '--config': o.config = val(); break;
      case '--no-config': o.noConfig = true; break;
      case '--exclude': o.exclude.push(val()); break;
      case '--disable': o.disable.push(...val().split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)); break;
      case '-m': case '--message': o.message = val(); break;
      case '--message-file': o.messageFile = val(); break;
      case '--squash': o.squash = val(); break;
      case '--github': o.github = true; break;
      case '--pr-title': o.prTitle = true; break;
      case '-q': case '--quiet': o.quiet = true; break;
      case '--verbose': o.verbose = true; break;
      case '--color': o.color = true; break;
      case '--no-color': o.color = false; break;
      case '-C': o.cwd = val(); break;
      case '--install-hook': o.installHook = true; break;
      case '--list-rules': o.listRules = true; break;
      case '--explain': o.explain = val().toUpperCase(); break;
      case '--': positional.push(...argv.slice(i + 1)); i = argv.length; break;
      default:
        if (a.startsWith('-') && a !== '-') throw new UsageError(`Unknown option: ${a}. Run "truecommit --help".`);
        positional.push(a);
    }
  }
  if (positional.length > 1) throw new UsageError('Give one commit or one range, e.g. "truecommit main..HEAD".');
  o.target = positional[0] ?? null;
  if (o.failOn !== null && !['high', 'medium', 'low', 'none'].includes(o.failOn)) throw new UsageError(`Invalid --fail-on value: ${o.failOn}. Expected high, medium, low or none.`);
  if (!['text', 'json', 'markdown', 'github'].includes(o.format)) throw new UsageError(`Invalid --format value: ${o.format}. Expected text, json, markdown or github.`);
  for (const id of o.disable) if (!Object.hasOwn(RULES, id)) throw new UsageError(`Unknown rule "${id}" in --disable. Run "truecommit --list-rules".`);
  if (o.message !== null && o.messageFile !== null) throw new UsageError('Use either --message or --message-file, not both.');
  if (o.squash !== null && (o.message !== null || o.messageFile !== null)) throw new UsageError('--squash already takes the message; do not add --message.');
  if (o.squash !== null && !o.target) throw new UsageError('--squash needs a range, e.g. truecommit --squash "Add login" main..HEAD');
  if ((o.message !== null || o.messageFile !== null) && o.target) throw new UsageError('--message checks staged changes. To check a range against one message, use --squash.');
  if (o.github && (o.target || o.message !== null || o.messageFile !== null || o.squash !== null)) throw new UsageError('--github works out what to check from the GitHub event; do not pass a commit or message.');
  return o;
}

function useColor(o, stream) {
  if (o.color !== null) return o.color;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== '') return false;
  if (process.env.FORCE_COLOR !== undefined && process.env.FORCE_COLOR !== '' && process.env.FORCE_COLOR !== '0') return true;
  return !!stream.isTTY;
}

function buildConfig(o, cwd, baseRev = null) {
  let config = {};
  if (!o.noConfig) {
    if (baseRev && !o.config) {
      // A pull request must not be able to weaken its own check: use the base branch's config.
      config = loadConfigAt(cwd, baseRev);
    } else if (o.config) {
      const p = isAbsolute(o.config) ? o.config : resolve(cwd, o.config);
      const c = loadConfigFile(p);
      if (c === null) throw new UsageError(`Config file not found: ${o.config}`);
      config = c;
    } else {
      let root = null;
      try {
        root = git.repoRoot(cwd);
      } catch {
        root = null;
      }
      if (root) config = loadConfigFile(join(root, CONFIG_FILE_NAME)) || {};
    }
  }
  config = normalizeConfig({ ...config }, 'config');
  if (o.exclude.length) config.exclude = [...(config.exclude || []), ...o.exclude];
  if (o.disable.length) {
    config.rules = { ...(config.rules || {}) };
    for (const id of o.disable) config.rules[id] = 'off';
  }
  if (o.failOn) config.failOn = o.failOn;
  config.failOn = config.failOn || 'high';
  return config;
}

function listRules() {
  const lines = ['ID     Default  Check'];
  for (const [id, r] of Object.entries(RULES)) lines.push(`${id}  ${r.severity.padEnd(7)}  ${r.title}`);
  lines.push('', `Details: truecommit --explain <ID>, or ${RULES_URL}`);
  return `${lines.join('\n')}\n`;
}

function explain(id) {
  const r = RULES[id];
  if (!r) throw new UsageError(`Unknown rule "${id}". Run "truecommit --list-rules".`);
  return `${id} ${r.name} (default severity: ${r.severity})\n${r.title}\n\n${r.help}\n\nMore: ${RULES_URL}#${id.toLowerCase()}\n`;
}

function installHook(cwd) {
  git.repoRoot(cwd);
  const hookPath = resolve(cwd, git.gitPath(cwd, 'hooks/commit-msg'));
  if (existsSync(hookPath)) {
    const existing = readFileSync(hookPath, 'utf8');
    if (existing.includes('truecommit')) return `A truecommit commit-msg hook is already installed at ${hookPath}.\n`;
    throw new UsageError(`${hookPath} already exists, so it was left alone. Add this line to it instead:\n  truecommit --message-file "$1" || exit 1`);
  }
  mkdirSync(dirname(hookPath), { recursive: true });
  writeFileSync(hookPath, HOOK, { mode: 0o755, flag: 'wx' });
  return `Installed a commit-msg hook at ${hookPath}.\nEvery commit is now checked against its message. Skip once with: git commit --no-verify\n`;
}

function readEvent() {
  const p = process.env.GITHUB_EVENT_PATH;
  if (!p) throw new UsageError('--github needs GITHUB_EVENT_PATH (it only works inside GitHub Actions).');
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (err) {
    throw new UsageError(`Cannot read the GitHub event file: ${err.message}`);
  }
}

function prBase(cwd) {
  const p = process.env.GITHUB_EVENT_PATH;
  if (!p) return null;
  try {
    const ev = JSON.parse(readFileSync(p, 'utf8'));
    const sha = ev && ev.pull_request && ev.pull_request.base && ev.pull_request.base.sha;
    return typeof sha === 'string' && /^[0-9a-f]{40,64}$/.test(sha) && git.commitExists(cwd, sha) ? sha : null;
  } catch {
    return null;
  }
}

function runGithub(o, cwd, config) {
  const name = process.env.GITHUB_EVENT_NAME || '';
  const event = readEvent();
  const results = [];
  let note = '';
  const ensure = (sha) => {
    if (!git.commitExists(cwd, sha)) {
      throw new UsageError(`Commit ${sha} is not in this clone. Check out with full history: actions/checkout with fetch-depth: 0.`);
    }
  };
  if (event.pull_request) {
    const base = event.pull_request.base && event.pull_request.base.sha;
    const head = event.pull_request.head && event.pull_request.head.sha;
    if (!base || !head) throw new UsageError('The pull request event has no base or head commit.');
    ensure(base);
    ensure(head);
    const mb = git.mergeBase(cwd, base, head) || base;
    results.push(...checkRange(cwd, `${mb}..${head}`, { config }));
    if (o.prTitle && typeof event.pull_request.title === 'string') {
      const body = typeof event.pull_request.body === 'string' ? event.pull_request.body : '';
      const r = checkSquash(cwd, `${mb}..${head}`, `${event.pull_request.title}\n\n${body}`, { config });
      r.label = 'PR title';
      results.push(r);
    }
    note = `pull request #${Number(event.pull_request.number) || '?'}`;
  } else if (event.after && /^[0-9a-f]{40,64}$/.test(event.after) && !/^0+$/.test(event.after)) {
    ensure(event.after);
    const before = event.before && !/^0+$/.test(event.before) && git.commitExists(cwd, event.before) ? event.before : null;
    if (before && git.mergeBase(cwd, before, event.after) === before) {
      results.push(...checkRange(cwd, `${before}..${event.after}`, { config }));
    } else {
      results.push(checkCommit(cwd, event.after, { config }));
    }
    note = `push to ${safe(event.ref || '?')}`;
  } else {
    const sha = process.env.GITHUB_SHA;
    if (!sha) throw new UsageError(`Nothing to check for the "${name}" event.`);
    results.push(checkCommit(cwd, sha, { config }));
    note = `${name} event`;
  }
  return { results, note };
}

function main(argv) {
  let o;
  try {
    o = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`truecommit: ${err.message}\n`);
    return 2;
  }
  if (o.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (o.version) {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  try {
    if (o.listRules) {
      process.stdout.write(listRules());
      return 0;
    }
    if (o.explain) {
      process.stdout.write(explain(o.explain));
      return 0;
    }
    const cwd = o.cwd ? resolve(o.cwd) : process.cwd();
    if (o.cwd && !(existsSync(cwd) && statSync(cwd).isDirectory())) throw new UsageError(`-C: not a folder: ${o.cwd}`);
    if (o.installHook) {
      process.stdout.write(installHook(cwd));
      return 0;
    }
    git.repoRoot(cwd);
    const config = buildConfig(o, cwd, o.github ? prBase(cwd) : null);

    let results;
    let staged = false;
    let ghNote = null;
    if (o.github) {
      const r = runGithub(o, cwd, config);
      results = r.results;
      ghNote = r.note;
    } else if (o.squash !== null) {
      results = [checkSquash(cwd, o.target, o.squash, { config })];
    } else if (o.message !== null || o.messageFile !== null) {
      let msg = o.message;
      if (o.messageFile !== null) {
        try {
          msg = readFileSync(resolve(cwd, o.messageFile), 'utf8');
        } catch (err) {
          throw new UsageError(`Cannot read message file ${o.messageFile}: ${err.code || err.message}`);
        }
      }
      results = [checkStaged(cwd, cleanMessage(msg), { config })];
      staged = true;
    } else if (o.target && /\.\./.test(o.target)) {
      results = checkRange(cwd, o.target, { config });
      if (results.length === 0) {
        process.stderr.write(`truecommit: no commits in ${safe(o.target)}.\n`);
        return 0;
      }
    } else {
      results = [checkCommit(cwd, o.target || 'HEAD', { config })];
    }

    const failOn = config.failOn;
    const isFail = failed(results, failOn);
    const color = useColor(o, staged ? process.stderr : process.stdout);
    if (o.github) {
      // Untrusted commit text must never be read as a workflow command: pause command processing
      // around the human-readable report, then print escaped annotations.
      const token = randomBytes(16).toString('hex');
      process.stdout.write(`::stop-commands::${token}\n`);
      process.stdout.write(`Checked ${ghNote}.\n`);
      process.stdout.write(formatText(results, { color, quiet: o.quiet, verbose: o.verbose, failOn, width: 120 }));
      process.stdout.write(`::${token}::\n`);
      process.stdout.write(formatGithub(results));
      if (process.env.GITHUB_STEP_SUMMARY) {
        try {
          appendFileSync(process.env.GITHUB_STEP_SUMMARY, formatMarkdown(results, { failOn }));
        } catch {
          // a missing summary is not worth failing the check
        }
      }
    } else if (o.format === 'json') {
      process.stdout.write(formatJson(results, { version: VERSION, failOn }));
    } else if (o.format === 'markdown') {
      process.stdout.write(formatMarkdown(results, { failOn }));
    } else if (o.format === 'github') {
      process.stdout.write(formatGithub(results));
    } else {
      const stream = staged ? process.stderr : process.stdout;
      const out = formatText(results, { color, quiet: o.quiet && !staged, verbose: o.verbose, failOn, width: stream.columns || 100 });
      if (staged) {
        // In a hook, stay quiet when everything is fine.
        if (results.some((r) => r.findings.length)) process.stderr.write(out);
        if (isFail) {
          process.stderr.write('\nThe commit was stopped because its message does not match the change.\n' +
            'Fix the message (or split the commit), then commit again. Your message is saved in .git/COMMIT_EDITMSG:\n' +
            '  git commit -e -F .git/COMMIT_EDITMSG\n' +
            'To commit anyway: git commit --no-verify\n');
        }
      } else {
        process.stdout.write(out);
      }
    }
    return isFail ? 1 : 0;
  } catch (err) {
    if (err instanceof UsageError || err instanceof git.GitError || /config/i.test(err.message)) {
      process.stderr.write(`truecommit: ${err.message}\n`);
      return 2;
    }
    process.stderr.write(`truecommit: unexpected error: ${err && err.stack ? err.stack : err}\n`);
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));
