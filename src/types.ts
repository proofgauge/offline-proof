export type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';
export type PassMode = 'normal' | 'offline';
export type ReportFormat = 'json' | 'md' | 'html';
export type HostClass = 'public' | 'loopback' | 'private-network' | 'unknown';

/** One attempt by the page to reach something outside the audited target. */
export interface NetworkAttempt {
  pass: PassMode;
  /** Milliseconds since the pass started. */
  t: number;
  /** http = request seen by the browser, websocket = WebSocket opening, api = in-page API call (beacon, EventSource, WebRTC ...) */
  channel: 'http' | 'websocket' | 'api';
  /** Resource type (script, stylesheet, font, image, fetch, xhr, document ...) or API name. */
  kind: string;
  method?: string;
  /** Sanitized URL: no query string, no fragment, no user info, long tokens redacted. */
  url: string;
  host: string;
  hostClass: HostClass;
  /** What happened to the attempt, e.g. "blocked (offline)" or "answered by local stub; never left this machine". */
  outcome: string;
  /** True when it happened while a scenario step was running (or right after). */
  duringStep?: number;
}

export interface DeclaredDependency {
  kind: string;
  /** How it was found, e.g. "script[src]", "@font-face", "link[rel=preconnect]". */
  source: string;
  url: string;
  host: string;
  hostClass: HostClass;
}

export interface JsError {
  pass: PassMode;
  t: number;
  type: 'pageerror' | 'console.error' | 'crash';
  message: string;
}

export interface StepResult {
  index: number;
  action: string;
  label?: string;
  selector?: string;
  status: 'ok' | 'failed' | 'skipped';
  error?: string;
  ms: number;
}

export interface DownloadRecord {
  step: number | null;
  filename: string;
  bytes: number;
  sha256: string;
}

export interface PageSnapshot {
  url: string;
  title: string;
  textLength: number;
  elementCount: number;
  navigatorOnLine: boolean;
  csp: string | null;
}

export interface PassResult {
  mode: PassMode;
  completed: boolean;
  loaded: boolean;
  loadMs: number | null;
  loadError: string | null;
  observedMs: number;
  attempts: NetworkAttempt[];
  pageErrors: JsError[];
  consoleErrors: JsError[];
  localFailures: { url: string; error: string }[];
  localRequests: number;
  snapshot: PageSnapshot | null;
  steps: StepResult[];
  downloads: DownloadRecord[];
  serviceWorkerRegistrations: string[];
  dialogs: number;
  popups: number;
  internalErrors: string[];
  screenshot?: string;
}

export interface Finding {
  severity: 'fail' | 'inconclusive' | 'warn' | 'info';
  code: string;
  message: string;
}

export interface HashedFile {
  path: string;
  bytes: number;
  sha256: string;
}

export interface TargetInfo {
  /** As given on the command line, with the home directory replaced by "~". */
  input: string;
  type: 'file' | 'directory' | 'url';
  entry: string;
  /** How the page was opened: file:// or a temporary local server on 127.0.0.1. */
  openedAs: 'file' | 'local-server' | 'local-url';
  sha256: string | null;
  sha256Note: string;
  files: HashedFile[];
  filesTruncated: boolean;
}

export interface SourceMention {
  host: string;
  count: number;
  example: string;
}

export interface AuditOptions {
  target: string;
  scenarioPath?: string;
  waitMs: number;
  settleMs: number;
  timeoutMs: number;
  entry?: string;
  serve: boolean;
  passes: PassMode[];
  online: 'stub' | 'live';
  serviceWorkers: 'block' | 'allow';
  browser: 'chromium' | 'chrome' | 'msedge';
  executablePath?: string;
  headed: boolean;
  strict: boolean;
  screenshotDir?: string;
  commandLine?: string;
}

export interface AuditReport {
  tool: { name: 'offline-proof'; version: string; reportSchema: 1 };
  verdict: Verdict;
  verdictReason: string;
  startedAt: string;
  durationMs: number;
  target: TargetInfo;
  conditions: {
    passes: PassMode[];
    normalNetwork: string;
    offlineMethod: string;
    serviceWorkers: string;
    waitMs: number;
    settleMs: number;
    timeoutMs: number;
    scenario: { name: string; steps: number; sha256: string } | null;
    strict: boolean;
    commandLine: string;
  };
  environment: {
    browser: string;
    browserVersion: string;
    automation: string;
    node: string;
    os: string;
    arch: string;
  };
  findings: Finding[];
  passes: PassResult[];
  declaredDependencies: DeclaredDependency[];
  outboundLinks: number;
  sourceMentions: SourceMention[];
  /** Network-capable APIs that appear in the source text. */
  sourceApiMentions: string[];
  unverified: string[];
  notes: string[];
}
