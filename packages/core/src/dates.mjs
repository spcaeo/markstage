// One reader for dates, used by the head kit (article:published_time, JSON-LD dates), the RSS feeds and the sitemap's
// lastmod, so a date means the same on every machine (docs/HEAD-KIT.md "Dates").
//
// A date that names its zone ("2026-10-19T21:50:29Z", "...+05:30") is exact. A date that does not ("2026-10-19T21:50:29",
// "2026-10-19", "Oct 19, 2026 9:50 PM") is read as a wall-clock time in MARKSTAGE_TIME_ZONE when that is set (an IANA
// name such as America/Toronto), else in UTC. It never depends on the zone of the laptop or server that builds the site.
// Pure but for the one environment variable it reads when no zone is given.

const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
// a date written another way that names its zone: "... 21:50 GMT", "... 9:50 PM EST", "... 21:50 +0530"
const NAMED_ZONE = /(?:\d\s*(?:am|pm)?\s*(?:Z|GMT|UTC|UT|[ECMP][SD]T)|\d:\d\d(?::\d\d)?\s*(?:am|pm)?\s*[+-]\d{2}(?::?\d{2})?)\s*(?:\([^)]*\))?$/i;

let warned = false;
const validZone = (z) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z });
    return true;
  } catch {
    return false;
  }
};

/** The zone zone-less dates are read in: MARKSTAGE_TIME_ZONE when it names a real zone, else "UTC". */
export function dateZone(env = typeof process === 'undefined' ? {} : process.env) {
  const z = String(env.MARKSTAGE_TIME_ZONE ?? '').trim();
  if (!z) return 'UTC';
  if (validZone(z)) return z;
  if (!warned && typeof console !== 'undefined') {
    warned = true;
    console.warn(`markstage: MARKSTAGE_TIME_ZONE="${z}" is not a time zone name (such as America/Toronto); dates without a zone are read as UTC.`);
  }
  return 'UTC';
}

const formatters = new Map();
/** How many milliseconds `zone` is ahead of UTC at the instant `ms`. */
function offsetAt(ms, zone) {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formatters.set(zone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The instant at which the clocks in `zone` read `wall` (a wall time written as if it were UTC, in milliseconds). */
function wallToInstant(wall, zone) {
  if (zone === 'UTC') return wall;
  // two passes settle it across a daylight-saving change (the first guess may sit on the wrong side of it)
  const first = wall - offsetAt(wall, zone);
  return wall - offsetAt(first, zone);
}

/**
 * A date as a Date, or null when it is not a date. A Date is returned as it is, a number is milliseconds, a string is
 * read as the module comment says. `timeZone` overrides MARKSTAGE_TIME_ZONE (for a test, or a caller that knows better).
 */
export function parseDate(value, { timeZone } = {}) {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(+value) ? null : new Date(+value);
  if (typeof value === 'number') {
    const d = new Date(value);
    return Number.isNaN(+d) ? null : d;
  }
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s) return null;
  const zone = timeZone || dateZone();
  const m = ISO.exec(s);
  if (m) {
    const [, y, mo, d, h = '0', mi = '0', sec = '0', frac = '0', z] = m;
    const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +sec, Math.round(Number(`0.${frac}`) * 1000));
    // Date.UTC wraps a 13th month or a 31st of February: such a date is not one
    const check = new Date(wall);
    if (check.getUTCFullYear() !== +y || check.getUTCMonth() !== +mo - 1 || check.getUTCDate() !== +d || +h > 24 || +mi > 59 || +sec > 60) return null;
    if (!z) return new Date(wallToInstant(wall, zone));
    if (/^z$/i.test(z)) return new Date(wall);
    const [, sign, oh, om = '0'] = /^([+-])(\d{2}):?(\d{2})?$/.exec(z);
    return new Date(wall - (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om)) * 60000);
  }
  if (NAMED_ZONE.test(s)) {
    const t = Date.parse(s);
    return Number.isNaN(t) ? null : new Date(t);
  }
  // another way of writing a wall time ("Oct 19, 2026 9:50 PM"): read as if UTC, then moved into the zone
  const t = Date.parse(`${s} UTC`);
  return Number.isNaN(t) ? null : new Date(wallToInstant(t, zone));
}

/** A date as an ISO string ("2026-10-19T16:20:29.000Z"), or undefined when it is not a date. */
export function isoDate(value, opts) {
  const d = parseDate(value, opts);
  return d ? d.toISOString() : undefined;
}
