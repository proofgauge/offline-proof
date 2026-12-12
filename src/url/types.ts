import type { Category } from './trackers.js';
import type { CanaryFormat } from './canary.js';

export type UrlVerdict = 'NO_CANARY_LEAK' | 'POST_INPUT_NETWORK_ACTIVITY' | 'CANARY_LEAKED' | 'INCONCLUSIVE';
export type UrlLevel = 'PASS' | 'WARN' | 'FAIL' | 'INCONCLUSIVE';
export type SubCode =
  | 'NO_INPUT_FOUND' | 'INPUT_NOT_ACCEPTED' | 'NO_FILE_INPUT' | 'UNSUPPORTED_FILE_TYPE' | 'NO_REACTION'
  | 'PAGE_NOT_LOADED' | 'BOT_CHALLENGE' | 'LOGIN_WALL' | 'REDIRECTED_AWAY' | 'SW_BLIND_SPOT' | 'WORKER_BLIND_SPOT'
  | 'RATE_LIMITED' | 'INSPECTION_ERROR';
export type EvClass = 'leak' | 'suspicious' | 'baseline' | 'lazy-asset' | 'navigation' | 'page-load';
export type Lang = 'en' | 'ja';

export interface EvidenceHit {
  canary: string;
  kind: 'token' | 'partial' | 'derived' | 'file-hash' | 'file-bytes';
  variant: string;
  /** url path / url query "key" / header "name" / body / websocket frame / page API payload */
  where: string;
  chain: string[];
  snippet?: string;
}

export interface NetEvent {
  id: number;
  /** ms since the run started */
  t: number;
  phase: 'A' | 'B';
  channel: 'http' | 'websocket-open' | 'websocket-frame' | 'page-api' | 'worker';
  method?: string;
  /** Sanitized: no query values, no fragment, no user info. */
  url: string;
  host: string;
  party: 'first' | 'third';
  category?: Category;
  trackerName?: string;
  type: string;
  bodyBytes: number;
  hits: EvidenceHit[];
  cls: EvClass;
  reasons: string[];
  held: boolean;
  opaque?: boolean;
  observedBy: ('network' | 'page-hook' | 'worker-hook')[];
  inIdle?: boolean;
  fromServiceWorker?: boolean;
  blockedPrivate?: boolean;
}

export interface CanaryRecord {
  id: 'text' | 'file';
  token: string;
  marker: string;
  format?: CanaryFormat;
  fileName?: string;
  fileKind?: string;
  fileBytes?: number;
  fileSha256?: string;
  filePath?: string;
}

export interface InputCoverage {
  requested: boolean;
  status: 'confirmed' | 'not-accepted' | 'not-found' | 'not-requested' | 'unsupported-type';
  target?: string;
  method?: string;
  note?: string;
}

export interface PhaseAHost { host: string; party: 'first' | 'third'; category: string; name?: string; requests: number; types: string[] }

export interface UrlFinding { level: 'fail' | 'warn' | 'inconclusive' | 'info'; code: string; en: string; ja: string }

export interface UrlReport {
  tool: { name: 'offline-proof'; version: string; reportKind: 'url-canary'; reportSchema: 1 };
  kind: 'url-canary';
  verdict: UrlVerdict;
  level: UrlLevel;
  subCode: SubCode | null;
  reason: { en: string; ja: string };
  exitCode: number;
  startedAt: string;
  durationMs: number;
  target: { input: string; finalUrl: string; site: string; httpStatus: number | null };
  mode: 'auto' | 'scenario' | 'assisted';
  conditions: {
    canary: string; canaryFormat: string; forward: 'hold' | 'live'; serviceWorkers: 'block' | 'allow';
    idleMs: number; waitMs: number; settleMs: number; flushMs: number; timeoutMs: number; autoClick: boolean;
    selector: string | null; fileSelector: string | null; clicks: string[]; submitKey: string | null;
    strict: boolean; allowPrivate: boolean; scenario: string | null; commandLine: string;
  };
  environment: { browser: string; browserVersion: string; automation: string; node: string; os: string; arch: string };
  canaries: CanaryRecord[];
  coverage: { text: InputCoverage; file: InputCoverage; clicked: string | null; reacted: boolean; reactionSignals: string[] };
  phaseA: {
    loadMs: number | null; hosts: PhaseAHost[]; firstPartyHosts: number; thirdPartyHosts: number; requests: number;
    categories: Record<string, number>; cookieNames: string[]; storageKeys: string[]; cspHeader: boolean;
    iframes: number; consentBannerLikely: boolean; serviceWorkerAttempted: boolean; webSockets: number;
  };
  phaseB: {
    startedAtMs: number | null; inputConfirmedAtMs: number | null; flushAtMs: number | null; endedAtMs: number;
    events: NetEvent[]; leaks: number; suspicious: number; lazyAssets: number; baseline: number; navigations: number; held: number;
  };
  timeline: { loadAt: number | null; idleStart: number | null; idleEnd: number | null; inputStart: number | null; inputConfirmed: number | null; flushAt: number | null; end: number };
  findings: UrlFinding[];
  limits: { en: string[]; ja: string[] };
  notes: { en: string[]; ja: string[] };
}
