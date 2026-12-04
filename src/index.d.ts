export type Severity = 'low' | 'medium' | 'high';
export type FailOn = Severity | 'none';
export type RuleSetting = Severity | 'off';
export type ClaimKind = 'docs' | 'style' | 'typo' | 'test' | 'ci' | 'build' | 'deps' | 'version' | 'revert' | 'refactor' | 'nocode';
export type FileKind = 'doc' | 'docsite' | 'test' | 'ci' | 'policy' | 'lockfile' | 'manifest' | 'build' | 'source' | 'config' | 'media' | 'generated' | 'other';

export interface Claim {
  kind: ClaimKind;
  /** true when the claim comes from an explicit prefix such as "docs:"; false for keywords. */
  explicit: boolean;
  source: string;
  label?: string;
}

export interface ParsedMessage {
  message: string;
  subject: string;
  body: string;
  type: string | null;
  scope: string | null;
  breaking: boolean;
  claims: Claim[];
  mentions: string[];
  version: string | null;
  depName: string | null;
  depFrom: string | null;
  depTo: string | null;
  revertOf: string | null;
  merge: boolean;
  vague: boolean;
}

export interface Change {
  path: string;
  oldPath?: string;
  status: 'A' | 'M' | 'D' | 'R' | 'C' | 'T';
  before: string | null;
  after: string | null;
  beforeBinary?: boolean;
  afterBinary?: boolean;
  beforeLarge?: boolean;
  afterLarge?: boolean;
  oldMode?: string;
  newMode?: string;
}

export interface Finding {
  rule: string;
  name: string;
  severity: Severity;
  message: string;
  file: string | null;
  line: number | null;
  oldLine: number | null;
  excerpt: string;
  note: string | null;
}

export interface FileSummary {
  path: string;
  oldPath?: string;
  status: Change['status'];
  kind: FileKind;
  binary?: boolean;
}

export interface Analysis {
  claims: Claim[];
  findings: Finding[];
  files: FileSummary[];
  verdict: 'verified' | 'mismatch' | 'unchecked' | 'skipped';
  skipped?: string;
}

export interface Result extends Analysis {
  id: string | null;
  label?: string;
  author?: string;
  date?: string;
  subject: string;
  message: string;
  range?: string;
}

export interface Config {
  failOn?: FailOn;
  exclude?: string[];
  rules?: Record<string, RuleSetting>;
  paths?: { docs?: string[]; tests?: string[]; ci?: string[] };
}

export interface AnalyzeOptions {
  rules?: Record<string, RuleSetting> | null;
  exclude?: ((path: string) => boolean) | null;
  paths?: { docs?: ((p: string) => boolean) | null; tests?: ((p: string) => boolean) | null; ci?: ((p: string) => boolean) | null };
  revert?: { target: string; found: boolean; exact?: boolean; extraFiles?: string[]; missingFiles?: string[] };
}

export interface Rule {
  name: string;
  severity: Severity;
  title: string;
  help: string;
}

export const RULES: Record<string, Rule>;
export const SEVERITY_ORDER: Record<Severity, number>;
export const CONFIG_FILE_NAME: '.truecommit.json';

export function parseMessage(raw: string): ParsedMessage;
export function cleanMessage(raw: string): string;
export function analyze(parsed: ParsedMessage, changes: Change[], opts?: AnalyzeOptions): Analysis;
export function classifyPath(path: string): FileKind;

export function checkCommit(cwd: string, rev: string, opts?: { config?: Config; message?: string | null }): Result;
export function checkRange(cwd: string, range: string, opts?: { config?: Config }): Result[];
export function checkSquash(cwd: string, range: string, message: string, opts?: { config?: Config }): Result;
export function checkStaged(cwd: string, message: string, opts?: { config?: Config }): Result;

export function normalizeConfig(raw: unknown, source?: string): Config;
export function loadConfigFile(path: string): Config | null;
export function loadConfigAt(cwd: string, rev: string): Config;
export function loadRepoConfig(cwd: string): Config | null;
export function analysisOptions(config?: Config): AnalyzeOptions;
