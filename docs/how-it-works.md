# How it works

truecommit does four things for each commit: read the message, read the change, classify each file, and compare.

## 1. Read the message

The message parser turns a commit message into a list of **claims**. Each claim has a kind and a strength:

| Source | Example | Strength |
|---|---|---|
| Conventional Commit type | `docs:`, `style(api):`, `test:`, `ci:`, `build:`, `refactor:` | explicit |
| Conventional Commit `chore` scope | `chore(deps):`, `chore(release):`, `chore(docs):` | explicit |
| gitmoji | 📝 docs, 🎨 style, ✏️ typo, ✅ test, 👷 ci, ⬆️ deps, 🔖 release | explicit |
| Dependabot and Renovate titles | `Bump lodash from 4.17.20 to 4.17.21` | explicit |
| git's own messages | `This reverts commit <sha>.`, `Merge branch ...` | explicit |
| Keywords | "Update README", "fix typo", "run prettier", "add tests" | keyword |

Keyword claims are reported one severity level lower, and they are dropped when they would be unfair:

- the subject lists several changes ("fix typo and handle null input", "docs, tests"), or
- the type says the commit changes behaviour (`feat:`, `fix:`, `perf:`, `refactor:`, `security:`), as in `fix: handle empty README`. Typo keywords are the exception: `fix: typo in error message` is the usual way to write a typo fix, so it is still checked.

The parser also collects the version (`1.2.0`), the dependency name and versions, and any file names in the subject, which some rules use.

## 2. Read the change

truecommit uses git plumbing commands only, so it does not depend on your git configuration, diff drivers or aliases:

- `git diff-tree -M -z --raw` for the list of changed files, modes and renames;
- `git cat-file --batch` for the contents before and after;
- `git diff-index --cached` for staged changes in a hook;
- `git patch-id --stable` to compare reverts.

Files over 2 MB are treated as large and are not lexed. A file with a NUL byte is binary.

## 3. Classify each file

Each path gets one kind: `doc`, `docsite`, `test`, `ci`, `policy`, `lockfile`, `manifest`, `build`, `source`, `config`, `media`, `generated` or `other`. The order of the checks matters, for example:

- `docs/api.md` is `doc`, but `docs/.vitepress/config.ts` and `examples/server.js` are `docsite`: code, but code that only affects documentation.
- `CLAUDE.md` and `.cursorrules` are `doc`, and TC019 watches them separately.
- `security.py` is `source` even though `SECURITY.md` is `doc`.
- `vite.config.ts` is `build`, `jest.config.js` is `test`, `package.json` is `manifest`.
- `.github/workflows/*.yml` is `ci`; `CODEOWNERS`, `.npmrc`, `.mcp.json` and `.vscode/tasks.json` are `policy`.

`paths` in the [configuration](configuration.md#paths) adds your own patterns, checked first.

## 4. Compare

### The lexer

For each source file, truecommit splits the old and new text into tokens of four kinds: **code**, **string**, **comment** and (for indentation-sensitive files) **indent**. It picks rules for the language from the file name, covering about 30 language families: C-like (JavaScript, TypeScript, C, C++, Java, Kotlin, C#, Swift, Go, Rust, PHP, Dart, Solidity, ...), Python, Ruby, Perl, shell, PowerShell, batch, SQL, Lua, Haskell, the ML family, Lisps, Erlang, TeX, CSS and SCSS, HTML and templates, JSON, YAML, TOML and INI.

It is not a parser. It is enough to know whether a character is inside a comment or a string, and it is careful exactly where that is hard, because each hard case is a way to hide code:

| Case | Why it matters |
|---|---|
| `/` as division or a regex | A regex such as `/\/*/` would otherwise open a comment and hide everything after it |
| Template literals with `${ ... }` | Code inside `${}` is code, even inside a string |
| Python docstrings | A string on its own line is documentation, so `docs:` may change it |
| Rust lifetimes (`'a`) and raw strings (`r#"..."#`) | A lifetime is not the start of a character literal |
| C++ raw strings (`R"x(...)x"`), C# verbatim strings | `"` and `*/` inside them do not end anything |
| Go raw strings (`` `...` ``) | Same |
| Heredocs (shell, Ruby, Perl, PHP) | `#` inside a heredoc is text, not a comment |
| YAML block scalars (`run: \|`) | Shell code inside a CI step is a string, not a YAML comment |
| HTML attributes and `<script>` | `<!--` inside `title="..."` or a JavaScript string does not start a comment |

Each case has a regression test in `test/lexer.test.js` that tries to use it to hide a code change under a `docs:` message.

### The comparisons

- **docs:** the sequence of code and string tokens must be identical; only comments may differ. If only strings differ, the finding is medium instead of high.
- **style:** code tokens are compared after removing whitespace, semicolons, trailing commas and quote differences, with import statements sorted. For Python, YAML and other indentation-sensitive files, the indentation structure (which lines are nested in which) must be the same, but the width may change.
- **typo:** changed lines are paired, split into words, and each pair of words must be within a small edit distance. Numbers, keywords and operators in code must not change.
- **test, ci, deps, version:** each file's kind must be one the claim allows, with exceptions such as version strings in source during a dependency bump.
- **refactor:** assertions in existing test files are matched by shape, and their literal values must not change.

The "always" rules look at specific things: `package.json` scripts, lockfile URLs, file modes, added lines with long whitespace runs, URL hosts in string literals, and agent instruction files.

## Performance

A commit-msg hook run takes about 70 ms. Checking history runs at about 50 commits a second on large repositories, most of it spent in git. Text diffs use a longest-common-subsequence algorithm with a size cap, so a huge rewrite is compared line by line without running out of memory.

## Limits

- The lexer is heuristic. A file type it does not know has no comments to separate, so under a `docs:` claim any change to it counts as code, and under `style:` any change other than whitespace does (stricter, not looser).
- truecommit cannot tell whether a change is correct, only whether it matches its description.
- In a commit-msg hook, `git commit --amend` is compared against the commit being amended, not its parent.
- Shallow clones lack the history truecommit needs. Use `fetch-depth: 0` in CI.
