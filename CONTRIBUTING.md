# Contributing to truecommit

Thanks for helping. Wrong-verdict reports, new ways to hide code, and pull requests are all welcome.

## Reporting

- **A wrong verdict?** Open a [wrong verdict report](https://github.com/Sanchit-hub/truecommit/issues/new?template=false_positive.yml). Include the commit message and the smallest diff that reproduces it (`git show <sha>` output, or a link to a public commit). A finding on an honest commit is a bug, and these reports matter most.
- **A way to make code look like a comment, string or formatting change (a bypass)?** Report it privately through the repository's **Security** tab, as described in [SECURITY.md](SECURITY.md).
- **A bug or an idea?** Open an [issue](https://github.com/Sanchit-hub/truecommit/issues/new/choose).

## Development

You need Node.js 18.17 or newer and git. There are no dependencies to install.

```sh
git clone https://github.com/Sanchit-hub/truecommit.git
cd truecommit
npm test
```

Run your local copy against any repository:

```sh
node bin/truecommit.js -C ../some-repo HEAD~50..HEAD --verbose
```

Layout:

| Path | What it is |
|---|---|
| `bin/truecommit.js` | Command-line interface, hook installer, GitHub mode |
| `src/message.js` | Reads a commit message and lists its claims |
| `src/paths.js` | Classifies each file (doc, test, source, ci, ...) |
| `src/lexer.js` | Splits files into code, strings and comments |
| `src/analyze.js` | Checks claims against the change; all rules |
| `src/rules.js` | Rule IDs, default severities and help text |
| `src/git.js` | git plumbing |
| `src/format.js` | text, JSON, Markdown and GitHub output |
| `test/` | Tests (`node:test`, real temporary git repositories) |
| `docs/` | User documentation |

## Pull requests

1. Add a test that fails without your change. For a new check, add an honest commit that must stay clean next to the dishonest one.
2. Prefer fewer findings. A rule that fires on honest commits will be switched off, so new checks should stay quiet on real history. Try them on a few hundred commits of a large project before proposing them.
3. Keep it dependency-free, offline and deterministic.
4. Update `CHANGELOG.md` under "Unreleased", and the docs if behaviour changes.

## Releasing (maintainers)

1. Move the "Unreleased" notes in `CHANGELOG.md` under a new version heading and update `version` in `package.json`.
2. Commit, then tag and push: `git tag v1.2.3 && git push origin main v1.2.3`.
3. The release workflow runs the tests, creates the GitHub release, moves the `v1` tag used by the GitHub Action, and publishes to npm through npm trusted publishing (no token needed; set up once in the package settings on npmjs.com).

## Code of conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). Be kind and assume good intent.
