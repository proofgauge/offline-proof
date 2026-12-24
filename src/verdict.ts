import type { AuditReport, DeclaredDependency, Finding, PassResult, SourceMention, Verdict } from './types.js';

const FAIL_DEP_KINDS = new Set(['script', 'stylesheet', 'font', 'image', 'media', 'frame', 'object', 'manifest', 'connection-hint', 'document', 'preload', 'fetch', 'style', 'audio', 'video', 'track', 'worker']);

function hostsOf(list: { host: string }[]): string {
  const hs = [...new Set(list.map((x) => x.host).filter(Boolean))];
  return hs.slice(0, 5).join(', ') + (hs.length > 5 ? ' and ' + (hs.length - 5) + ' more' : '');
}

export function evaluate(passes: PassResult[], deps: DeclaredDependency[], mentions: SourceMention[], opts: { strict: boolean; hasScenario: boolean; serviceWorkers: string; waitMs: number; apiMentions?: string[] }): { verdict: Verdict; reason: string; findings: Finding[] } {
  const f: Finding[] = [];
  const normal = passes.find((p) => p.mode === 'normal');
  const offline = passes.find((p) => p.mode === 'offline');

  for (const p of passes) {
    if (p.attempts.length) {
      const sent = p.attempts.filter((a) => /real network/.test(a.outcome)).length;
      const held = p.attempts.filter((a) => /never left this machine/.test(a.outcome)).length;
      const tail = sent
        ? sent + ' were sent to the real network (--online live).'
        : held === p.attempts.length
          ? 'offline-proof stopped or stubbed every one, so none left this machine; a failed or blocked attempt still counts.'
          : (p.attempts.length - held) + ' used a channel offline-proof cannot intercept (WebRTC / WebTransport) or were refused by the browser; browser DNS and non-proxied UDP were disabled for this pass.';
      f.push({
        severity: 'fail', code: 'EXTERNAL_COMMUNICATION_ATTEMPT',
        message: p.attempts.length + ' attempt(s) to reach something outside the target during the ' + p.mode + ' pass (' + hostsOf(p.attempts) + '). ' + tail,
      });
    }
  }
  const hard = deps.filter((d) => FAIL_DEP_KINDS.has(d.kind));
  if (hard.length) {
    const kinds = [...new Set(hard.map((d) => d.kind))].join(', ');
    f.push({ severity: 'fail', code: 'EXTERNAL_DEPENDENCY_DECLARED', message: hard.length + ' external dependency reference(s) in the page (' + kinds + ') pointing to ' + hostsOf(hard) + '.' });
  }
  const soft = deps.filter((d) => !FAIL_DEP_KINDS.has(d.kind));
  if (soft.length) {
    f.push({ severity: 'warn', code: 'EXTERNAL_TARGET_ON_ACTION', message: soft.length + ' element(s) would contact ' + hostsOf(soft) + ' when used (' + [...new Set(soft.map((d) => d.source))].join(', ') + '). Not triggered during this run.' });
  }

  for (const p of passes) {
    if (p.internalErrors.length) f.push({ severity: 'inconclusive', code: 'INSPECTION_ERROR', message: 'The ' + p.mode + ' pass hit an inspection error: ' + p.internalErrors[0] });
  }
  if (offline) {
    if (!offline.loaded) {
      if (normal && normal.loaded) f.push({ severity: 'fail', code: 'OFFLINE_START_FAILED', message: 'The page loaded in the normal pass but not in the offline pass: ' + (offline.loadError || 'unknown error') });
      else f.push({ severity: 'inconclusive', code: 'TARGET_NOT_LOADED', message: 'The page did not finish loading' + (normal ? ' in either pass' : '') + ': ' + (offline.loadError || 'unknown error') + '. Not loading is never treated as a pass.' });
    }
  }
  if (normal && !normal.loaded && offline && offline.loaded) {
    f.push({ severity: 'inconclusive', code: 'COMPARISON_INCOMPLETE', message: 'The normal pass did not load (' + (normal.loadError || 'unknown') + '), so the offline result has no baseline.' });
  }
  if (normal && !offline && !normal.loaded) f.push({ severity: 'inconclusive', code: 'TARGET_NOT_LOADED', message: 'The page did not finish loading: ' + (normal.loadError || 'unknown error') });

  if (offline?.loaded && normal?.loaded && offline.snapshot && normal.snapshot) {
    if (offline.snapshot.textLength === 0 && normal.snapshot.textLength > 0) {
      f.push({ severity: 'fail', code: 'OFFLINE_BLANK_PAGE', message: 'The page shows no text offline but ' + normal.snapshot.textLength + ' characters in the normal pass.' });
    } else if (normal.snapshot.textLength > 0 && offline.snapshot.textLength < normal.snapshot.textLength * 0.5) {
      f.push({ severity: 'warn', code: 'OFFLINE_CONTENT_REDUCED', message: 'The offline page shows less than half the text of the normal pass (' + offline.snapshot.textLength + ' vs ' + normal.snapshot.textLength + ' characters).' });
    }
  }

  const msgs = (p?: PassResult) => new Set((p?.pageErrors || []).map((e) => e.message));
  if (offline && normal) {
    const n = msgs(normal);
    const offOnly = offline.pageErrors.filter((e) => !n.has(e.message));
    const both = offline.pageErrors.filter((e) => n.has(e.message));
    if (offOnly.length) f.push({ severity: 'fail', code: 'OFFLINE_ONLY_JS_ERROR', message: offOnly.length + ' JavaScript error(s) only when offline, first: ' + offOnly[0].message });
    if (both.length) f.push({ severity: 'warn', code: 'JS_ERROR_BOTH_PASSES', message: both.length + ' JavaScript error(s) in both passes (not offline-specific), first: ' + both[0].message });
    const o = msgs(offline);
    const normalOnly = normal.pageErrors.filter((e) => !o.has(e.message));
    if (normalOnly.length) f.push({ severity: 'warn', code: 'JS_ERROR_NORMAL_ONLY', message: normalOnly.length + ' JavaScript error(s) only in the normal pass, first: ' + normalOnly[0].message });
    const nc = new Set(normal.consoleErrors.map((e) => e.message));
    // "Failed to load resource" for requests offline-proof itself blocked is already counted above.
    const offCon = offline.consoleErrors.filter((e) => !nc.has(e.message) && !/^Failed to load resource: net::ERR_(INTERNET_DISCONNECTED|BLOCKED_BY_CLIENT)/.test(e.message));
    if (offCon.length) f.push({ severity: 'warn', code: 'OFFLINE_ONLY_CONSOLE_ERROR', message: offCon.length + ' console.error message(s) only when offline, first: ' + offCon[0].message });
  } else {
    for (const p of passes) if (p.pageErrors.length) f.push({ severity: 'warn', code: 'JS_ERROR', message: p.pageErrors.length + ' JavaScript error(s) in the ' + p.mode + ' pass (run both passes to tell if they are offline-specific), first: ' + p.pageErrors[0].message });
  }

  if (opts.hasScenario) {
    const len = Math.max(...passes.map((p) => p.steps.length), 0);
    for (let i = 0; i < len; i++) {
      const o = offline?.steps[i];
      const n = normal?.steps[i];
      if (o?.status === 'failed' && n && n.status === 'ok') f.push({ severity: 'fail', code: 'SCENARIO_FAILED_OFFLINE', message: 'Step ' + o.index + ' (' + o.action + ') worked in the normal pass but failed offline: ' + (o.error || '') });
      else if (o?.status === 'failed' && n?.status === 'failed') f.push({ severity: 'inconclusive', code: 'SCENARIO_FAILED_BOTH', message: 'Step ' + o.index + ' (' + o.action + ') failed in both passes, so the scenario may not match the app: ' + (o.error || '') });
      else if (o?.status === 'failed' && !n) f.push({ severity: 'inconclusive', code: 'SCENARIO_STEP_FAILED', message: 'Step ' + o.index + ' failed offline and there is no normal pass to compare: ' + (o.error || '') });
      else if (n?.status === 'failed' && (!o || o.status !== 'failed')) f.push({ severity: o ? 'warn' : 'inconclusive', code: 'SCENARIO_FAILED_NORMAL', message: 'Step ' + n.index + ' failed in the normal pass: ' + (n.error || '') });
    }
    const loadedPasses = passes.filter((p) => p.loaded);
    if (loadedPasses.length && loadedPasses.some((p) => p.steps.length === 0)) f.push({ severity: 'inconclusive', code: 'SCENARIO_NOT_RUN', message: 'The scenario did not run in every pass.' });
  }

  const lf = passes.flatMap((p) => p.localFailures.map((x) => x.url));
  if (lf.length) f.push({ severity: 'warn', code: 'LOCAL_RESOURCE_FAILED', message: [...new Set(lf)].length + ' local file(s) failed to load, first: ' + lf[0] });
  const sw = passes.flatMap((p) => p.serviceWorkerRegistrations);
  if (sw.length) f.push({ severity: 'warn', code: 'SERVICE_WORKER', message: 'The page tried to register a service worker (' + sw[0] + '). ' + (opts.serviceWorkers === 'block' ? 'Service workers were blocked, so behavior that depends on its cache was not tested (try --service-workers allow).' : 'Service workers were allowed; requests made by a service worker may be only partly visible.') });
  const apis = opts.apiMentions || [];
  if (!sw.length && apis.includes('serviceWorker.register')) f.push({ severity: 'warn', code: 'SERVICE_WORKER_IN_SOURCE', message: 'The source mentions serviceWorker.register but no registration was observed' + (opts.serviceWorkers === 'block' ? ' (service workers were blocked, so the page may have skipped it). Behavior that depends on a service worker was not tested; try --service-workers allow.' : '.') });
  if (apis.length) f.push({ severity: 'info', code: 'NETWORK_APIS_IN_SOURCE', message: 'Network-capable APIs mentioned in the source: ' + apis.join(', ') + '. Mentions are not requests; they show which code paths are worth covering with a scenario.' });
  // An inline script refused by the page's own CSP never runs, so it cannot send anything.
  // That is not an outside attempt, but the reader should know that some code in the file did not run.
  const cspInline = passes.flatMap((p) => p.consoleErrors).filter((e) => /Executing inline (script|event handler) violates the following Content Security Policy/i.test(e.message));
  if (cspInline.length) f.push({ severity: 'info', code: 'CSP_BLOCKED_INLINE_SCRIPT', message: 'The page\'s own Content Security Policy refused ' + cspInline.length + ' inline script execution(s), so that code never ran and could not send anything. Code added to the file after it was built is stopped this way.' });
  const pop = passes.reduce((s, p) => s + p.popups, 0);
  if (pop) f.push({ severity: 'info', code: 'POPUPS', message: pop + ' popup window(s) were opened and observed.' });
  const csp = passes.map((p) => p.snapshot?.csp).find(Boolean);
  if (csp) {
    const strictConnect = /(connect-src|default-src)\s+'none'/.test(csp);
    f.push({ severity: 'info', code: 'CSP', message: 'The page declares a Content Security Policy' + (strictConnect ? " with connect-src or default-src 'none'" : '') + '. offline-proof checks what the page actually does, not only what the policy says.' });
  } else {
    f.push({ severity: 'info', code: 'NO_CSP', message: "No Content Security Policy meta tag. Adding one with connect-src 'none' makes the browser itself refuse network calls." });
  }
  const contacted = new Set(passes.flatMap((p) => p.attempts.map((a) => a.host)));
  const silent = mentions.filter((m) => !contacted.has(m.host));
  if (silent.length) f.push({ severity: 'info', code: 'UNCONTACTED_URL_MENTIONS', message: silent.length + ' external host(s) appear as text in the source but were not contacted during this run (' + silent.slice(0, 5).map((m) => m.host).join(', ') + (silent.length > 5 ? ', ...' : '') + '). Usually links or docs; they may also be code paths this run did not exercise.' });
  if (!opts.hasScenario) f.push({ severity: 'info', code: 'STARTUP_ONLY', message: 'Only startup and ' + opts.waitMs + ' ms of idle time were observed. Buttons and forms were not used (add --scenario).' });

  if (opts.strict) for (const x of f) if (x.severity === 'warn') { x.severity = 'fail'; x.message = '[strict] ' + x.message; }

  if (!offline) f.push({ severity: 'inconclusive', code: 'OFFLINE_NOT_TESTED', message: 'No offline pass was run; offline operation has not been verified.' });

  const fail = f.find((x) => x.severity === 'fail');
  const inc = f.find((x) => x.severity === 'inconclusive');
  const anyLoaded = passes.some((p) => p.loaded);
  let verdict: Verdict;
  let reason: string;
  if (fail) { verdict = 'FAIL'; reason = fail.message; }
  else if (inc || !anyLoaded || passes.length === 0) { verdict = 'INCONCLUSIVE'; reason = inc ? inc.message : 'Nothing could be inspected.'; }
  else {
    verdict = 'PASS';
    const ms = Math.max(...passes.map((p) => p.observedMs));
    reason = 'No attempt to reach anything outside the target was observed in ' + passes.length + ' pass(es) (up to ' + ms + ' ms each' + (opts.hasScenario ? ', with the scenario' : ', startup only') + '), and the page worked offline. This covers only what was observed.';
  }
  const order = { fail: 0, inconclusive: 1, warn: 2, info: 3 } as const;
  f.sort((a, b) => order[a.severity] - order[b.severity]);
  return { verdict, reason, findings: f };
}

