# Integrations

truecommit is a single command with no dependencies, so it fits anywhere you can run `node` (18.17 or newer) inside a git checkout.

- [GitHub Actions](#github-actions)
- [Commit-msg hook](#commit-msg-hook)
- [pre-commit](#pre-commit)
- [husky](#husky)
- [lefthook](#lefthook)
- [GitLab CI](#gitlab-ci)
- [Any other CI](#any-other-ci)
- [Library API](#library-api)

## GitHub Actions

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
          fetch-depth: 0
      - uses: Sanchit-hub/truecommit@v1
        with:
          fail-on: high   # or medium, low, none
          pr-title: true  # also check the PR title against the whole change
```

`fetch-depth: 0` matters: the default checkout has one commit and no history, so there is nothing to compare.

What the action does:

- **On `pull_request`:** checks each commit between the merge base and the pull request head, and (with `pr-title: true`) the pull request title against the combined change, because a squash merge uses it as the commit message.
- **On `push`:** checks each new commit in the push.
- Writes findings as annotations on the changed lines and a table to the job summary.
- Reads `.truecommit.json` from the **base** commit of a pull request, so the pull request cannot relax its own check. A change to the config is reported by TC013.
- Commit messages and file names are treated as untrusted: workflow commands are disabled while truecommit prints, and everything in the summary is escaped.

To pin an exact version, use a tag (`@v1.0.1`) or a commit SHA.

## Commit-msg hook

```sh
npx truecommit --install-hook
```

This writes `.git/hooks/commit-msg` (or the folder set by `core.hooksPath`). It never overwrites an existing hook; if you have one, add this line to it instead:

```sh
npx --no-install truecommit --message-file "$1" || exit 1
```

The hook uses `./node_modules/.bin/truecommit` if the project installs it, then `truecommit` on your `PATH`. If neither is there it prints a warning and lets the commit through.

When a check fails, your message is kept in `.git/COMMIT_EDITMSG`. Fix the message (or split the commit) and run `git commit -e -F .git/COMMIT_EDITMSG`, or skip the check once with `git commit --no-verify`.

## pre-commit

`.pre-commit-config.yaml`:

```yaml
repos:
  - repo: https://github.com/Sanchit-hub/truecommit
    rev: v1.0.1
    hooks:
      - id: truecommit
```

Install the commit-msg hook type, which pre-commit does not install by default:

```sh
pre-commit install --hook-type commit-msg
```

## husky

```sh
npm install --save-dev truecommit
echo 'npx --no-install truecommit --message-file "$1"' > .husky/commit-msg
```

## lefthook

`lefthook.yml`:

```yaml
commit-msg:
  commands:
    truecommit:
      run: npx --no-install truecommit --message-file {1}
```

## GitLab CI

```yaml
truecommit:
  image: node:22
  stage: test
  variables:
    GIT_DEPTH: 0
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
  script:
    - git fetch origin "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"
    - npx truecommit "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME..HEAD"
    - npx truecommit --squash "$CI_MERGE_REQUEST_TITLE" "origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME..HEAD"
```

Add `--format markdown > truecommit.md` if you want a report to attach or post.

## Any other CI

Fetch full history, then check the range:

```sh
npx truecommit "$BASE_SHA..$HEAD_SHA"
```

Useful flags:

- `--format json` for machine-readable output ([schema below](#json-output)).
- `--format markdown` for a report to post as a comment.
- `--fail-on medium` to be stricter, `--fail-on none` to report only.

Exit codes: `0` passed, `1` findings at or above `--fail-on`, `2` usage or git error.

### JSON output

```json
{
  "tool": "truecommit",
  "version": "1.0.0",
  "failOn": "high",
  "failed": true,
  "summary": { "high": 2, "medium": 1, "low": 0, "commits": 4, "mismatches": 1 },
  "results": [
    {
      "id": "0dc80fb...",
      "subject": "docs: fix typo in README",
      "verdict": "mismatch",
      "claims": [{ "kind": "docs", "explicit": true, "source": "docs:", "label": "documentation only" }],
      "findings": [{ "rule": "TC001", "name": "docs-claim-changes-code", "severity": "high", "message": "...", "file": "src/refund.js", "line": 3, "excerpt": "..." }],
      "files": [{ "path": "src/refund.js", "status": "M", "kind": "source" }]
    }
  ]
}
```

`verdict` is `mismatch`, `verified` (every claim checked and held), `unchecked` (no claim to check) or `skipped` (merge commits).

## Library API

```js
import { checkCommit, checkRange, checkSquash, checkStaged, loadRepoConfig } from 'truecommit';

const config = loadRepoConfig(process.cwd()) ?? {};
for (const r of checkRange(process.cwd(), 'origin/main..HEAD', { config })) {
  if (r.verdict === 'mismatch') console.log(r.id, r.subject, r.findings);
}
```

Lower-level pieces are exported too: `parseMessage(message)` returns the claims a message makes, `analyze(parsed, changes, options)` checks claims against a list of file changes without git, and `tokenize(text, family)` is the lexer. Types are in `src/index.d.ts`.
