# Configuration

truecommit works without configuration. To change it, add `.truecommit.json` at the repository root:

```json
{
  "$schema": "https://raw.githubusercontent.com/Sanchit-hub/truecommit/main/schema/truecommit.schema.json",
  "failOn": "high",
  "exclude": ["dist/**", "**/*.snap"],
  "rules": { "TC013": "off", "TC011": "high" },
  "paths": {
    "docs": ["handbook/**"],
    "tests": ["qa/**"],
    "ci": ["deploy/pipelines/**"]
  }
}
```

Unknown keys, unknown rule IDs and wrong types are errors (exit code 2), so a typo cannot silently turn a check off.

## failOn

The lowest severity that makes truecommit exit with code 1: `high` (default), `medium`, `low` or `none`. `--fail-on` on the command line and `fail-on` in the GitHub Action override it.

## exclude

Globs for files to ignore completely, as if they had not changed. Use it for generated files that are committed alongside source.

## rules

Change a rule's severity (`"low"`, `"medium"`, `"high"`) or turn it off (`"off"`). The override replaces the severity truecommit would have chosen, including its adjustments for explicit and keyword claims. See [rules.md](rules.md) for every rule.

`--disable TC013,TC017` turns rules off for one run.

## paths

Tell truecommit about files it would classify differently:

| Key | Files matching are treated as |
|---|---|
| `docs` | documentation (any change is fine under a `docs:` claim) |
| `tests` | tests (fine under a `test:` claim, and checked by TC018) |
| `ci` | CI configuration (fine under a `ci:` claim) |

Without this, truecommit recognises the usual names: `*.md`, `docs/`, `README*`, `*.test.*`, `__tests__/`, `tests/`, `.github/workflows/`, and many more. Run any check with `--verbose` to see how each changed file was classified.

## Globs

- `*` matches within one path segment, `**` across segments, `?` one character.
- A pattern that matches a folder matches everything in it: `dist` matches `dist/app.js`.
- A pattern without `/` matches the file name in any folder: `*.snap` matches `src/__snapshots__/a.snap`.
- A pattern with `/` matches from the repository root: `dist/**`.

## Which config is used

| Mode | Config |
|---|---|
| Command line, hook | `.truecommit.json` in the repository root, or `--config <file>`, or none with `--no-config` |
| GitHub Action on a pull request | `.truecommit.json` **from the base commit** |
| GitHub Action on a push | `.truecommit.json` in the checked-out commit |

On pull requests the GitHub Action ignores the pull request's own version of the file, so a pull request cannot weaken the check it is being judged by. If you set the action's `config` input, that file is read from the checkout instead; point it only at a file that pull requests cannot change without review (for example, one protected by CODEOWNERS).
