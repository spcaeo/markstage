// What each human check's widget loads (docs/API-INBOX.md "The human check"), as the vendors document it. A form that
// uses one gives the page's policy these and nothing else. Google's sources keep their /recaptcha/ path, because
// www.google.com serves much more than the widget. Re-exported by csp.mjs (@markstage/core/csp).
const HUMAN_CHECK_SOURCES = {
  turnstile: { scriptOrigins: ['https://challenges.cloudflare.com'], frameOrigins: ['https://challenges.cloudflare.com'] },
  'recaptcha-v3': {
    scriptOrigins: ['https://www.google.com/recaptcha/', 'https://www.gstatic.com/recaptcha/'],
    frameOrigins: ['https://www.google.com/recaptcha/', 'https://recaptcha.google.com/recaptcha/'],
  },
  hcaptcha: {
    scriptOrigins: ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
    frameOrigins: ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
    styleOrigins: ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
    connectOrigins: ['https://hcaptcha.com', 'https://*.hcaptcha.com'],
  },
};

/**
 * What a page needs in its policy for one human check ('turnstile', 'recaptcha-v3', 'hcaptcha'), or for several: the
 * origins to pass to withCspSources(policy, needs). An unknown kind needs nothing.
 */
export function humanCheckSources(kinds) {
  const out = { scriptOrigins: [], styleOrigins: [], frameOrigins: [], connectOrigins: [] };
  for (const kind of [kinds].flat()) {
    const s = HUMAN_CHECK_SOURCES[kind];
    if (!s) continue;
    for (const k of Object.keys(out)) out[k] = [...new Set([...out[k], ...(s[k] ?? [])])];
  }
  return out;
}