export function unverifiedItems(report: Pick<AuditReport, 'conditions' | 'target' | 'sourceMentions'>): string[] {
  const u: string[] = [];
  const c = report.conditions;
  u.push('Code paths that did not run: only ' + (c.scenario ? 'the scenario steps (' + c.scenario.steps + ')' : 'page startup') + ' were exercised. Other buttons, settings, dates, languages or saved data may trigger requests that were not observed.');
  u.push('Activity after the observation window: offline-proof waited ' + c.waitMs + ' ms after load' + (c.scenario ? ', ' + c.settleMs + ' ms after each step and ' + c.waitMs + ' ms after the last step' : '') + '. Timers that fire later were not seen.');
  u.push('Only Chromium was tested. Firefox and Safari can behave differently.');
  u.push('Only page-initiated traffic is observed. Traffic from the browser itself, extensions, the operating system, or a native helper app is out of scope.');
  u.push('WebRTC and WebTransport are detected from API calls only; their traffic cannot be intercepted. WebSockets opened inside web workers are not intercepted.');
  u.push(c.serviceWorkers === 'blocked (default)' ? 'Service workers were blocked; behavior that depends on a service worker cache was not tested.' : 'Service workers were allowed; their own requests may be only partly visible.');
  u.push('Network activity is not the same as personal data leaving. offline-proof does not inspect request contents, and it does not prove that no data leaves through downloads, the clipboard or printing.');
  if (report.target.type === 'url') u.push('The SHA-256 of the served files is not recorded for URL targets; audit the built folder to pin the exact files.');
  return u;
}
