# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.1] - 2026-12-12

### Fixed

- The GitHub Action's description is now short enough for a GitHub Marketplace listing (125 characters at most).

## [1.0.0] - 2026-12-05

First release.

### Added

- Claim checks: documentation only (TC001), formatting only (TC002), typo fix (TC003), tests only (TC004), CI only (TC005), dependency or build change (TC006), version bump (TC007), named files only (TC008), exact revert (TC009), refactor keeps test expectations (TC018).
- Checks on every commit: install scripts (TC010), binary files (TC011), new lockfile hosts (TC012), CI and policy files (TC013), code hidden off-screen (TC014), new URL hosts (TC015), file modes, symlinks and submodules (TC016), vague messages (TC017), AI agent instruction files (TC019).
- Message parsing for Conventional Commits, gitmoji, Dependabot and Renovate titles, git revert and merge messages, and plain English.
- A heuristic lexer for about 30 language families, with regression tests for known ways to disguise code as comments.
- Command line: single commits, ranges, staged changes (`-m`, `--message-file`), squash and pull request titles (`--squash`), `--install-hook`, `--list-rules`, `--explain`.
- Output formats: text, JSON, Markdown and GitHub Actions annotations.
- GitHub Action with pull request title checking; configuration is read from the base branch.
- pre-commit hook definition, `.truecommit.json` configuration with a JSON schema, and TypeScript types for the library API.

[Unreleased]: https://github.com/Sanchit-hub/truecommit/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/Sanchit-hub/truecommit/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/Sanchit-hub/truecommit/releases/tag/v1.0.0
