import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage, cleanMessage } from '../src/message.js';

const kinds = (msg) => parseMessage(msg).claims.map((c) => `${c.kind}${c.explicit ? '!' : ''}`);

test('Conventional Commit types become explicit claims', () => {
  assert.deepEqual(kinds('docs: explain setup'), ['docs!']);
  assert.deepEqual(kinds('style(core): format'), ['style!']);
  assert.deepEqual(kinds('test: cover parser'), ['test!']);
  assert.deepEqual(kinds('ci: cache deps'), ['ci!']);
  assert.deepEqual(kinds('build: switch to esbuild'), ['build!']);
  assert.deepEqual(kinds('refactor!: split module'), ['refactor!']);
  assert.deepEqual(kinds('feat: add login'), []);
  assert.deepEqual(kinds('fix(api): handle null'), []);
});

test('scopes refine chore and build', () => {
  assert.deepEqual(kinds('chore(deps): bump x'), ['deps!']);
  assert.deepEqual(kinds('build(deps-dev): bump y from 1.0.0 to 1.1.0'), ['build!', 'deps!']);
  assert.deepEqual(kinds('chore(release): 1.2.3'), ['version!']);
  assert.deepEqual(kinds('chore(lint): switch linter'), []);
});

test('keywords give weaker claims', () => {
  assert.deepEqual(kinds('Fix typo in README'), ['typo']);
  assert.deepEqual(kinds('Update README'), ['docs']);
  assert.deepEqual(kinds('Run prettier'), ['style']);
  assert.deepEqual(kinds('Add tests for parser'), ['test']);
  assert.deepEqual(kinds('Update the CI workflow'), ['ci']);
  assert.deepEqual(kinds('Bump version to 2.0.0'), ['version']);
  assert.deepEqual(kinds('Release v2.0.0'), ['version']);
  assert.deepEqual(kinds('update dev dependencies'), ['deps']);
});

test('typo in a fix commit still counts; docs keyword in a feat does not', () => {
  assert.deepEqual(kinds('fix: typo in error message'), ['typo']);
  assert.deepEqual(kinds('feat: update docs command'), []);
});

test('subjects listing several changes make no keyword claim', () => {
  assert.deepEqual(kinds('rewrite docs, clean up typing'), []);
  assert.deepEqual(kinds('fix typo and refactor parser'), []);
  assert.deepEqual(kinds('docs: fix typo and add example'), ['docs!']);
});

test('words that only look like claims do not count', () => {
  assert.deepEqual(kinds('Release memory in the parser'), []);
  assert.deepEqual(kinds('fix docs build script'), []);
  assert.deepEqual(kinds('Add test runner command'), []);
});

test('Dependabot and Renovate messages', () => {
  const p = parseMessage('Bump lodash from 4.17.20 to 4.17.21');
  assert.equal(p.depName, 'lodash');
  assert.equal(p.depFrom, '4.17.20');
  assert.equal(p.depTo, '4.17.21');
  assert.deepEqual(p.claims.map((c) => `${c.kind}${c.explicit ? '!' : ''}`), ['deps!']);
  const r = parseMessage('chore(deps): update dependency @types/node to v22.1.0');
  assert.equal(r.depName, '@types/node');
  assert.equal(r.depTo, '22.1.0');
});

test('reverts and merges', () => {
  const r = parseMessage('Revert "feat: x"\n\nThis reverts commit 0123456789abcdef0123456789abcdef01234567.');
  assert.equal(r.revertOf, '0123456789abcdef0123456789abcdef01234567');
  assert.deepEqual(r.claims.map((c) => c.kind), ['revert']);
  assert.equal(parseMessage("Merge branch 'main' into feature").merge, true);
  assert.equal(parseMessage('Merge pull request #12 from a/b').merge, true);
});

test('versions are extracted from release messages', () => {
  assert.equal(parseMessage('chore(release): v1.4.0').version, '1.4.0');
  assert.equal(parseMessage('Release 2.0.0-beta.1').version, '2.0.0-beta.1');
});

test('files named in the subject', () => {
  assert.deepEqual(parseMessage('docs: fix typo in README.md and docs/setup.md').mentions, ['README.md', 'docs/setup.md']);
  assert.deepEqual(parseMessage('Update README').mentions, ['README']);
  assert.deepEqual(parseMessage('Bump version to 1.2.3').mentions, []);
  assert.deepEqual(parseMessage('fix: handle example.com links').mentions, []);
});

test('vague messages', () => {
  assert.equal(parseMessage('update').vague, true);
  assert.equal(parseMessage('wip').vague, true);
  assert.equal(parseMessage('.').vague, true);
  assert.equal(parseMessage('').vague, true);
  assert.equal(parseMessage('fix login redirect loop').vague, false);
  assert.equal(parseMessage('update\n\nExplains in detail what changed and why it matters.').vague, false);
});

test('"no code changes" in the body is a claim', () => {
  assert.deepEqual(kinds('chore: tidy\n\nNo code changes.'), ['nocode']);
});

test('gitmoji', () => {
  assert.deepEqual(kinds('📝 explain setup'), ['docs!']);
  assert.deepEqual(kinds(':art: format code'), ['style!']);
});

test('cleanMessage strips comment lines and the scissors section', () => {
  const raw = 'docs: x\n\nbody\n# Please enter the commit message\n# ------------------------ >8 ------------------------\ndiff --git a b\n';
  assert.equal(cleanMessage(raw), 'docs: x\n\nbody');
  assert.equal(cleanMessage('a\r\nb\r\n'), 'a\nb');
});

test('"docs only" inside a longer sentence, or under feat:, is not a claim', () => {
  assert.deepEqual(kinds('feat: new checker\n\nReads what a message claims (docs only, formatting only, typo fix).'), []);
  assert.deepEqual(kinds('feat: support docs only mode'), []);
  assert.deepEqual(kinds('chore: tidy\n\n- No functional changes'), ['nocode']);
  assert.deepEqual(kinds('chore: tidy\n\nThis commit has no code changes.'), ['nocode']);
  assert.deepEqual(kinds('Comments only'), ['docs', 'nocode']);
});
