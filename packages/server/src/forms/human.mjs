// A form's human check (docs/API-INBOX.md "The human check"), when its form says so (forms.<id>.human). Three
// vendors, one rule set: Cloudflare Turnstile, Google reCAPTCHA v3 and hCaptcha. The page shows the vendor's widget,
// which posts a one-time pass with the form (cf-turnstile-response, g-recaptcha-response, h-captcha-response);
// Markstage asks the vendor whether the pass is good before the message is stored.
//   no pass, or one the vendor refuses (or, for reCAPTCHA v3, a score under minScore, 0.5 unless the form says)
//                                            -> kept as spam ('no-human'), nobody mailed, and answered 400 "reload the
//                                               page and send it again": unlike the honeypot, saying so teaches a
//                                               bot nothing (it still needs a pass), and a real visitor with an
//                                               expired pass or an old page open is never thanked for a lost message
//   the vendor cannot be reached, or the server's own secret is wrong or missing (missing: the check is off, so a
//   page can go live before the secret is set)
//                                            -> the message goes through as usual (a real visitor is never lost to an
//                                               outage or a set-up slip) and its history says the check did not run
// The secret is read from the environment when a check runs (<env>_SECRET: TURNSTILE_SECRET, RECAPTCHA_SECRET or
// HCAPTCHA_SECRET by default); it is never logged, audited or kept, and goes only to the vendor's own fixed address
// (a redirect is refused). The vendors' own test secrets work on this machine.

const TIMEOUT_MS = 5000;
// the vendors answer a few hundred bytes; anything bigger is not their answer
const MAX_ANSWER = 64 * 1024;

// Each vendor: where it is asked (fixed here, never from config or the visitor), what its widget posts, the default
// prefix of the secret's environment variable, the longest pass it gives, its published test secret (its answers carry
// no real host name, so the host is not compared), the codes that are the visitor's problem (no pass, a bad, old or
// reused one) as opposed to ours or the vendor's, and the shape of its public site key (a secret has another shape).
export const HUMAN_KINDS = {
  turnstile: {
    name: 'Cloudflare',
    url: 'https://challenges.cloudflare.com/turnstile/v0/siteverify',
    field: 'cf-turnstile-response',
    env: 'TURNSTILE',
    maxPass: 2048,
    testSecret: /^[123]x0{20,}AA$/,
    visitorCodes: ['missing-input-response', 'invalid-input-response', 'timeout-or-duplicate'],
  },
  'recaptcha-v3': {
    name: 'Google reCAPTCHA',
    url: 'https://www.google.com/recaptcha/api/siteverify',
    field: 'g-recaptcha-response',
    env: 'RECAPTCHA',
    maxPass: 4096,
    // v2's published test secret (v3 has none); it gives no score, so a test run is let through as unchecked
    testSecret: /^6LeIxAcTAAAAAGG-vFI1TnRWxMZNFuojJ4WifJWe$/,
    visitorCodes: ['missing-input-response', 'invalid-input-response', 'timeout-or-duplicate'],
  },
  hcaptcha: {
    name: 'hCaptcha',
    url: 'https://api.hcaptcha.com/siteverify',
    field: 'h-captcha-response',
    env: 'HCAPTCHA',
    maxPass: 4096,
    testSecret: /^0x0{40}$/,
    visitorCodes: ['missing-input-response', 'invalid-input-response', 'expired-input-response', 'already-seen-response', 'invalid-or-already-seen-response'],
  },
};

// The codes that are our own doing (the secret missing or wrong): the check
// did not run, and the message goes through, marked. Every other code, and any answer that is not a clear yes, is a bot:
// the check fails shut, so a vendor change or an odd answer can never be used to get past it.
// (Only codes a visitor cannot cause: 'sitekey-secret-mismatch' and 'not-using-dummy-passcode' come back for a pass the
// visitor made with another site key, and 'internal-error' is not ours to excuse: those are a bot.)
const OUR_CODES = new Set(['missing-input-secret', 'invalid-input-secret', 'invalid-parsed-secret']);

/**
 * This form's check from the environment: {on, problem, secret, test}. A vendor's published test secret passes anything
 * and skips the host and action checks, so on a live server (`production`) it turns the check off, said in words.
 */
export function humanSettingsOf(human, env = process.env, { production = false } = {}) {
  const secret = String(env[`${human.env}_SECRET`] ?? '').trim();
  if (!secret) return { on: false, problem: `${human.env}_SECRET is not set on this server, so the human check did not run.`, secret: null, test: false, reason: 'no-secret' };
  // the public key pasted where the secret goes: it would only be sent to the vendor, which refuses it; say so, and never print it
  if (human.siteKey && secret === human.siteKey) return { on: false, problem: `${human.env}_SECRET holds the public site key, not the secret key, so the human check did not run.`, secret: null, test: false, reason: 'site-key' };
  const test = Boolean((HUMAN_KINDS[human.kind] ?? HUMAN_KINDS.turnstile).testSecret.test(secret));
  if (test && production) return { on: false, problem: `a vendor test secret is set in ${human.env}_SECRET on this live server, so the human check did not run (it would pass anyone).`, secret: null, test: true, reason: 'test-secret' };
  return { on: true, problem: null, secret, test, reason: null };
}

