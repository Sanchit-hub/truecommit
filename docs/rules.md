# Rules

Every finding has a rule ID, a severity and a message. Severity is the default listed here, adjusted by how strong the claim is: an explicit claim (`docs:`, `style:`, a gitmoji, a Dependabot title) keeps it, and a keyword claim ("update README") is one level lower. You can change any rule's severity, or turn it off, in [the configuration](configuration.md#rules).

`truecommit --explain <ID>` prints the same explanation in the terminal.

| ID | Name | Default | Kind |
|---|---|---|---|
| [TC001](#tc001-docs-claim-changes-code) | docs-claim-changes-code | high | claim |
| [TC002](#tc002-style-claim-changes-code) | style-claim-changes-code | high | claim |
| [TC003](#tc003-typo-claim-too-big) | typo-claim-too-big | high | claim |
| [TC004](#tc004-test-claim-changes-code) | test-claim-changes-code | medium | claim |
| [TC005](#tc005-ci-claim-changes-code) | ci-claim-changes-code | medium | claim |
| [TC006](#tc006-deps-claim-mismatch) | deps-claim-mismatch | medium | claim |
| [TC007](#tc007-version-claim-mismatch) | version-claim-mismatch | medium | claim |
| [TC008](#tc008-unmentioned-files) | unmentioned-files | medium | claim |
| [TC009](#tc009-revert-mismatch) | revert-mismatch | medium | claim |
| [TC010](#tc010-install-script) | install-script | high | always |
| [TC011](#tc011-binary-file) | binary-file | medium | always |
| [TC012](#tc012-lockfile-new-host) | lockfile-new-host | high | always |
| [TC013](#tc013-infra-change) | infra-change | low | always |
| [TC014](#tc014-hidden-code) | hidden-code | medium | always |
| [TC015](#tc015-new-url-host) | new-url-host | low | always |
| [TC016](#tc016-mode-change) | mode-change | low | always |
| [TC017](#tc017-vague-message) | vague-message | low | always |
| [TC018](#tc018-refactor-changes-expectations) | refactor-changes-expectations | medium | claim |
| [TC019](#tc019-agent-instructions) | agent-instructions | low | always |

"claim" rules run only when the message makes that claim. "always" rules run on every commit, and some are stronger when the message claims something narrow.

A commit is a **mismatch** when a claim rule finds that the claim is false. A commit whose claim holds but which has an "always" finding is shown with `!`.

---

## TC001: docs-claim-changes-code

**Claim:** `docs:`, `doc:`, `chore(docs):`, the 📝 gitmoji, "update README", "fix docs", "no code changes", "comment only".

**Check:** every changed file is documentation, or only its comments and docstrings changed.

| What changed | Severity |
|---|---|
| Code tokens in a source, build or config file | high |
| Only string literals (error messages, log text) | medium |
| Tests, or a lockfile | medium |
| Code in a documentation site or example (`docs/`, `website/`, `examples/`, `.vitepress/`, ...) | low |

```text
docs: fix typo in README
  src/refund.js:3   - if (days <= 30) return order.total;
                    + if (days <= 90) return order.total;
```

**Fix:** split the code change into its own commit, or say what it does.

## TC002: style-claim-changes-code

**Claim:** `style:`, `chore(format):`, 🎨, "run prettier", "format code", "reformat", "lint fixes" when they are the whole subject.

**Check:** the code is the same after ignoring whitespace, line breaks, indentation width (structure is kept for Python, YAML and other indentation-sensitive files), quote style, semicolons, trailing commas and the order of import statements.

Changes that only add or remove parentheses, or reorder other statements, are medium: formatters sometimes do this, but rarely. Anything else is high.

## TC003: typo-claim-too-big

**Claim:** "fix typo", "typo", "spelling", "misspelling", ✏️.

**Check:** each changed line differs only by small edits to words (a few letters each). In code, only identifiers, strings and comments may change. Numbers, keywords and operators may not, because `<=` to `<` is never a typo.

Files already reported by TC001 or TC002 are not reported again. Changelogs are exempt.

## TC004: test-claim-changes-code

**Claim:** `test:`, `tests:`, ✅, "add tests", "add test for".

**Check:** only test files, test configuration and fixtures changed. Test files are found by name and folder (`*.test.*`, `*_test.go`, `test_*.py`, `__tests__/`, `spec/`, `tests/`, ...) and by `paths.tests` in the config.

## TC005: ci-claim-changes-code

**Claim:** `ci:`, 👷, `chore(ci):`.

**Check:** only CI files changed (`.github/workflows/`, `.gitlab-ci.yml`, `.circleci/`, `azure-pipelines.yml`, `Jenkinsfile`, `.buildkite/`, ...) plus anything in `paths.ci`.

## TC006: deps-claim-mismatch

**Claim:** `build:`, `chore(deps):`, `fix(deps):`, ⬆️, "Bump X from A to B", "Update dependency X to v2", "update dependencies".

**Check:**

- no source code changed (version strings in code may change; tests may change, reported as low);
- when the message names a dependency, no other dependency changed in `package.json` or `requirements*.txt`;
- when the message names a version, the manifest has that version.

Dependabot and Renovate titles name both the package and the versions, so they are explicit claims.

## TC007: version-claim-mismatch

**Claim:** `chore(release):`, `release:`, 🔖, "Bump version to 1.2.0", "Release v1.2.0", "v1.2.0" alone.

**Check:** only version fields, changelogs, release notes and lockfiles changed, and when the message gives a version, a changed manifest has it. In a monorepo any one package with that version is enough. Other `package.json` metadata (description, keywords, files, ...) is allowed. Dependency changes in a release are low.

## TC008: unmentioned-files

**Claim:** the subject names files ("fix typo in README.md", "update CONTRIBUTING") and makes a narrow claim (docs, typo or style).

**Check:** no file outside the ones named changed. Changelogs are allowed. Medium with an explicit claim (`docs: fix typo in README.md`), low with a keyword claim.

## TC009: revert-mismatch

**Claim:** "This reverts commit abc123." (what `git revert` writes).

**Check:** the commit's patch is the exact inverse of abc123, compared with `git patch-id --stable`. When it is not, the commit may include conflict resolution, or something else.

When abc123 is not in the repository (for example in a shallow clone) nothing is reported.

## TC010: install-script

**Always.** A `preinstall`, `install`, `postinstall`, `prepare`, `preprepare`, `postprepare` or `prepublish` script is added or changed in a `package.json`, or a `binding.gyp` is added. These run on every machine that installs the package.

High. Not reported when the message names the script (or says "install script").

## TC011: binary-file

**Always.** A binary file (one containing a NUL byte) is added or changed.

- Images, fonts and other media: reported (medium) only when the message claims a formatting or typo change.
- Anything else (executables, archives, compiled files, "test data"): medium, or high when the message claims a docs, formatting or typo change.

## TC012: lockfile-new-host

**Always.** A lockfile (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `Cargo.lock`, `poetry.lock`, `Gemfile.lock`, ...) resolves a package from a host it did not use before. Moving between well-known public registries is not reported. Not reported when the message names the host or mentions a registry, mirror or proxy.

## TC013: infra-change

**Always.** A file that controls what runs or who reviews changed, and the message does not mention it: CI workflows, `CODEOWNERS`, `.gitattributes`, git hooks (`.husky/`, `lefthook.yml`, `.pre-commit-config.yaml`), `.npmrc`, `.yarnrc*`, `.truecommit.json`, `.mcp.json`, `.claude/settings*.json`, `.cursor/mcp.json`, `.vscode/tasks.json`, `.devcontainer/`.

Low by default; medium when the message claims a docs, formatting, typo, test or refactor change. Not reported under `ci:`, `build:` or dependency claims, or when the message mentions CI, workflows, hooks, the release, and similar.

## TC014: hidden-code

**Always.** An added line has code after a run of 60 or more spaces or tabs, or starts with 120 or more (off the right edge of most diff views): medium. An added line over 1,000 characters: low. Both are one level higher when the message claims a docs, formatting or typo change. Minified files, bundles, source maps, JSON, SVG and CSV are skipped.

## TC015: new-url-host

**Always.** A source, build, CI or config file now contains a URL (in a string literal) whose host was not in that file before. `localhost`, example domains and well-known schema hosts are ignored, and so is any host the message names. New files and test files are checked only under docs, formatting or typo claims.

Low by default; medium when the message claims a docs, formatting, typo, test or refactor change.

## TC016: mode-change

**Always.**

- A file goes from mode 644 to 755 (executable), unless the message mentions chmod, permissions or executable.
- A symbolic link is added: low; one that points outside the repository (`../..`, an absolute path) is medium.
- A submodule moves to another commit, unless the message mentions the submodule.

Each is one level higher when the message claims a docs, formatting or typo change.

## TC017: vague-message

**Always**, when the message makes no claim and code changed. The message is empty or says nothing checkable: "update", "fix", "wip", "changes", "misc", "refactor", ".", and similar, with a body shorter than 20 characters.

## TC018: refactor-changes-expectations

**Claim:** `refactor:`.

**Check:** in test files that existed before, no assertion keeps its shape while changing an expected literal (`expect(x).toBe(3)` to `expect(x).toBe(4)`, `assert f() == "a"` to `assert f() == "b"`). A refactor that changes what the tests expect has changed behaviour.

## TC019: agent-instructions

**Always.** A file that AI coding agents read as instructions changed: `CLAUDE.md`, `AGENTS.md`, `GEMINI.md`, `CONVENTIONS.md`, `.cursorrules`, `.cursor/rules/`, `.windsurfrules`, `.clinerules`, `.roorules`, `.github/copilot-instructions.md`, `.github/instructions/`, `.github/prompts/`, `.claude/commands/`, `.claude/agents/`, `.claude/skills/`, and similar.

| What changed | Severity |
|---|---|
| Text the message does not mention (a message mentioning agents, AI, rules, prompts or instructions counts) | low |
| Added HTML comments (`<!-- -->`) or invisible or bidirectional Unicode characters, which GitHub does not render but agents read | medium; high when the message claims a docs, formatting or typo change |
