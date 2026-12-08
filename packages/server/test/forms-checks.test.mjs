// Named checks on a form's text field (src/forms/config.mjs FIELD_CHECKS, checkField in src/forms/submit.mjs; docs/CONFIG.md
// "Forms"): `check` (letters, name, digits, alphanumeric, code) and `noDigits: true`, with the site's own error words.
// A pattern of the site's own is refused at start, because one crafted value could hold the server up; each named check
// takes time in step with the value (and the value is never longer than the field's max).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FIELD_CHECKS, formsOf } from '../src/forms/config.mjs';
import { checkField } from '../src/forms/submit.mjs';

const fail = (m) => {
  throw new Error(m);
};
const fieldOf = (spec) => formsOf({ c: { fields: { email: { type: 'email' }, x: { label: 'Your name', ...spec } } } }, fail).c.fields.find((f) => f.key === 'x');

describe('config', () => {
  test('check, noDigits and error are read; the defaults are none', () => {
    assert.deepEqual([fieldOf({}).check, fieldOf({}).noDigits, fieldOf({}).error], [null, false, null]);
    const f = fieldOf({ check: 'name', noDigits: true, error: 'Please type your name as it is written.' });
    assert.deepEqual([f.check, f.noDigits, f.error], ['name', true, 'Please type your name as it is written.']);
  });
  test('a pattern of the site’s own is refused, saying what to use instead', () => {
    assert.throws(() => fieldOf({ pattern: '^(a+)+$' }), /does not run a pattern of the site's own.*check: 'letters', 'name', 'digits', 'alphanumeric', 'code'/);
  });
  test('wrong values and wrong places are refused in words', () => {
    assert.throws(() => fieldOf({ check: 'regex' }), /check must be one of letters, name, digits, alphanumeric, code/);
    assert.throws(() => fieldOf({ noDigits: 'yes' }), /noDigits must be true or false/);
    assert.throws(() => fieldOf({ type: 'email', noDigits: true }), /for a field of type 'text' or 'textarea'/);
    assert.throws(() => fieldOf({ type: 'tel', check: 'digits' }), /for a field of type 'text' or 'textarea'/);
    assert.throws(() => fieldOf({ error: 'Words with no check.' }), /error is the words shown when check or noDigits/);
  });
});

describe('the checks', () => {
  test('noDigits: any digit, in any script, is refused with the default words or the site’s', () => {
    assert.deepEqual(checkField(fieldOf({ noDigits: true }), 'Ada Lovelace'), { value: 'Ada Lovelace' });
    assert.deepEqual(checkField(fieldOf({ noDigits: true }), 'Ada 2'), { error: 'Your name cannot have digits.' });
    assert.deepEqual(checkField(fieldOf({ noDigits: true }), 'Ada ٣'), { error: 'Your name cannot have digits.' }, 'an Arabic-Indic digit');
    assert.deepEqual(checkField(fieldOf({ noDigits: true, error: 'No numbers in a name, please.' }), 'R2D2'), { error: 'No numbers in a name, please.' });
  });
  test('each named check: what passes, what does not', () => {
    const cases = {
      letters: [['Zoë Åberg', 'José'], ['Ann-Marie', 'Ann2']],
      name: [["O'Brien", 'Ann-Marie St. John', 'Zoë', 'Łukasz', 'D’Angelo'], ['Ann2', '<b>x</b>', 'a@b']],
      digits: [['12345', '12 34'], ['12a', '+1']],
      alphanumeric: [['Suite 400', 'Zoë 2'], ['a-b', 'x!']],
      code: [['ORD-2026_17', 'ab12'], ['ab 12', 'a.b']],
    };
    for (const [check, [good, bad]] of Object.entries(cases)) {
      for (const v of good) assert.deepEqual(checkField(fieldOf({ check }), v), { value: v }, `${check}: ${v}`);
      for (const v of bad) assert.deepEqual(checkField(fieldOf({ check }), v), { error: `Your name ${FIELD_CHECKS[check].words}.` }, `${check}: ${v}`);
    }
    assert.deepEqual(checkField(fieldOf({ check: 'digits', error: 'Numbers only.' }), 'x'), { error: 'Numbers only.' });
  });
  test('an empty optional field is not checked; a required one says it is required', () => {
    assert.deepEqual(checkField(fieldOf({ check: 'digits' }), ''), { value: '' });
    assert.deepEqual(checkField(fieldOf({ check: 'digits', required: true }), ''), { error: 'Your name is required.' });
  });
  test('the length is checked first: an over-long value never reaches a check', () => {
    assert.deepEqual(checkField(fieldOf({ check: 'letters', max: 10 }), 'a'.repeat(11)), { error: 'Your name is too long (at most 10 characters).' });
  });
  test('time grows in step with the value, for every check (the longest a field may be: 20,000 characters)', () => {
    for (const check of Object.keys(FIELD_CHECKS)) {
      const f = fieldOf({ check, type: 'textarea', max: 20000 });
      // a value that passes until its very last character: the whole value is read
      const unit = { digits: '1 ', code: 'a1' }[check] ?? 'a ';
      const time = (n) => {
        const v = `${unit.repeat(n)}!`;
        const t = performance.now();
        for (let i = 0; i < 20; i++) checkField(f, v);
        return performance.now() - t;
      };
      // the best of five runs of each, measured in this run (a busy machine slows both), and an absolute floor: 20
      // checks of 8,000 characters in under 50 ms cannot be a check that grows with the square of the value
      const best = (n) => Math.min(...Array.from({ length: 5 }, () => time(n)));
      best(500);
      const small = Math.max(best(1000), 0.5);
      const big = best(4000);
      assert.ok(big < small * 12 || big < 50, `${check}: 4x the value took ${(big / small).toFixed(1)}x the time (${big.toFixed(1)} ms)`);
    }
  });
});
