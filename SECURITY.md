# Security policy

truecommit checks that commits are described honestly, so a way to hide a code change from it counts as a vulnerability: for example, code that the lexer reads as a comment or string, a change that passes as formatting, or a pull request that weakens its own check. So do crashes, hangs or very slow runs on crafted repositories, and output that crafted commit messages or file names can use to inject GitHub workflow commands or Markdown.

## Reporting

Please report vulnerabilities privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability**. Do not open a public issue for an unfixed bypass.

Include the commit message, the smallest before-and-after files that reproduce it, the command you ran, and what you expected. A script that builds the repository (`git init`, write files, `git commit`) is ideal.

## What to expect

This is a small project maintained in spare time. Reports are acknowledged as soon as possible, fixes are released with a regression test, and reporters are credited unless they ask not to be.

## Scope and known limits

The README's "Known limits" section lists gaps that are already documented. truecommit checks claims; a commit whose message makes no narrow claim (`feat: improve login`) is not expected to be caught. New ways around the documented limits are still welcome.

## Supported versions

Security fixes are released for the latest 1.x version. Please upgrade before reporting.
