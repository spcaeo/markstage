// A phone number with a country (docs/CONFIG.md "Forms", `type: 'tel'` with `format: 'e164'`). The page's script, or the
// visitor, writes the number in international form (+1 416 555 0100); the server checks it and keeps it in one shape,
// E.164 (+14165550100: a +, the country calling code, the number; at most 15 digits), and keeps the country beside it
// in the field named `countryField` (an ISO 3166 two-letter code such as CA). The flag picker is the site's own code;
// it posts the country in that field, and this checks that the country fits the number's calling code. With no country
// posted, the country is read from the code when only one country has it (+91 is India; +1 is shared, so it stays empty).
import { nanpOk } from './submit.mjs';

// Country calling codes (ITU-T E.164) and the countries that use each. No code is the start of another, so the code of
// a number is found by taking its first digits until one is in the table. Shared and special codes (+800, +878, +882,
// +883, +979 and satellite networks) are not a visitor's phone and are left out.
const TABLE = `1:US CA AG AI AS BB BM BS DM DO GD GU JM KN KY LC MP MS PR SX TC TT VC VG VI
7:RU KZ
20:EG
27:ZA
30:GR
31:NL
32:BE
33:FR
34:ES
36:HU
39:IT VA
40:RO
41:CH
43:AT
44:GB GG IM JE
45:DK
46:SE
47:NO SJ
48:PL
49:DE
51:PE
52:MX
53:CU
54:AR
55:BR
56:CL
57:CO
58:VE
60:MY
61:AU CX CC
62:ID
63:PH
64:NZ
65:SG
66:TH
81:JP
82:KR
84:VN
86:CN
90:TR
91:IN
92:PK
93:AF
94:LK
95:MM
98:IR
211:SS
212:MA EH
213:DZ
216:TN
218:LY
220:GM
221:SN
222:MR
223:ML
224:GN
225:CI
226:BF
227:NE
228:TG
229:BJ
230:MU
231:LR
232:SL
233:GH
234:NG
235:TD
236:CF
237:CM
238:CV
239:ST
240:GQ
241:GA
242:CG
243:CD
244:AO
245:GW
246:IO
247:AC
248:SC
249:SD
250:RW
251:ET
252:SO
253:DJ
254:KE
255:TZ
256:UG
257:BI
258:MZ
260:ZM
261:MG
262:RE YT
263:ZW
264:NA
265:MW
266:LS
267:BW
268:SZ
269:KM
290:SH TA
291:ER
297:AW
298:FO
299:GL
350:GI
351:PT
352:LU
353:IE
354:IS
355:AL
356:MT
357:CY
358:FI AX
359:BG
370:LT
371:LV
372:EE
373:MD
374:AM
375:BY
376:AD
377:MC
378:SM
380:UA
381:RS
382:ME
383:XK
385:HR
386:SI
387:BA
389:MK
420:CZ
421:SK
423:LI
500:FK GS
501:BZ
502:GT
503:SV
504:HN
505:NI
506:CR
507:PA
508:PM
509:HT
590:GP BL MF
591:BO
592:GY
593:EC
594:GF
595:PY
596:MQ
597:SR
598:UY
599:CW BQ
670:TL
672:NF AQ
673:BN
674:NR
675:PG
676:TO
677:SB
678:VU
679:FJ
680:PW
681:WF
682:CK
683:NU
685:WS
686:KI
687:NC
688:TV
689:PF
690:TK
691:FM
692:MH
850:KP
852:HK
853:MO
855:KH
856:LA
880:BD
886:TW
960:MV
961:LB
962:JO
963:SY
964:IQ
965:KW
966:SA
967:YE
968:OM
970:PS
971:AE
972:IL
973:BH
974:QA
975:BT
976:MN
977:NP
992:TJ
993:TM
994:AZ
995:GE
996:KG
998:UZ`;

/** calling code -> its countries, e.g. '44' -> ['GB', 'GG', 'IM', 'JE']. */
export const CALLING_CODES = Object.fromEntries(TABLE.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).split(' ')]));
const COUNTRIES = new Set(Object.values(CALLING_CODES).flat());

/** The countries that use a calling code ('' for none: an empty list). */
export const countriesOfCode = (code) => CALLING_CODES[code] ?? [];

/**
 * A number in international form: {e164, code, countries} or {error} with the reason: 'plus' (no + or 00), 'format'
 * (anything but digits and the usual separators, a stray + or text), 'code' (no such country code), 'length' (not 7 to 15
 * digits). A North American number that cannot exist is 'format'.
 */
export function parsePhone(input) {
  let s = String(input ?? '').trim();
  if (!s) return { error: 'format' };
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  // "+44 (0) 20 …": the trunk 0 in brackets is not part of an international number
  s = s.replace(/^(\+\s*44)\s*\(0\)/, '$1');
  if (!s.startsWith('+')) return { error: /^[\d\s().-]+$/.test(s) ? 'plus' : 'format' };
  if (!/^\+[\d\s().-]+$/.test(s)) return { error: 'format' };
  const digits = s.replace(/\D/g, '');
  if (digits[0] === '0') return { error: 'code' };
  let code = null;
  for (let n = 1; n <= 3 && n <= digits.length; n++) if (CALLING_CODES[digits.slice(0, n)]) code = digits.slice(0, n);
  if (!code) return { error: digits.length < 7 ? 'length' : 'code' };
  if (digits.length < 7 || digits.length > 15) return { error: 'length' };
  if (code === '1' && !nanpOk(`+${digits}`)) return { error: 'format' };
  return { e164: `+${digits}`, code, countries: CALLING_CODES[code] };
}

const HINT = '(like +1 416 555 0100)';

/**
 * A phone field's value and country, from what was posted: {value, country} or {error} (the phone's problem) and/or
 * {countryError} (the country field's). `f` is the field ({key, label, required, format: 'e164', countryField}).
 */
export function phoneOf(f, raw, countryRaw) {
  const text = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  if (!text) return f.required ? { error: `${f.label} is required.` } : { value: '', country: '' };
  const p = parsePhone(text);
  if (p.error) return { error: `${f.label} is not a phone number with a country code ${HINT}.` };
  if (!f.countryField) return { value: p.e164, country: '' };
  const given = String(countryRaw ?? '').trim().toUpperCase();
  if (!given) return { value: p.e164, country: p.countries.length === 1 ? p.countries[0] : '' };
  if (!/^[A-Z]{2}$/.test(given) || !COUNTRIES.has(given)) return { value: p.e164, country: '', countryError: 'The country is not a country code (two letters, like CA).' };
  if (!p.countries.includes(given)) return { value: p.e164, country: '', countryError: `The country ${given} does not fit the phone number's country code (+${p.code}).` };
  return { value: p.e164, country: given };
}
