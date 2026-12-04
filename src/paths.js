// What kind of file is this? Used to decide what a commit is allowed to touch.

export const KINDS = ['doc', 'docsite', 'test', 'ci', 'policy', 'lockfile', 'manifest', 'build', 'source', 'config', 'media', 'generated', 'other'];

const DOC_EXT = new Set(['md', 'mdx', 'markdown', 'rst', 'adoc', 'asciidoc', 'txt', 'textile', 'org', 'rdoc', 'pod', 'tex']);
const DOC_NAMES = /^(readme|changelog|changes|history|news|license|licence|copying|authors|contributors|contributing|code_of_conduct|security|support|governance|maintainers|notice|credits|thanks|todo|funding)(\.(md|mdx|markdown|rst|txt|adoc|asciidoc|org|textile|rdoc))?$/i;
const MEDIA_EXT = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'bmp', 'tiff', 'tif', 'heic', 'psd',
  'mp3', 'wav', 'ogg', 'flac', 'mp4', 'webm', 'mov', 'avi', 'mkv',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'pdf', 'svg'
]);

const LOCKFILES = new Set([
  'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lockb', 'bun.lock',
  'cargo.lock', 'poetry.lock', 'pipfile.lock', 'pdm.lock', 'uv.lock', 'gemfile.lock', 'go.sum',
  'composer.lock', 'mix.lock', 'pubspec.lock', 'podfile.lock', 'packages.lock.json', 'flake.lock',
  'gradle.lockfile', 'deno.lock', 'package.resolved'
]);
const MANIFESTS = new Set([
  'package.json', 'cargo.toml', 'pyproject.toml', 'pipfile', 'setup.cfg', 'go.mod', 'gemfile', 'composer.json',
  'mix.exs', 'pubspec.yaml', 'podfile', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle',
  'settings.gradle.kts', 'deno.json', 'deno.jsonc', 'environment.yml', 'requirements.in', 'project.clj',
  'stack.yaml', 'cabal.project', 'vcpkg.json', 'conanfile.txt', 'flake.nix'
]);
const REQUIREMENTS_RE = /^(requirements|constraints)([-_.][\w.-]+)?\.(txt|in)$/i;

const BUILD_NAMES = /^(makefile|gnumakefile|dockerfile|containerfile|cmakelists\.txt|justfile|taskfile\.ya?ml|rakefile|gulpfile\.[cm]?[jt]s|gruntfile\.[cm]?[jt]s|webpack\.config\.[cm]?[jt]s|rollup\.config\.[cm]?[jt]s|vite\.config\.[cm]?[jt]s|esbuild\.config\.[cm]?[jt]s|tsup\.config\.[cm]?[jt]s|babel\.config\.[cm]?[jt]s|\.babelrc(\.json)?|tsconfig([.\w-]*)?\.json|jsconfig\.json|docker-compose(\.[\w-]+)?\.ya?ml|compose(\.[\w-]+)?\.ya?ml|\.dockerignore|meson\.build|build\.zig|setup\.py|manifest\.in|\.?bazelrc|build\.bazel|workspace(\.bazel)?|module\.bazel|vercel\.json|netlify\.toml|procfile)$/i;
const TEST_CONFIG = /^(jest|vitest|karma|mocha|playwright|cypress|ava|nyc|c8|wdio|protractor)\.config\.[\w.]+$|^\.(mocharc|nycrc|c8rc)(\.[\w]+)?$|^(pytest\.ini|tox\.ini|noxfile\.py|conftest\.py|\.coveragerc|phpunit\.xml(\.dist)?|codecov\.ya?ml|\.codecov\.ya?ml)$/i;

const CI_RE = /^(\.github\/workflows\/|\.github\/actions\/|\.circleci\/|\.buildkite\/|\.gitlab\/ci\/|\.woodpecker\/|\.drone\/|\.ci\/)|^(\.gitlab-ci\.ya?ml|\.travis\.ya?ml|azure-pipelines\.ya?ml|jenkinsfile|bitbucket-pipelines\.ya?ml|appveyor\.ya?ml|\.drone\.ya?ml|\.woodpecker\.ya?ml|cloudbuild\.ya?ml|\.cirrus\.ya?ml|codemagic\.ya?ml|action\.ya?ml)$/i;
const POLICY_RE = /(^|\/)(codeowners|\.gitattributes|\.gitmodules|\.npmrc|\.yarnrc|\.yarnrc\.yml|\.pnpmfile\.cjs|pip\.conf|\.pypirc|\.pre-commit-config\.ya?ml|\.pre-commit-hooks\.ya?ml|\.lefthook\.ya?ml|lefthook\.ya?ml|dependabot\.ya?ml|renovate\.json5?|\.renovaterc(\.json)?|\.gitconfig|\.envrc)$|(^|\/)(\.husky|\.githooks|\.git-hooks|\.devcontainer)\/|(^|\/)(\.truecommit\.json|\.mcp\.json)$|(^|\/)\.claude\/(settings(\.local)?\.json|hooks\/)|(^|\/)\.cursor\/mcp\.json$|(^|\/)\.vscode\/(tasks|settings|mcp)\.json$/i;

