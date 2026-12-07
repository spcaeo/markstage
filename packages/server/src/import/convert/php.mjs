// WordPress keeps some post meta as PHP-serialized text (`a:2:{i:0;s:5:"index";i:1;s:6:"follow";}`: Rank Math's robots, a
// list of choices). A small reader for the plain kinds, so an export's meta can be used: arrays (as lists, or objects
// when the keys are not 0, 1, 2…), strings, whole numbers, decimals, true/false and null. Objects (`O:`), references
// and anything else are not read (undefined): nothing is ever run or looked up. Pure.

const MAX_DEPTH = 8;
const MAX_ITEMS = 5000;

/** The value of PHP-serialized `text`, or undefined when it is not (or not all) a plain serialized value. */
export function phpValue(text) {
  if (typeof text !== 'string' || !/^(?:a:\d+:\{|s:\d+:"|i:-?\d+;|b:[01];|d:|N;)/.test(text)) return undefined;
  const buf = Buffer.from(text, 'utf8');
  let at = 0;
  let items = 0;
  const fail = Symbol('not plain');
  const until = (ch) => {
    const end = buf.indexOf(ch, at);
    if (end < 0) throw fail;
    const s = buf.toString('utf8', at, end);
    at = end + 1;
    return s;
  };
  const expect = (s) => {
    if (buf.toString('utf8', at, at + s.length) !== s) throw fail;
    at += s.length;
  };
  function read(depth) {
    if (depth > MAX_DEPTH || ++items > MAX_ITEMS) throw fail;
    const kind = String.fromCharCode(buf[at] ?? 0);
    if (kind === 'N') {
      expect('N;');
      return null;
    }
    expect(`${kind}:`);
    if (kind === 'i' || kind === 'd') {
      const n = until(';');
      if (!/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(n) && !/^-?(?:INF|NAN)$/.test(n)) throw fail;
      return Number(n);
    }
    if (kind === 'b') {
      const b = until(';');
      if (b !== '0' && b !== '1') throw fail;
      return b === '1';
    }
    if (kind === 's') {
      const len = Number(until(':'));
      if (!Number.isInteger(len) || len < 0) throw fail;
      expect('"');
      const s = buf.toString('utf8', at, at + len);
      at += len;
      expect('";');
      return s;
    }
    if (kind === 'a') {
      const n = Number(until(':'));
      if (!Number.isInteger(n) || n < 0 || n > MAX_ITEMS) throw fail;
      expect('{');
      const pairs = [];
      for (let i = 0; i < n; i++) {
        const k = read(depth + 1);
        if (typeof k !== 'string' && typeof k !== 'number') throw fail;
        pairs.push([k, read(depth + 1)]);
      }
      expect('}');
      return pairs.every(([k], i) => k === i) ? pairs.map(([, v]) => v) : Object.fromEntries(pairs.map(([k, v]) => [String(k), v]).filter(([k]) => k !== '__proto__'));
    }
    throw fail;
  }
  try {
    const v = read(0);
    return at === buf.length ? v : undefined;
  } catch (e) {
    if (e === fail) return undefined;
    throw e;
  }
}
