import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { makeRepo, run, json, sh, BIN } from './helpers.js';

const posix = process.platform !== 'win32';

function base() {
  const r = makeRepo();
  r.write('README.md', '# Demo\n\nTeh tool.\n');
  r.write('src/auth.js', 'export function isAllowed(user) {\n  // admins only\n  return user.isAdmin;\n}\n');
  r.write('package.json', '{\n  "name": "demo",\n  "version": "1.0.0"\n}\n');
  r.commit('feat: initial version');
  return r;
}

test('checks HEAD by default: an honest docs commit passes', () => {
  const r = base();
  try {
    r.write('README.md', '# Demo\n\nThe tool.\n');
    r.commit('docs: fix typo in README');
    const out = run(r.dir, []);
    assert.equal(out.code, 0, out.stderr);
    assert.match(out.stdout, /✓ [0-9a-f]{7} {2}docs: fix typo in README/);
    assert.match(out.stdout, /1 change checked: 0 mismatch, 1 verified/);
  } finally {
    r.cleanup();
  }
});

test('a docs commit that changes code fails with the file, line and code', () => {
  const r = base();
  try {
    r.write('README.md', '# Demo\n\nThe tool.\n');
    r.write('src/auth.js', 'export function isAllowed(user) {\n  // admins only\n  return user.isAdmin || user.name === "debug";\n}\n');
    r.commit('docs: fix typo in README');
    const out = run(r.dir, []);
    assert.equal(out.code, 1);
    assert.match(out.stdout, /✗/);
    assert.match(out.stdout, /HIGH\s+TC001\s+The message starts with "docs:", but code changed in src\/auth\.js\./);
    assert.match(out.stdout, /src\/auth\.js:3 {2}return user\.isAdmin \|\| user\.name === "debug";/);
    assert.match(out.stdout, /Failing because of high or worse/);
  } finally {
    r.cleanup();
  }
});

test('--fail-on controls the exit code', () => {
  const r = base();
  try {
    r.write('src/auth.js', 'export function isAllowed(user) {\n  return user.isAdmin;\n}\n// x\n');
    r.write('.github/CODEOWNERS', '* @someone\n');
    r.commit('fix: tidy auth');
    assert.equal(run(r.dir, []).code, 0);
    assert.equal(run(r.dir, ['--fail-on', 'low']).code, 1);
    assert.equal(run(r.dir, ['--fail-on=none']).code, 0);
  } finally {
    r.cleanup();
  }
});

test('ranges check every commit, oldest first, and skip merges', () => {
  const r = base();
  try {
    const start = r.git('rev-parse', 'HEAD').trim();
    r.git('checkout', '-q', '-b', 'side');
    r.write('docs/guide.md', 'guide\n');
    r.commit('docs: add guide');
    r.git('checkout', '-q', 'main');
    r.write('src/b.js', 'export const b = 1;\n');
    r.commit('feat: add b');
    sh(r.dir, ['merge', '-q', '--no-ff', '-m', "Merge branch 'side'", 'side']);
    const out = json(r.dir, [`${start}..HEAD`]);
    assert.equal(out.code, 0, out.stderr);
    const subjects = out.data.results.map((x) => x.subject);
    assert.deepEqual(subjects.slice().sort(), ['Merge branch \'side\'', 'docs: add guide', 'feat: add b'].sort());
    assert.equal(out.data.results.find((x) => x.subject.startsWith('Merge')).verdict, 'skipped');
    const text = run(r.dir, [`${start}..HEAD`]).stdout;
    assert.match(text, /3 commit\(s\) checked|2 commit\(s\) checked/);
    assert.match(text, /merge\(s\) skipped/);
  } finally {
    r.cleanup();
  }
});

