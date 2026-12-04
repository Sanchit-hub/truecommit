# truecommit

**Check that every commit does what its message says.**

[![CI](https://github.com/Sanchit-hub/truecommit/actions/workflows/ci.yml/badge.svg)](https://github.com/Sanchit-hub/truecommit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/truecommit)](https://www.npmjs.com/package/truecommit)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Reviewers trust commit messages. A commit called `docs: fix typo` gets a glance, not a review. truecommit reads the message, works out what it claims (documentation only, formatting only, a typo fix, tests only, a dependency bump, a release, a revert...) and then reads the diff to check the claim is true.

![truecommit output: a "docs: fix typo in README" commit flagged because it also changed code in src/refund.js, and a lodash bump flagged because it added a postinstall script](docs/assets/demo.svg)

It is deterministic and offline: no AI, no network, no dependencies. It runs in about 70 ms as a commit hook and checks about 50 commits a second in CI.

## Why

- **Backdoors hide behind boring messages.** The xz backdoor (CVE-2024-3094) arrived in commits that said they added test files. A one-line logic change in a commit called `docs: typo` will pass most reviews.
- **AI coding agents write commit messages now.** They are usually right, and sometimes describe what they meant to do instead of what they did. truecommit checks the description against the change, every time.
- **History is documentation.** `git log` is only useful if the messages are true. Release notes, changelogs and `git blame` all depend on it.

## Quick start

Check the last commit:

```sh
npx truecommit
```

Check every commit on your branch:

```sh
npx truecommit main..HEAD
```

Check every commit before it is made (adds a `commit-msg` hook, never overwrites an existing one):

```sh
npx truecommit --install-hook
```

Check every pull request: add `.github/workflows/truecommit.yml`:

```yaml
name: truecommit
on: [pull_request]
permissions:
  contents: read
jobs:
  truecommit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # truecommit needs the commits, not just the final tree
      - uses: Sanchit-hub/truecommit@v1
```

Findings appear as annotations on the pull request's changed files and in the job summary. The pull request title is checked too, because a squash merge records it as the commit message.

## What it checks

### Claims

When the message makes a claim, truecommit verifies it. An explicit prefix (`docs:`, `style:`, a gitmoji, a Dependabot title) is a strong claim. A keyword (`Update README`, `fix typo`) is a weaker one and is reported one level lower.

| The message says | truecommit checks | Rule |
|---|---|---|
| `docs:`, "update README", "no code changes" | Only documentation, comments and docstrings changed. String literals, tests and docs-site code are reported at lower levels. | [TC001](docs/rules.md#tc001-docs-claim-changes-code) |
| `style:`, "run prettier", "format" | Only formatting changed: whitespace, line breaks, indentation width, quote style, semicolons, trailing commas, import order. | [TC002](docs/rules.md#tc002-style-claim-changes-code) |
| "fix typo", "spelling" | Only small edits to words, strings, comments or identifiers. No numbers, keywords or operators changed. | [TC003](docs/rules.md#tc003-typo-claim-too-big) |
| `test:`, "add tests" | Production code is unchanged. | [TC004](docs/rules.md#tc004-test-claim-changes-code) |
| `ci:` | Only CI configuration changed. | [TC005](docs/rules.md#tc005-ci-claim-changes-code) |
| `build:`, `chore(deps):`, "Bump X from A to B" | No source code changed, only the named dependency changed, and it went to the named version. | [TC006](docs/rules.md#tc006-deps-claim-mismatch) |
| `chore(release): 1.2.0`, "Bump version to 1.2.0" | Only version fields, changelogs and lockfiles changed, and the version matches. | [TC007](docs/rules.md#tc007-version-claim-mismatch) |
| "fix typo in README.md" | No other files changed. | [TC008](docs/rules.md#tc008-unmentioned-files) |
| "This reverts commit abc123" | The commit is the exact inverse of abc123. | [TC009](docs/rules.md#tc009-revert-mismatch) |
| `refactor:` | Existing test assertions still expect the same values. | [TC018](docs/rules.md#tc018-refactor-changes-expectations) |

### Changes worth knowing about, whatever the message says

| Finding | Rule |
|---|---|
| A `preinstall`, `install`, `postinstall` or `prepare` script is added or changed | [TC010](docs/rules.md#tc010-install-script) |
| A binary file is added or changed (images and fonts only under formatting or typo claims) | [TC011](docs/rules.md#tc011-binary-file) |
| A lockfile starts downloading packages from a new host | [TC012](docs/rules.md#tc012-lockfile-new-host) |
| CI workflows, CODEOWNERS, git hooks, `.npmrc`, MCP or editor task files change without being mentioned | [TC013](docs/rules.md#tc013-infra-change) |
| Code is pushed far to the right with whitespace, or a line is extremely long | [TC014](docs/rules.md#tc014-hidden-code) |
| Code starts talking to a host it never mentioned | [TC015](docs/rules.md#tc015-new-url-host) |
| A file becomes executable, a symlink points outside the repository, or a submodule moves | [TC016](docs/rules.md#tc016-mode-change) |
| The message is too vague to check ("update", "wip") | [TC017](docs/rules.md#tc017-vague-message) |
| Instructions for AI coding agents (`CLAUDE.md`, `AGENTS.md`, `.cursorrules`, ...) change, especially with text hidden from the rendered view | [TC019](docs/rules.md#tc019-agent-instructions) |

Run `truecommit --list-rules` for the list, or `truecommit --explain TC001` for any rule.

## How it tells comments from code

truecommit includes a small lexer for more than 50 languages and formats (JavaScript and TypeScript, Python, Go, Rust, Java, Kotlin, C, C++, C#, Swift, Ruby, PHP, shell, SQL, YAML, TOML, HTML, CSS and more). It splits each version of each changed file into code, strings and comments, and compares the parts the claim says should not change.

It handles the cases that make this hard: template literals with nested `${}` code, regex literals that contain `/*`, Python docstrings, Rust lifetimes and raw strings, C++ raw strings, shell heredocs, YAML block scalars, and `<!--` inside HTML attribute values or `<script>` strings. Each of these is a way to make code look like a comment, and each has a regression test. Details: [docs/how-it-works.md](docs/how-it-works.md).

## Use it everywhere

| Where | How |
|---|---|
| Your terminal | `npx truecommit`, `npx truecommit main..HEAD`, `npx truecommit <commit>` |
| Before each commit | `npx truecommit --install-hook`, or [pre-commit](https://pre-commit.com), [husky](docs/integrations.md#husky) or [lefthook](docs/integrations.md#lefthook) |
| GitHub pull requests | `uses: Sanchit-hub/truecommit@v1` |
| GitLab, Jenkins, any CI | `npx truecommit "$BASE..$HEAD"` |
| A squash merge or PR title | `npx truecommit --squash "PR title" main..HEAD` |
| Your own tools | `import { checkRange } from 'truecommit'` |

pre-commit users add this to `.pre-commit-config.yaml` and run `pre-commit install --hook-type commit-msg`:

```yaml
repos:
  - repo: https://github.com/Sanchit-hub/truecommit
    rev: v1.0.0
    hooks:
      - id: truecommit
```

All recipes: [docs/integrations.md](docs/integrations.md).

## GitHub Action inputs

| Input | Default | Meaning |
|---|---|---|
| `fail-on` | `high` (or the config file's value) | Fail on findings at or above `high`, `medium`, `low`, or `none` |
| `pr-title` | `true` | Also check the pull request title against the whole change |
| `exclude` | | Globs to ignore, one per line |
| `disable` | | Rule IDs to turn off, comma-separated |
| `config` | | A config file path, or `none` |

On pull requests the configuration is read from the **base** branch, so a pull request cannot switch off its own check by editing `.truecommit.json`. The edit itself is reported (TC013).

## Configuration

Optional. Put `.truecommit.json` at the repository root:

```json
{
  "$schema": "https://raw.githubusercontent.com/Sanchit-hub/truecommit/main/schema/truecommit.schema.json",
  "failOn": "high",
  "exclude": ["dist/**", "*.snap"],
  "rules": { "TC013": "off", "TC011": "high" },
  "paths": { "docs": ["handbook/**"], "tests": ["qa/**"] }
}
```

Full reference: [docs/configuration.md](docs/configuration.md).

## Command line

```text
truecommit                          check the last commit (HEAD)
truecommit <commit>                 check one commit
truecommit <base>..<head>           check every commit in a range
truecommit --squash "<msg>" <range> check the whole range against one message
truecommit -m "<msg>"               check staged changes against a message
truecommit --message-file <file>    the same, reading the message from a file (commit-msg hooks)
truecommit --github                 in GitHub Actions: check the pull request or push

--fail-on <level>   high (default), medium, low, none
--format <format>   text (default), json, markdown, github
--config <file>, --no-config, --exclude <glob>, --disable <ids>
--quiet, --verbose, --color, --no-color, -C <dir>
--install-hook, --list-rules, --explain <id>, --help, --version
```

Exit codes: `0` passed, `1` a finding at or above `--fail-on`, `2` a usage or git error.

## Tested on real history

Before release, truecommit was run over the last 250 commits of each of four large, active open-source projects (Vite, ESLint, Flask and Axios, about 1,000 commits):

- **2 high findings**, both real: a release commit that also changed a build script, and a `docs:` commit that changed template code.
- **28 medium findings**, mostly dependency updates that also changed source code to fit the new version. These are true and worth a reviewer's glance, and do not fail the default check.
- One commit that a reviewer would want to see: a **release** commit that added an HTML comment addressed to AI agents to `AGENTS.md`. It is invisible on GitHub's rendered page and is read by every coding agent that opens the repository (TC019).

Each round of this testing fed back into the rules: documentation-site code, release commits in monorepos, Dependabot titles and import sorting all have specific handling because of it.

## Known limits

- truecommit checks **claims**. A commit called `feat: improve login` makes no narrow claim, so only the "worth knowing" checks apply to it.
- The lexers are heuristics, not compilers. Someone who studies them can still find a way to make code look like a comment. Every known trick has a test, and new ones are welcome as [security reports](SECURITY.md).
- Under a `docs:` claim, code in documentation sites and examples (`docs/`, `website/`, `examples/`) is reported as low, not high.
- In a commit-msg hook, `git commit --amend` is checked against the previous commit rather than the commit's parent. CI checks the real commit.
- It does not judge whether a change is good, only whether it is described honestly. Pair it with tests, review and tools like [GlyphGuard](https://github.com/Sanchit-hub/glyphguard) for hidden Unicode.

## FAQ

**Does it need Conventional Commits?** No. It understands Conventional Commits, gitmoji, Dependabot and Renovate titles, git's own revert and merge messages, and plain English ("Fix typo in README"). Messages it cannot read are skipped, not failed.

**Will it block my team on day one?** Only `high` findings fail by default, and those mean a message says something that is clearly untrue. Start with `fail-on: none` to watch, then tighten.

**Does it send my code anywhere?** No. It runs `git` locally and reads nothing else.

**What about merge commits?** Skipped. Their parents are checked.

## Contributing

Bug reports with a wrong verdict are the most useful contribution: use the [wrong verdict](https://github.com/Sanchit-hub/truecommit/issues/new?template=false_positive.yml) template. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © Sanchit Thareja