// Folders holding the documentation website or examples: code there does not ship with the product.
const DOCSITE_RE = /(^|\/)(docs?|documentation|website|examples?|samples?|demos?)\/|(^|\/)(\.vitepress|\.docusaurus|\.storybook|docusaurus|storybook-static)\//i;
const DOC_TEMPLATE_RE = /^\.github\/(ISSUE_TEMPLATE|DISCUSSION_TEMPLATE|PULL_REQUEST_TEMPLATE)(\/|\.md$)|^\.github\/(pull_request_template|issue_template)\.md$|^\.github\/FUNDING\.yml$/i;
export const CHANGELOG_RE = /(^|\/)(changelog|changes|history|news|releases?|release[-_]notes|pre[-_]release[-_]changelog)([-_.][\w.-]*)?$/i;

const TEST_RE = /(^|\/)(tests?|__tests__|__mocks__|specs?|testdata|test-data|testing|fixtures?|__fixtures__|__snapshots__|e2e|cypress|playwright|playground)\/|(^|\/)[^/]+[._-](test|tests|spec|specs|e2e|bench)\.[^/]+$|(^|\/)test_[^/]+\.py$|(^|\/)[^/]+_test\.[^/]+$|(^|\/)[^/]+Tests?\.(java|kt|cs|swift|scala|groovy|php|m)$|\.snap$/i;