test('an exact git revert is verified; an edited revert is flagged', () => {
  const r = base();
  try {
    r.write('src/auth.js', 'export function isAllowed(user) {\n  return true;\n}\n');
    r.commit('feat: open access');
    sh(r.dir, ['revert', '--no-edit', 'HEAD']);
    let out = json(r.dir, []);
    assert.equal(out.data.results[0].verdict, 'verified', JSON.stringify(out.data.results[0].findings));

    r.write('src/auth.js', 'export function isAllowed(user) {\n  return false;\n}\n');
    const target = r.commit('feat: deny everyone');
    sh(r.dir, ['revert', '--no-commit', 'HEAD']);
    r.write('src/other.js', 'export const x = 1;\n');
    sh(r.dir, ['add', '-A']);
    sh(r.dir, ['commit', '-q', '-m', `Revert "feat: deny everyone"\n\nThis reverts commit ${target}.`]);
    out = json(r.dir, []);
    const f = out.data.results[0].findings.find((x) => x.rule === 'TC009');
    assert.ok(f, JSON.stringify(out.data.results[0]));
    assert.match(f.message, /also changes src\/other\.js/);
  } finally {
    r.cleanup();
  }
});

test('-m and --message-file check staged changes (commit-msg hook mode)', () => {
  const r = base();
  try {
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    sh(r.dir, ['add', '-A']);
    const bad = run(r.dir, ['-m', 'docs: clarify comment']);
    assert.equal(bad.code, 1);
    assert.equal(bad.stdout, '');
    assert.match(bad.stderr, /TC001/);
    assert.match(bad.stderr, /git commit -e -F \.git\/COMMIT_EDITMSG/);
    assert.match(bad.stderr, /--no-verify/);
    writeFileSync(join(r.dir, 'msg.txt'), 'fix: allow everyone\n# Please enter the commit message\n');
    const ok = run(r.dir, ['--message-file', 'msg.txt']);
    assert.equal(ok.code, 0, ok.stderr);
    assert.equal(ok.stderr, '', 'quiet when everything is fine');
  } finally {
    r.cleanup();
  }
});

