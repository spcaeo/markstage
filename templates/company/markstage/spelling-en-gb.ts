// What the British copy does to the source text when the site is built. The files are written in US spelling; the
// copy under /en-gb/ shows British spelling. The editor runs this same function to list what changes.
//
// Whole words only, and the case is kept: color -> colour, Color -> Colour, COLOR -> COLOUR. Words that British
// English spells the same way, or that are a different word there (a metre and a meter, a program and a programme),
// are left out on purpose. Add words as your pages need them.

/** Stems that take -ize in US spelling and -ise here: organize, organized, organizing, organization, organizer ... */
const IZE_STEMS = [
  'apolog', 'author', 'capital', 'categor', 'central', 'character', 'civil', 'custom', 'digit', 'emphas', 'final',
  'formal', 'general', 'harmon', 'hospital', 'initial', 'legal', 'local', 'maxim', 'minim', 'mobil', 'modern', 'monet',
  'normal', 'optim', 'organ', 'person', 'priorit', 'real', 'recogn', 'special', 'stabil', 'standard', 'summar',
  'synchron', 'util', 'visual',
];
const IZE_ENDINGS: [string, string][] = [
  ['ize', 'ise'], ['izes', 'ises'], ['ized', 'ised'], ['izing', 'ising'],
  ['ization', 'isation'], ['izations', 'isations'], ['izer', 'iser'], ['izers', 'isers'],
];

/** Words spelled one way in the US and another here, written out so each one is easy to check and to change. */
const PAIRS: Record<string, string> = {
  // -or / -our
  color: 'colour', colors: 'colours', colored: 'coloured', coloring: 'colouring', colorful: 'colourful', colorless: 'colourless',
  favor: 'favour', favors: 'favours', favored: 'favoured', favorite: 'favourite', favorites: 'favourites', favorable: 'favourable',
  honor: 'honour', honors: 'honours', honored: 'honoured', honorable: 'honourable',
  labor: 'labour', neighbor: 'neighbour', neighbors: 'neighbours', neighborhood: 'neighbourhood', neighborhoods: 'neighbourhoods',
  behavior: 'behaviour', behaviors: 'behaviours', behavioral: 'behavioural',
  flavor: 'flavour', flavors: 'flavours', harbor: 'harbour', rumor: 'rumour', rumors: 'rumours', humor: 'humour', endeavor: 'endeavour',
  // -er / -re
  center: 'centre', centers: 'centres', centered: 'centred', centering: 'centring', centerpiece: 'centrepiece',
  theater: 'theatre', theaters: 'theatres', fiber: 'fibre', fibers: 'fibres', caliber: 'calibre',
  // -ense / -ence, and -og / -ogue
  license: 'licence', licenses: 'licences', defense: 'defence', defenses: 'defences', offense: 'offence', pretense: 'pretence',
  catalog: 'catalogue', catalogs: 'catalogues', cataloged: 'catalogued', cataloging: 'cataloguing',
  // a doubled l
  traveling: 'travelling', traveled: 'travelled', traveler: 'traveller', travelers: 'travellers',
  canceled: 'cancelled', canceling: 'cancelling', labeled: 'labelled', labeling: 'labelling', modeled: 'modelled', modeling: 'modelling',
  signaled: 'signalled', signaling: 'signalling', fueled: 'fuelled', fueling: 'fuelling', totaled: 'totalled', totaling: 'totalling',
  leveled: 'levelled', leveling: 'levelling', channeled: 'channelled', channeling: 'channelling', counseling: 'counselling',
  counselor: 'counsellor', counselors: 'counsellors',
  // a single l
  fulfill: 'fulfil', fulfills: 'fulfils', fulfillment: 'fulfilment', enroll: 'enrol', enrolls: 'enrols', enrollment: 'enrolment',
  installment: 'instalment', installments: 'instalments', skillful: 'skilful', willful: 'wilful',
  // -yze, and the rest
  analyze: 'analyse', analyzes: 'analyses', analyzed: 'analysed', analyzing: 'analysing', analyzer: 'analyser', paralyze: 'paralyse',
  acknowledgment: 'acknowledgement', aging: 'ageing', gray: 'grey', aluminum: 'aluminium', jewelry: 'jewellery', mold: 'mould',
  plow: 'plough', skeptic: 'sceptic', skeptical: 'sceptical', cozy: 'cosy', mom: 'mum', moms: 'mums', sulfur: 'sulphur',
  maneuver: 'manoeuvre', maneuvers: 'manoeuvres', esthetic: 'aesthetic', esthetics: 'aesthetics', tumor: 'tumour',
};

const WORDS = new Map<string, string>(Object.entries(PAIRS));
for (const stem of IZE_STEMS) for (const [us, uk] of IZE_ENDINGS) WORDS.set(stem + us, stem + uk);

// longest first, so a long word is never cut short by a shorter one that starts it
const PATTERN = new RegExp(`\\b(${[...WORDS.keys()].sort((a, b) => b.length - a.length).join('|')})\\b`, 'gi');

/** The British spelling of `to`, in the case of `word`: lower, Capitalised or UPPER. */
function sameCase(word: string, to: string): string {
  if (word.length > 1 && word === word.toUpperCase()) return to.toUpperCase();
  return word[0] === word[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to;
}

export default function spellEnGb(text: string): string {
  return text.replace(PATTERN, (word) => sameCase(word, WORDS.get(word.toLowerCase()) ?? word));
}
