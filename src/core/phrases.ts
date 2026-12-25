import { CONCEPTS, INFLECTED, SLOTS, slotOf } from './concepts.ts';
import type { Form, Snapshot, Syntax } from './history.ts';
import { Rng } from './rng.ts';

/** One word of a sentence, as a slot in the lexicon. */
export type Role = 'subject' | 'verb' | 'object' | 'adjective' | 'relation' | 'place';
export interface Phrase {
  english: string;
  words: { slot: number; role: Role }[];
}

const PEOPLE = 'man woman child mother father brother king'.split(' ');
const BEASTS = 'wolf dog bear bird cow'.split(' ');
const VERBS: Record<string, { who: string[]; what: string[] }> = {
  see: { who: [...PEOPLE, ...BEASTS], what: 'moon star boat wolf fire mountain snake king bird road'.split(' ') },
  hear: { who: PEOPLE, what: 'wolf dog bird sea wind rain river king'.split(' ') },
  eat: { who: [...PEOPLE, 'dog', 'bear'], what: 'fish bread egg honey sheep cow'.split(' ') },
  drink: { who: [...PEOPLE, 'dog', 'cow'], what: 'water beer wine'.split(' ') },
  burn: { who: PEOPLE, what: 'house boat wood field letter bridge'.split(' ') },
  cut: { who: PEOPLE, what: 'tree bread cloth hair grass wood'.split(' ') },
  make: { who: PEOPLE, what: 'boat pot knife bread bridge wheel house'.split(' ') },
  give: { who: PEOPLE, what: 'gold iron knife pot salt letter egg'.split(' ') },
  take: { who: PEOPLE, what: 'gold iron knife pot salt letter horn egg'.split(' ') },
  know: { who: PEOPLE, what: 'name word road king'.split(' ') },
};
const SCENES = 'river house village field market road mountain sea boat snow'.split(' ');
const ADJ: Record<string, string[]> = {
  water: ['cold', 'warm', 'good'],
  wine: ['red', 'white', 'good', 'old', 'bad'],
  beer: ['cold', 'black', 'good', 'bad'],
  bread: ['black', 'white', 'warm', 'good', 'dry'],
  gold: ['red', 'good', 'old'],
  iron: ['black', 'good', 'strong'],
  hair: ['long', 'black', 'red', 'white'],
  rain: ['cold', 'warm'],
  wind: ['cold', 'warm', 'strong', 'dry'],
  sea: ['cold', 'green', 'big'],
  name: ['old', 'new', 'good', 'long'],
  word: ['old', 'new', 'good', 'bad', 'long'],
};
const ANY = ['big', 'small', 'old', 'good', 'black', 'white', 'red', 'new'];

const clean = (gloss: string) => gloss.replace(/ \(.*/, '');

/** Makes a sentence such as “The wolves saw the white moon in the river.” */
export function makePhrase(seed: number): Phrase {
  const rng = new Rng(seed, 81);
  const verb = rng.pick(Object.keys(VERBS));
  const { who, what } = VERBS[verb]!;
  const subject = rng.pick(who);
  let object = rng.pick(what);
  while (object === subject) object = rng.pick(what);
  const adj = rng.bool(0.75) ? rng.pick(ADJ[object] ?? ANY) : null;
  const scenes = SCENES.filter((s) => s !== object && s !== subject);
  const scene = rng.bool(0.6) ? rng.pick(scenes) : null;

  const many = INFLECTED[slotOf(subject)]! >= 0 && rng.bool(0.3);
  const subjectSlot = many ? INFLECTED[slotOf(subject)]! : slotOf(subject);
  const past = INFLECTED[slotOf(verb)]!;
  const words: Phrase['words'] = [
    { slot: subjectSlot, role: 'subject' },
    { slot: past, role: 'verb' },
  ];
  if (adj) words.push({ slot: slotOf(adj), role: 'adjective' });
  words.push({ slot: slotOf(object), role: 'object' });
  if (scene) words.push({ slot: slotOf('in'), role: 'relation' }, { slot: slotOf(scene), role: 'place' });

  const e = (slot: number) => clean(SLOTS[slot]!.gloss);
  const english = [
    `The ${e(subjectSlot)} ${e(past)} the ${adj ? `${adj} ` : ''}${CONCEPTS[slotOf(object)]!.gloss}`,
    scene ? ` in the ${scene}` : '',
    '.',
  ].join('');
  return { english, words };
}

/** Puts the words of a sentence in the order a language uses. */
export function arrange(p: Phrase, syntax: Syntax): Phrase['words'] {
  const get = (r: Role) => p.words.filter((w) => w.role === r);
  const object = syntax.adjFirst
    ? [...get('adjective'), ...get('object')]
    : [...get('object'), ...get('adjective')];
  // Verb-last languages put “in” after its noun; the others put it before.
  const place =
    syntax.order === 'SOV' ? [...get('place'), ...get('relation')] : [...get('relation'), ...get('place')];
  const [s, v] = [get('subject'), get('verb')];
  if (syntax.order === 'SOV') return [...s, ...place, ...object, ...v];
  if (syntax.order === 'VSO') return [...v, ...s, ...object, ...place];
  return [...s, ...v, ...object, ...place];
}

export function say(p: Phrase, at: Snapshot): { form: Form; slot: number }[] {
  return arrange(p, at.syntax).map(({ slot }) => ({ slot, form: at.forms[slot]! }));
}