test('--install-hook installs a working commit-msg hook and never overwrites', { skip: !posix && 'POSIX shell hook' }, () => {
  const r = base();
  try {
    const out = run(r.dir, ['--install-hook']);
    assert.equal(out.code, 0, out.stderr);
    const hook = join(r.dir, '.git', 'hooks', 'commit-msg');
    assert.ok(existsSync(hook));
    assert.ok(statSync(hook).mode & 0o100);
    assert.match(run(r.dir, ['--install-hook']).stdout, /already installed/);
    // Point the hook at this checkout's CLI through a shim named truecommit on PATH.
    const binDir = mkdtempSync(join(tmpdir(), 'tc-bin-'));
    writeFileSync(join(binDir, 'truecommit'), `#!/bin/sh\nexec "${process.execPath}" "${BIN}" "$@"\n`, { mode: 0o755 });
    const env = { ...process.env, PATH: `${binDir}:${process.env.PATH}`, NO_COLOR: '1' };
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    sh(r.dir, ['add', '-A']);
    const blocked = spawnSync('git', ['commit', '-q', '-m', 'docs: comment'], { cwd: r.dir, encoding: 'utf8', env: { ...env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' } });
    assert.notEqual(blocked.status, 0);
    assert.match(blocked.stderr, /TC001/);
    const allowed = spawnSync('git', ['commit', '-q', '-m', 'fix: let everyone in'], { cwd: r.dir, encoding: 'utf8', env: { ...env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@e', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@e' } });
    assert.equal(allowed.status, 0, allowed.stderr);
    rmSync(binDir, { recursive: true, force: true });

    const other = makeRepo();
    try {
      writeFileSync(join(other.dir, '.git', 'hooks', 'commit-msg'), '#!/bin/sh\necho mine\n');
      const refused = run(other.dir, ['--install-hook']);
      assert.equal(refused.code, 2);
      assert.match(refused.stderr, /already exists, so it was left alone/);
      assert.equal(readFileSync(join(other.dir, '.git', 'hooks', 'commit-msg'), 'utf8'), '#!/bin/sh\necho mine\n');
    } finally {
      other.cleanup();
    }
  } finally {
    r.cleanup();
  }
});

test('--squash checks a whole range against one message', () => {
  const r = base();
  try {
    const start = r.git('rev-parse', 'HEAD').trim();
    r.write('README.md', '# Demo\n\nThe tool.\n');
    r.commit('docs: typo');
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    r.commit('fix: something');
    const out = json(r.dir, ['--squash', 'docs: polish the README', `${start}..HEAD`]);
    assert.equal(out.code, 1);
    assert.equal(out.data.results.length, 1);
    assert.equal(out.data.results[0].label, 'combined');
    assert.ok(out.data.results[0].findings.some((f) => f.rule === 'TC001'));
  } finally {
    r.cleanup();
  }
});

test('binary files, renames, root commits, odd file names and CRLF', () => {
  const r = makeRepo();
  try {
    r.write('README.md', 'a\r\nb\r\n');
    r.write('dir with space/ünï.js', 'x();\n');
    r.commit('feat: root');
    let out = json(r.dir, []);
    assert.equal(out.code, 0, out.stderr);
    assert.ok(out.data.results[0].files.some((f) => f.path === 'dir with space/ünï.js'));

    writeFileSync(join(r.dir, 'tests', 'x') + '', '');
  } catch {
    // tests/ does not exist yet; create it below
  }
  try {
    r.write('tests/files/bad.xz', Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00, 0x01, 0x02]));
    r.commit('test: add compressed fixture');
    let out = json(r.dir, []);
    assert.ok(out.data.results[0].findings.some((f) => f.rule === 'TC011'));

    sh(r.dir, ['mv', 'README.md', 'GUIDE.md']);
    sh(r.dir, ['commit', '-q', '-m', 'docs: rename readme']);
    out = json(r.dir, []);
    assert.equal(out.data.results[0].verdict, 'verified', JSON.stringify(out.data.results[0]));
    assert.equal(out.data.results[0].files[0].status, 'R');

    r.write('GUIDE.md', 'a\nb\n');
    r.commit('style: normalise line endings');
    out = json(r.dir, []);
    assert.equal(out.data.results[0].verdict, 'verified', JSON.stringify(out.data.results[0]));
  } finally {
    r.cleanup();
  }
});

test('symlinks out of the repository and new executable bits', { skip: !posix && 'symlinks and modes' }, () => {
  const r = base();
  try {
    r.symlink('conf/passwd', '../../../../etc/passwd');
    r.commit('feat: add config');
    let out = json(r.dir, []);
    assert.ok(out.data.results[0].findings.some((f) => f.rule === 'TC016' && /outside the repository/.test(f.message)));
    r.chmod('src/auth.js', 0o755);
    r.commit('fix: auth');
    out = json(r.dir, []);
    assert.ok(out.data.results[0].findings.some((f) => f.rule === 'TC016' && /executable/.test(f.message)));
  } finally {
    r.cleanup();
  }
});

test('config file: rules, exclude, invalid config, --no-config, --disable, --exclude', () => {
  const r = base();
  try {
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    r.commit('docs: comment');
    assert.equal(run(r.dir, []).code, 1);
    writeFileSync(join(r.dir, '.truecommit.json'), JSON.stringify({ rules: { TC001: 'low' } }));
    assert.equal(run(r.dir, []).code, 0);
    assert.equal(run(r.dir, ['--no-config']).code, 1);
    writeFileSync(join(r.dir, '.truecommit.json'), JSON.stringify({ exclude: ['src/**'] }));
    assert.equal(run(r.dir, []).code, 0);
    writeFileSync(join(r.dir, '.truecommit.json'), JSON.stringify({ rulez: {} }));
    const bad = run(r.dir, []);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /unknown key "rulez"/);
    writeFileSync(join(r.dir, '.truecommit.json'), '{ not json');
    assert.match(run(r.dir, []).stderr, /not valid JSON/);
    assert.equal(run(r.dir, ['--no-config', '--disable', 'TC001']).code, 0);
    assert.equal(run(r.dir, ['--no-config', '--exclude', 'src/auth.js']).code, 0);
    const other = join(r.dir, 'other.json');
    writeFileSync(other, JSON.stringify({ failOn: 'none' }));
    assert.equal(run(r.dir, ['--config', 'other.json']).code, 0);
    assert.equal(run(r.dir, ['--config', 'missing.json']).code, 2);
  } finally {
    r.cleanup();
  }
});

