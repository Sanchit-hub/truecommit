// The checks truecommit runs. Severity here is the default; some checks raise or lower it
// depending on how explicit the claim is (a "docs:" prefix is stronger than the word "readme").

export const RULES = {
  TC001: {
    name: 'docs-claim-changes-code',
    severity: 'high',
    title: 'Says documentation only, but code changed',
    help: 'The message says the commit only touches documentation or comments (for example "docs:" or "no code changes"), but code outside comments changed. Split the code change into its own commit, or describe it in the message.'
  },
  TC002: {
    name: 'style-claim-changes-code',
    severity: 'high',
    title: 'Says formatting only, but code changed',
    help: 'The message says the commit only reformats code (for example "style:" or "run prettier"). truecommit ignores whitespace, line breaks, indentation width, quote style, semicolons and trailing commas, and still found a change that a formatter would not make.'
  },
  TC003: {
    name: 'typo-claim-too-big',
    severity: 'high',
    title: 'Says typo fix, but the change is bigger than a typo',
    help: 'A typo fix changes a few letters in some words. This commit adds, removes or rewrites more than that, or changes numbers, operators or keywords in code.'
  },
  TC004: {
    name: 'test-claim-changes-code',
    severity: 'medium',
    title: 'Says tests only, but production code changed',
    help: 'The message says the commit only touches tests, but code outside test files changed.'
  },
  TC005: {
    name: 'ci-claim-changes-code',
    severity: 'medium',
    title: 'Says CI only, but other code changed',
    help: 'The message says the commit only changes CI configuration, but source or test code changed too.'
  },
  TC006: {
    name: 'deps-claim-mismatch',
    severity: 'medium',
    title: 'Dependency or build commit does more than it says',
    help: 'The message describes a dependency or build change, but source code changed, other dependencies changed, or the new version is not the one named in the message.'
  },
  TC007: {
    name: 'version-claim-mismatch',
    severity: 'medium',
    title: 'Version bump does more than bump the version',
    help: 'A release or version-bump commit should change version fields, the changelog and lockfiles. This one changes more, or the version in the message differs from the one in the manifest.'
  },
  TC008: {
    name: 'unmentioned-files',
    severity: 'medium',
    title: 'Changes files the message does not mention',
    help: 'The message names specific files (for example "fix typo in README.md") and claims a small change, but other files changed too.'
  },
  TC009: {
    name: 'revert-mismatch',
    severity: 'medium',
    title: 'Revert is not an exact revert',
    help: 'The message says it reverts a commit, but the change is not the exact inverse of that commit. Conflict resolution can cause this; review the difference.'
  },
  TC010: {
    name: 'install-script',
    severity: 'high',
    title: 'Adds or changes a script that runs on install',
    help: 'A preinstall, install, postinstall or prepare script runs automatically on every machine that installs the package. Adding or changing one is a common supply-chain attack, so the message should say so.'
  },
  TC011: {
    name: 'binary-file',
    severity: 'medium',
    title: 'Adds or changes a binary file',
    help: 'Binary files cannot be reviewed in a diff. The xz backdoor (CVE-2024-3094) was hidden in binary "test files". Images and fonts are reported only when the message claims a formatting or typo change.'
  },
  TC012: {
    name: 'lockfile-new-host',
    severity: 'high',
    title: 'Lockfile downloads from a new host',
    help: 'The lockfile now resolves packages from a host it did not use before. Lockfile changes are rarely reviewed, and pointing a package at another server is a known way to slip in a malicious build.'
  },
  TC013: {
    name: 'infra-change',
    severity: 'low',
    title: 'Changes CI or repository policy files without saying so',
    help: 'CI workflows, CODEOWNERS, git hooks, .gitattributes, .npmrc and similar files control what runs and who reviews. The message does not mention them.'
  },
  TC014: {
    name: 'hidden-code',
    severity: 'medium',
    title: 'Adds code that is easy to miss in review',
    help: 'An added line pushes code far to the right with whitespace, or is extremely long. Both are hard to see in a diff view.'
  },
  TC015: {
    name: 'new-url-host',
    severity: 'low',
    title: 'Code now talks to a new host',
    help: 'Source code now contains a URL for a host it did not mention before. This is reported more strongly when the message claims a refactor, test, formatting or documentation change.'
  },
  TC016: {
    name: 'mode-change',
    severity: 'low',
    title: 'Changes file permissions, a symlink or a submodule',
    help: 'Making a file executable, adding a symbolic link (especially one pointing outside the repository) or moving a submodule to another commit changes what runs, without showing up as content.'
  },
  TC017: {
    name: 'vague-message',
    severity: 'low',
    title: 'Message is too vague to check',
    help: 'Messages like "update" or "fix" do not say what changed, so reviewers have to read the whole diff. truecommit cannot check them either.'
  },
  TC018: {
    name: 'refactor-changes-expectations',
    severity: 'medium',
    title: 'Says refactor, but test expectations changed',
    help: 'A refactor should not change behaviour, so existing tests should pass unchanged. This commit changes literal values in existing tests, which usually means behaviour changed.'
  },
  TC019: {
    name: 'agent-instructions',
    severity: 'low',
    title: 'Changes instructions for AI coding agents',
    help: 'Files such as CLAUDE.md, AGENTS.md, .cursorrules and .github/copilot-instructions.md are read by AI coding agents as instructions. A change the message does not mention is worth a look; text hidden from the rendered view (HTML comments, invisible characters) is reported more strongly, because people do not see it but agents do.'
  }
};

export const SEVERITY_ORDER = { low: 1, medium: 2, high: 3 };

export function lowerSeverity(sev) {
  return sev === 'high' ? 'medium' : 'low';
}

export function raiseSeverity(sev) {
  return sev === 'low' ? 'medium' : 'high';
}