/** What the vendor answered, as an object, or null when it is not a small JSON answer. */
async function answerOf(res) {
  const text = await res.text().catch(() => '');
  if (text.length > MAX_ANSWER) return null;
  try {
    const json = JSON.parse(text);
    return json && typeof json === 'object' && !Array.isArray(json) ? json : null;
  } catch {
    return null;
  }
}

/**
 * Ask the vendor about one pass. Resolves to
 *   {verdict: 'human'}                    a good pass for one of the site's hosts (and, for reCAPTCHA v3, a good score)
 *   {verdict: 'bot', why}                 no pass, or one the vendor refused, or for another host or action, a low score,
 *                                         or any answer that is not a clear yes (not JSON, an odd code, a 4xx with no code)
 *   {verdict: 'unchecked', why}           the check could not run for a reason of ours or the vendor's own outage (no
 *                                         secret, a wrong one, a test secret on a live server, the vendor unreachable, slow
 *                                         or answering 5xx): let it through, marked
 * `why` holds no secret.
 */
export async function checkHuman(human, pass, { ip = null, hosts = [], env = process.env, fetchImpl = fetch, production = false } = {}) {
  const kind = HUMAN_KINDS[human.kind] ?? HUMAN_KINDS.turnstile;
  const s = humanSettingsOf(human, env, { production });
  const token = String(pass ?? '').trim();
  // no secret on this server: the check is off (set up the page first, then the secret), whatever was posted
  if (!s.on) return { verdict: 'unchecked', why: s.problem };
  if (!token) return { verdict: 'bot', why: 'no human-check pass was sent' };
  if (token.length > kind.maxPass) return { verdict: 'bot', why: `the human-check pass was not one ${kind.name} gives` };
  const body = new URLSearchParams({ secret: s.secret, response: token });
  if (ip) body.set('remoteip', ip);
  // hCaptcha also checks the pass was made for this site key
  if (human.kind === 'hcaptcha') body.set('sitekey', human.siteKey);
  let res;
  try {
    // redirect: 'error': the secret goes to the vendor's address and nowhere else
    res = await fetchImpl(kind.url, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return { verdict: 'unchecked', why: `${kind.name} could not be reached, so the human check did not run.` };
  }
  // the vendor itself is failing: not the visitor's doing, and not something a bot can cause
  if (res.status >= 500) return { verdict: 'unchecked', why: `${kind.name} answered ${res.status}, so the human check did not run.` };
  const json = await answerOf(res);
  const codes = json && Array.isArray(json['error-codes']) ? json['error-codes'].map(String) : [];
  if (codes.some((c) => kind.visitorCodes.includes(c))) return { verdict: 'bot', why: `${kind.name} refused the human-check pass (${codes.join(', ').slice(0, 200)})` };
  if (codes.some((c) => OUR_CODES.has(c))) return { verdict: 'unchecked', why: `the human check did not run (${kind.name}: ${codes.join(', ').slice(0, 200)}).` };
  if (res.ok && json && json.success === true && !codes.length) {
    // a pass is for one of the site's hosts: no host in the answer is a failed check, not a skipped one (the vendors' test secrets name none)
    if (!s.test) {
      if (!json.hostname || !hosts.length || !hosts.includes(String(json.hostname))) return { verdict: 'bot', why: json.hostname ? `the human-check pass was for another site (${String(json.hostname).slice(0, 100)})` : `${kind.name} named no site for the human-check pass` };
      if (human.action && json.action !== human.action) return { verdict: 'bot', why: `the human-check pass was for another form (${String(json.action ?? 'none').slice(0, 40)})` };
    }
    if (human.kind === 'recaptcha-v3') {
      // v3 scores the visit from 0 (a bot) to 1 (a person); a reply with no score came from a key that is not a v3 key (ours)
      if (typeof json.score !== 'number') return { verdict: 'unchecked', why: `${kind.name} gave no score, so the human check did not run (is the key a v3 key?).` };
      if (json.score < human.minScore) return { verdict: 'bot', why: `${kind.name} scored this visit ${json.score}, under the ${human.minScore} the form asks for` };
    }
    return { verdict: 'human' };
  }
  // everything else: a refusal, an odd code, a reply that is not JSON or not a clear yes
  return { verdict: 'bot', why: codes.length ? `${kind.name} refused the human-check pass (${codes.join(', ').slice(0, 200)})` : res.ok && json ? `${kind.name} refused the human-check pass (no reason given)` : `${kind.name} answered ${res.status} with nothing usable, so the pass is not accepted` };
}