test('hostile commit messages cannot inject terminal escapes, markdown, or workflow commands', () => {
  const r = base();
  try {
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    const evil = 'docs: x \u001b[2J\u001b]0;pwned\u0007 <img src=x onerror=alert(1)> | @everyone [link](http://e) \u202Eevil';
    sh(r.dir, ['add', '-A']);
    sh(r.dir, ['commit', '-q', '-m', `${evil}\n::set-env name=X::y\n::error::fake`]);
    const text = run(r.dir, []).stdout;
    assert.ok(!text.includes('\u001b'), 'no raw escape characters');
    assert.ok(!text.includes('\u202E'), 'no raw bidi controls');
    assert.match(text, /⟦U\+001B⟧/);
    const md = run(r.dir, ['--format', 'markdown']).stdout;
    assert.ok(!md.includes('<img'), 'no raw HTML');
    assert.ok(!/(^|[^&#\d])@everyone/.test(md), 'no live mentions');
    assert.ok(!md.includes('[link]('), 'no live links');
    const gh = run(r.dir, ['--format', 'github']).stdout;
    for (const line of gh.trim().split('\n')) assert.match(line, /^::(error|warning|notice) [^\n]*::/);
    assert.ok(!gh.includes('\n::set-env'), 'message lines cannot start new workflow commands');
  } finally {
    r.cleanup();
  }
});

test('--github: pull request event checks each commit and the PR title, wrapped in stop-commands', () => {
  const r = base();
  try {
    const baseSha = r.git('rev-parse', 'HEAD').trim();
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    const head = r.commit('fix: open access');
    const eventPath = join(r.dir, '.git', 'event.json');
    writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 7, title: 'docs: tidy README', body: '', base: { sha: baseSha }, head: { sha: head } } }));
    const summary = join(r.dir, '.git', 'summary.md');
    writeFileSync(summary, '');
    const out = run(r.dir, ['--github', '--pr-title'], { env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath, GITHUB_STEP_SUMMARY: summary } });
    assert.equal(out.code, 1, out.stderr);
    const m = /^::stop-commands::([0-9a-f]{32})$/m.exec(out.stdout);
    assert.ok(m, out.stdout);
    assert.ok(out.stdout.includes(`\n::${m[1]}::\n`));
    assert.match(out.stdout, /Checked pull request #7\./);
    assert.match(out.stdout, /::error file=src\/auth\.js,line=1,title=truecommit TC001 \(PR title\)::/);
    assert.match(readFileSync(summary, 'utf8'), /## truecommit/);
  } finally {
    r.cleanup();
  }
});

test('--github: push event checks before..after, and explains missing history', () => {
  const r = base();
  try {
    const before = r.git('rev-parse', 'HEAD').trim();
    r.write('README.md', '# Demo\n\nThe tool.\n');
    r.commit('docs: typo');
    const after = r.commit('chore: empty');
    const eventPath = join(r.dir, '.git', 'event.json');
    writeFileSync(eventPath, JSON.stringify({ ref: 'refs/heads/main', before, after }));
    const out = run(r.dir, ['--github'], { env: { GITHUB_EVENT_NAME: 'push', GITHUB_EVENT_PATH: eventPath } });
    assert.equal(out.code, 0, out.stderr);
    assert.match(out.stdout, /Checked push to refs\/heads\/main\./);
    assert.match(out.stdout, /2 commit\(s\) checked/);
    writeFileSync(eventPath, JSON.stringify({ pull_request: { base: { sha: 'a'.repeat(40) }, head: { sha: after } } }));
    const missing = run(r.dir, ['--github'], { env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath } });
    assert.equal(missing.code, 2);
    assert.match(missing.stderr, /fetch-depth: 0/);
  } finally {
    r.cleanup();
  }
});

