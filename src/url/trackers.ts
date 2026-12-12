/**
 * A small, hand-curated, offline list of well-known third-party services, by category.
 * It is NOT complete and is only updated with releases (offline-proof never downloads lists).
 * Matching is by host suffix.
 */
export type Category = 'analytics' | 'session-replay' | 'error-tracking' | 'ads' | 'tag-manager' | 'consent' | 'cdn' | 'fonts' | 'other';

export const HIGH_RISK: ReadonlySet<Category> = new Set(['analytics', 'session-replay', 'error-tracking', 'ads', 'tag-manager']);

export const TRACKERS: [string, Category, string][] = [
  ['google-analytics.com', 'analytics', 'Google Analytics'], ['analytics.google.com', 'analytics', 'Google Analytics'],
  ['googletagmanager.com', 'tag-manager', 'Google Tag Manager'], ['tagmanager.google.com', 'tag-manager', 'Google Tag Manager'],
  ['doubleclick.net', 'ads', 'Google Ads (DoubleClick)'], ['googlesyndication.com', 'ads', 'Google AdSense'], ['googleadservices.com', 'ads', 'Google Ads'],
  ['adservice.google.com', 'ads', 'Google Ads'], ['facebook.net', 'ads', 'Meta Pixel'], ['connect.facebook.net', 'ads', 'Meta Pixel'],
  ['analytics.tiktok.com', 'ads', 'TikTok Pixel'], ['ads-twitter.com', 'ads', 'X (Twitter) Ads'], ['analytics.twitter.com', 'ads', 'X (Twitter) Ads'],
  ['bat.bing.com', 'ads', 'Microsoft Ads'], ['snap.licdn.com', 'ads', 'LinkedIn Insight'], ['px.ads.linkedin.com', 'ads', 'LinkedIn Ads'],
  ['ads.yahoo.co.jp', 'ads', 'Yahoo! JAPAN Ads'], ['yjtag.jp', 'tag-manager', 'Yahoo! JAPAN Tag Manager'], ['criteo.com', 'ads', 'Criteo'], ['criteo.net', 'ads', 'Criteo'],
  ['taboola.com', 'ads', 'Taboola'], ['outbrain.com', 'ads', 'Outbrain'], ['amazon-adsystem.com', 'ads', 'Amazon Ads'], ['adnxs.com', 'ads', 'Xandr'],
  ['pubmatic.com', 'ads', 'PubMatic'], ['rubiconproject.com', 'ads', 'Magnite'], ['quantserve.com', 'ads', 'Quantcast'], ['scorecardresearch.com', 'analytics', 'Comscore'],
  ['segment.com', 'analytics', 'Segment'], ['segment.io', 'analytics', 'Segment'], ['mixpanel.com', 'analytics', 'Mixpanel'], ['amplitude.com', 'analytics', 'Amplitude'],
  ['heap.io', 'analytics', 'Heap'], ['heapanalytics.com', 'analytics', 'Heap'], ['posthog.com', 'analytics', 'PostHog'], ['plausible.io', 'analytics', 'Plausible'],
  ['simpleanalytics.com', 'analytics', 'Simple Analytics'], ['usefathom.com', 'analytics', 'Fathom'], ['matomo.cloud', 'analytics', 'Matomo'], ['umami.is', 'analytics', 'Umami'],
  ['cloudflareinsights.com', 'analytics', 'Cloudflare Web Analytics'], ['vercel-insights.com', 'analytics', 'Vercel Analytics'], ['va.vercel-scripts.com', 'analytics', 'Vercel Analytics'],
  ['clarity.ms', 'session-replay', 'Microsoft Clarity'], ['hotjar.com', 'session-replay', 'Hotjar'], ['hotjar.io', 'session-replay', 'Hotjar'],
  ['fullstory.com', 'session-replay', 'FullStory'], ['logrocket.io', 'session-replay', 'LogRocket'], ['logrocket.com', 'session-replay', 'LogRocket'], ['lr-ingest.io', 'session-replay', 'LogRocket'],
  ['mouseflow.com', 'session-replay', 'Mouseflow'], ['smartlook.com', 'session-replay', 'Smartlook'], ['smartlook.cloud', 'session-replay', 'Smartlook'],
  ['inspectlet.com', 'session-replay', 'Inspectlet'], ['luckyorange.com', 'session-replay', 'Lucky Orange'], ['contentsquare.net', 'session-replay', 'Contentsquare'],
  ['quantummetric.com', 'session-replay', 'Quantum Metric'], ['ptengine.jp', 'session-replay', 'Ptengine'], ['ptengine.com', 'session-replay', 'Ptengine'], ['userheat.com', 'session-replay', 'User Heat'],
  ['sentry.io', 'error-tracking', 'Sentry'], ['ingest.sentry.io', 'error-tracking', 'Sentry'], ['sentry-cdn.com', 'error-tracking', 'Sentry'],
  ['bugsnag.com', 'error-tracking', 'Bugsnag'], ['rollbar.com', 'error-tracking', 'Rollbar'], ['browser-intake-datadoghq.com', 'error-tracking', 'Datadog RUM'],
  ['nr-data.net', 'error-tracking', 'New Relic'], ['newrelic.com', 'error-tracking', 'New Relic'], ['raygun.io', 'error-tracking', 'Raygun'], ['trackjs.com', 'error-tracking', 'TrackJS'],
  ['onetrust.com', 'consent', 'OneTrust'], ['cookielaw.org', 'consent', 'OneTrust'], ['cookiebot.com', 'consent', 'Cookiebot'], ['usercentrics.eu', 'consent', 'Usercentrics'], ['didomi.io', 'consent', 'Didomi'],
  ['fonts.googleapis.com', 'fonts', 'Google Fonts'], ['fonts.gstatic.com', 'fonts', 'Google Fonts'], ['use.typekit.net', 'fonts', 'Adobe Fonts'],
  ['cdnjs.cloudflare.com', 'cdn', 'cdnjs'], ['cdn.jsdelivr.net', 'cdn', 'jsDelivr'], ['unpkg.com', 'cdn', 'unpkg'], ['ajax.googleapis.com', 'cdn', 'Google Hosted Libraries'],
  // Practice hosts used only by "offline-proof --demo" and the tests (never on the internet).
  ['analytics.practice.localhost', 'analytics', 'practice analytics (demo)'], ['replay.practice.localhost', 'session-replay', 'practice session replay (demo)'],
  ['cdn.practice.localhost', 'cdn', 'practice CDN (demo)'],
];

export function lookupTracker(host: string): { category: Category; name: string } | null {
  const h = host.toLowerCase();
  let best: [string, Category, string] | null = null;
  for (const t of TRACKERS) if ((h === t[0] || h.endsWith('.' + t[0])) && (!best || t[0].length > best[0].length)) best = t;
  return best ? { category: best[1], name: best[2] } : null;
}