export const SOURCE_EXT = new Set([
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'vue', 'svelte', 'astro',
  'py', 'pyi', 'pyx', 'rb', 'erb', 'php', 'java', 'kt', 'kts', 'scala', 'groovy', 'gradle', 'clj', 'cljs', 'cljc', 'edn',
  'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'hxx', 'ino', 'm', 'mm', 'cs', 'fs', 'fsx', 'vb', 'go', 'rs', 'swift', 'dart',
  'zig', 'nim', 'v', 'sv', 'vhd', 'vhdl', 'lua', 'pl', 'pm', 'r', 'jl', 'ex', 'exs', 'erl', 'hrl', 'hs', 'elm', 'ml', 'mli',
  'sol', 'move', 'cairo', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'psm1', 'bat', 'cmd', 'awk', 'sed', 'tcl', 'sql', 'graphql', 'gql',
  'proto', 'thrift', 'wasm', 'wat', 'html', 'htm', 'xhtml', 'css', 'scss', 'sass', 'less', 'styl', 'hbs', 'handlebars', 'mustache',
  'ejs', 'njk', 'liquid', 'jinja', 'jinja2', 'j2', 'twig', 'pug', 'jade', 'haml', 'slim', 'coffee', 'cr', 'd', 'f90', 'f', 'for',
  'asm', 's', 'cob', 'cbl', 'pas', 'pp', 'ada', 'adb', 'ads', 'nix', 'tf', 'tfvars', 'hcl', 'bicep', 'rego', 'cue', 'dhall', 'star', 'bzl'
]);
const CONFIG_EXT = new Set(['json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'properties', 'xml', 'plist', 'env', 'editorconfig', 'csv', 'tsv']);

export function baseName(path) {
  const i = path.lastIndexOf('/');
  return i === -1 ? path : path.slice(i + 1);
}

export function extOf(path) {
  const b = baseName(path);
  const i = b.lastIndexOf('.');
  return i <= 0 ? '' : b.slice(i + 1).toLowerCase();
}

/**
 * Classify a repository path (forward slashes). `extra` holds user globs that force a kind:
 * { docs: matcher, tests: matcher, ci: matcher, generated: matcher }.
 */
export function classifyPath(path, extra = null) {
  if (extra) {
    if (extra.generated && extra.generated(path)) return 'generated';
    if (extra.docs && extra.docs(path)) return 'doc';
    if (extra.tests && extra.tests(path)) return 'test';
    if (extra.ci && extra.ci(path)) return 'ci';
  }
  const b = baseName(path);
  const lb = b.toLowerCase();
  const ext = extOf(path);
  if (DOC_TEMPLATE_RE.test(path)) return 'doc';
  if (AGENT_RE.test(path) && !/\.(json|ya?ml|toml|js|ts|py)$/i.test(path)) return 'doc';
  if (CI_RE.test(path)) return 'ci';
  if (POLICY_RE.test(path)) return 'policy';
  if (DOCSITE_RE.test(path) && !(extra && extra.tests && extra.tests(path))) {
    if (DOC_EXT.has(ext) || DOC_NAMES.test(b)) return 'doc';
    if (MEDIA_EXT.has(ext)) return 'media';
    return 'docsite';
  }
  if (LOCKFILES.has(lb)) return 'lockfile';
  if (MANIFESTS.has(lb) || REQUIREMENTS_RE.test(b) || /\.(csproj|fsproj|vbproj|gemspec|cabal|nuspec)$/i.test(b)) return 'manifest';
  if (TEST_CONFIG.test(b)) return 'test';
  if (MEDIA_EXT.has(ext)) return 'media';
  if (TEST_RE.test(path)) return 'test';
  if (/(^|\/)patches\/|\.(patch|diff)$/i.test(path)) return 'build';
  if (/\.config\.([cm]?[jt]s|json|ya?ml|toml)$/i.test(b) || /^(turbo|nx|lerna|biome|angular|rush|pnpm-workspace|\.?prettierrc|\.?eslintrc|\.?stylelintrc|\.?swcrc|\.?browserslistrc)(\.[\w]+)?$/i.test(b)) return 'build';
  if (BUILD_NAMES.test(b) || /^dockerfile[.-]/i.test(b) || /\.dockerfile$/i.test(b) || /\.(mk|cmake)$/i.test(b)) return 'build';
  if (DOC_EXT.has(ext) || DOC_NAMES.test(b) || /(^|\/)(docs?|documentation|man)\/[^/]+\.(md|mdx|rst|txt|adoc|[1-9])$/i.test(path)) return 'doc';
  if (/\.min\.(js|css)$/i.test(b) || /(^|\/)(dist|vendor|third_party|node_modules)\//.test(path)) return 'generated';
  if (SOURCE_EXT.has(ext)) return 'source';
  if (CONFIG_EXT.has(ext) || lb.startsWith('.') || /rc$/.test(lb)) return 'config';
  return 'other';
}

/** Files whose content is meant to be code (comments allowed to change under docs claims). */
export function isCodeLike(kind) {
  return kind === 'source' || kind === 'docsite' || kind === 'test' || kind === 'ci' || kind === 'build' || kind === 'config' || kind === 'policy' || kind === 'manifest' || kind === 'other' || kind === 'generated';
}

// ---------- globs (gitignore-style) ----------

function escapeRegex(ch) {
  return /[\\^$.*+?()[\]{}|]/.test(ch) ? `\\${ch}` : ch;
}

export function compileGlob(pattern) {
  let p = String(pattern).trim().replace(/\\/g, '/');
  while (p.startsWith('./')) p = p.slice(2);
  const anchored = p.startsWith('/');
  if (anchored) p = p.replace(/^\/+/, '');
  p = p.replace(/\/+$/, '');
  const hasSlash = p.includes('/');
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === '*') {
      if (p[i + 1] === '*') {
        const atSegStart = i === 0 || p[i - 1] === '/';
        const atSegEnd = i + 2 === p.length || p[i + 2] === '/';
        if (atSegStart && atSegEnd) {
          if (i + 2 === p.length) {
            re += '.*';
            i += 1;
          } else {
            re += '(?:.*/)?';
            i += 2;
          }
          continue;
        }
        re += '[^/]*';
        i += 1;
        continue;
      }
      re += '[^/]*';
    } else if (ch === '?') {
      re += '[^/]';
    } else {
      re += escapeRegex(ch);
    }
  }
  const prefix = hasSlash || anchored ? '^' : '^(?:.*/)?';
  const regex = new RegExp(`${prefix}${re}(?:/.*)?$`, 'u');
  return (relPath) => regex.test(relPath);
}

export function createMatcher(patterns) {
  if (!patterns || patterns.length === 0) return null;
  const matchers = patterns.map(compileGlob);
  return (relPath) => matchers.some((m) => m(relPath));
}

// Files that instruct AI coding agents. They read as documentation but steer what agents do.
const AGENT_RE = /(^|\/)(CLAUDE|AGENTS|AGENT|GEMINI|COPILOT|CONVENTIONS)\.md$|(^|\/)\.cursorrules$|(^|\/)\.cursor\/rules\/|(^|\/)\.github\/(copilot-instructions\.md|instructions\/|prompts\/|chatmodes\/)|(^|\/)\.windsurfrules$|(^|\/)\.windsurf\/rules\/|(^|\/)\.clinerules|(^|\/)\.roo(rules|\/rules)|(^|\/)\.claude\/(commands|agents|skills|rules)\/|(^|\/)\.aider\.conf|(^|\/)\.junie\/guidelines\.md$/i;

export function isAgentInstructions(path) {
  return AGENT_RE.test(path);
}
