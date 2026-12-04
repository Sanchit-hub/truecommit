import { mkdtempSync, writeFileSync, mkdirSync, rmSync, symlinkSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const BIN = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'truecommit.js');

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_SYSTEM: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com'
};

export function sh(cwd, args, opts = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV, ...opts });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

export function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'truecommit-test-'));
  sh(dir, ['init', '-q', '-b', 'main']);
  sh(dir, ['config', 'commit.gpgsign', 'false']);
  sh(dir, ['config', 'core.autocrlf', 'false']);
  const repo = {
    dir,
    write(path, content) {
      const p = join(dir, path);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, content);
      return repo;
    },
    symlink(path, target) {
      const p = join(dir, path);
      mkdirSync(dirname(p), { recursive: true });
      symlinkSync(target, p);
      return repo;
    },
    chmod(path, mode) {
      chmodSync(join(dir, path), mode);
      return repo;
    },
    rm(path) {
      rmSync(join(dir, path), { force: true, recursive: true });
      return repo;
    },
    commit(message, { all = true } = {}) {
      if (all) sh(dir, ['add', '-A']);
      sh(dir, ['commit', '-q', '--allow-empty', '-m', message]);
      return sh(dir, ['rev-parse', 'HEAD']).trim();
    },
    git(...args) {
      return sh(dir, args);
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  return repo;
}

export function run(cwd, args, { env = {}, input } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    input,
    env: { ...GIT_ENV, NO_COLOR: '1', FORCE_COLOR: '', GITHUB_STEP_SUMMARY: '', ...env }
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

export function json(cwd, args, opts) {
  const r = run(cwd, [...args, '--format', 'json'], opts);
  return { ...r, data: r.stdout ? JSON.parse(r.stdout) : null };
}

export function rules(result) {
  return result.findings.map((f) => `${f.rule}:${f.severity}`);
}