test('errors: not a repo, unknown commit, bad options, option-like ranges', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tc-norepo-'));
  try {
    const out = run(dir, []);
    assert.equal(out.code, 2);
    assert.match(out.stderr, /Not inside a git repository/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const r = base();
  try {
    assert.match(run(r.dir, ['nope']).stderr, /Unknown commit: nope/);
    assert.equal(run(r.dir, ['--bogus']).code, 2);
    assert.equal(run(r.dir, ['--fail-on', 'huge']).code, 2);
    assert.equal(run(r.dir, ['--format', 'xml']).code, 2);
    assert.equal(run(r.dir, ['--disable', 'TC999']).code, 2);
    assert.equal(run(r.dir, ['-m', 'x', 'HEAD']).code, 2);
    assert.equal(run(r.dir, ['--squash', 'x']).code, 2);
    assert.equal(run(r.dir, ['a', 'b']).code, 2);
    const inj = run(r.dir, ['--', '--output=/tmp/x..HEAD']);
    assert.equal(inj.code, 2);
  } finally {
    r.cleanup();
  }
});

test('--help, --version, --list-rules, --explain', () => {
  const r = base();
  try {
    assert.match(run(r.dir, ['--help']).stdout, /Usage:/);
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal(run(r.dir, ['--version']).stdout.trim(), pkg.version);
    const list = run(r.dir, ['--list-rules']).stdout;
    for (let i = 1; i <= 18; i++) assert.match(list, new RegExp(`TC0${String(i).padStart(2, '0')}`));
    assert.match(run(r.dir, ['--explain', 'tc010']).stdout, /runs automatically on every machine/);
    assert.equal(run(r.dir, ['--explain', 'TC999']).code, 2);
  } finally {
    r.cleanup();
  }
});

test('files over 2 MB are compared as opaque blobs', () => {
  const r = base();
  try {
    r.write('src/big.js', `${'// x\n'.repeat(500000)}`);
    r.commit('feat: big');
    r.write('src/big.js', `${'// y\n'.repeat(500000)}`);
    r.commit('docs: reword comments');
    const out = json(r.dir, []);
    const f = out.data.results[0].findings.find((x) => x.rule === 'TC001');
    assert.ok(f && /too large/.test(f.message), JSON.stringify(out.data.results[0].findings));
  } finally {
    r.cleanup();
  }
});

test('-C runs in another folder', () => {
  const r = base();
  try {
    const out = run(tmpdir(), ['-C', r.dir]);
    assert.equal(out.code, 0, out.stderr);
    assert.equal(run(tmpdir(), ['-C', join(r.dir, 'nope')]).code, 2);
  } finally {
    r.cleanup();
  }
});

test('--github on a pull request uses the base branch config, so a PR cannot switch off its own check', () => {
  const r = base();
  try {
    const baseSha = r.git('rev-parse', 'HEAD').trim();
    r.write('.truecommit.json', JSON.stringify({ rules: { TC001: 'off' } }));
    r.write('src/auth.js', 'export function isAllowed() {\n  return true;\n}\n');
    const head = r.commit('docs: tidy comments');
    const eventPath = join(r.dir, '.git', 'event.json');
    writeFileSync(eventPath, JSON.stringify({ pull_request: { number: 1, title: 't', base: { sha: baseSha }, head: { sha: head } } }));
    const out = run(r.dir, ['--github'], { env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath } });
    assert.equal(out.code, 1, out.stdout + out.stderr);
    assert.match(out.stdout, /TC001/);
    assert.match(out.stdout, /TC013/, 'the config change itself is reported');
    assert.equal(run(r.dir, []).code, 0, 'locally the working-tree config applies');
  } finally {
    r.cleanup();
  }
});
