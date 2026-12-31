import { CONCEPTS, INFLECTED, SLOTS, slotOf } from './concepts.ts';
import { type Grammar, type Piece, Stage, dress, grammarAt } from './grammar.ts';
import { type World, snapshotAt } from './history.ts';
import type { Word } from './phon.ts';
import { Rng } from './rng.ts';

/** Something to say, before any language has put it into words. */
export interface Clause {
  english: string;
  subject: number;
  /** ‘A wolf’ rather than ‘the wolf’, or a word such as ‘I’ that never takes ‘the’. */
  bare?: boolean;
  verb: number;
  /** Said of what is still to come. */
  future?: boolean;
  not?: boolean;
  object?: number;
  adjective?: number;
  place?: number;
  placeAdjective?: number;
}

/** One word as it is said, and what is in it. */
export interface Said {
  word: Word;
  gloss: string;
  /** The word’s place in the lexicon, if nothing has stuck to it. */
  slot: number | null;
  /** The piece of grammar it is, if it is one. */
  piece: Piece | null;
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

const glossOf = (slot: number) => SLOTS[slot]!.gloss.replace(/ \(.*/, '');

/** Makes a sentence such as “The wolves saw the white moon in the river.” */
export function makePhrase(seed: number): Clause {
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
  const future = rng.bool(0.3);
  const not = rng.bool(0.25);
  const subjectSlot = many ? INFLECTED[slotOf(subject)]! : slotOf(subject);
  const verbSlot = future ? slotOf(verb) : INFLECTED[slotOf(verb)]!;
  const does = future
    ? `will ${not ? 'not ' : ''}${verb}`
    : not
      ? `did not ${verb}`
      : glossOf(verbSlot);
  const english = [
    `The ${glossOf(subjectSlot)} ${does} the ${adj ? `${adj} ` : ''}${CONCEPTS[slotOf(object)]!.gloss}`,
    scene ? ` in the ${scene}` : '',
    '.',
  ].join('');
  return {
    english,
    subject: subjectSlot,
    verb: verbSlot,
    future,
    not,
    object: slotOf(object),
    ...(adj ? { adjective: slotOf(adj) } : {}),
    ...(scene ? { place: slotOf(scene) } : {}),
  };
}

const past = (id: string) => INFLECTED[slotOf(id)]!;
/**
 * One small story, told in every village at every time, as linguists have long done with ‘The
 * North Wind and the Sun’. Between them its lines need every piece of grammar there is.
 */
export const TALE: readonly Clause[] = [
  { english: 'A wolf came in the night.', subject: slotOf('wolf'), bare: true, verb: past('come'), place: slotOf('night') },
  {
    english: 'The wolf saw the white moon in the river.',
    subject: slotOf('wolf'),
    verb: past('see'),
    object: slotOf('moon'),
    adjective: slotOf('white'),
    place: slotOf('river'),
  },
  { english: '“I will eat the moon.”', subject: slotOf('i'), bare: true, verb: slotOf('eat'), future: true, object: slotOf('moon') },
  { english: 'The moon did not hear the wolf.', subject: slotOf('moon'), verb: past('hear'), not: true, object: slotOf('wolf') },
  {
    english: 'The wolf fell in the cold river.',
    subject: slotOf('wolf'),
    verb: past('fall'),
    place: slotOf('river'),
    placeAdjective: slotOf('cold'),
  },
  { english: 'The river took the wolf.', subject: slotOf('river'), verb: past('take'), object: slotOf('wolf') },
  { english: 'The moon will not die.', subject: slotOf('moon'), verb: slotOf('die'), future: true, not: true },
];
export const TALE_NAME = 'The wolf and the moon';

const LABEL: Record<Piece, string> = { the: 'the', in: 'in', object: 'object', will: 'will', not: 'not' };

/** How a village would say something at a step, word by word. Without a grammar, only plain words are used. */
export function say(world: World, grammar: Grammar | null, place: number, step: number, c: Clause): Said[] {
  const { forms, syntax } = snapshotAt(world.chronicles[place]!, step)!;
  const marks = grammar && grammarAt(grammar, place, step);
  const plain = (slot: number): Said => ({ word: forms[slot]!.word, gloss: glossOf(slot), slot, piece: null });
  const small = (piece: Piece): Said => ({ word: marks![piece]!.word, gloss: LABEL[piece], slot: null, piece });
  const free = (piece: Piece) => marks?.[piece]?.stage === Stage.Word;

  /** A word with whatever has stuck to it. */
  const dressed = (slot: number, pieces: readonly Piece[]): Said => {
    if (!grammar || !pieces.some((p) => marks![p]?.stage === Stage.Ending)) return plain(slot);
    const d = dress(world, grammar, place, step, slot, pieces);
    const gloss = [...d.before.map((p) => LABEL[p]), glossOf(slot), ...d.after.map((p) => LABEL[p])].join('-');
    return { word: d.word, gloss, slot: null, piece: null };
  };

  /** A noun with its adjective and small words; the pieces come in the order they stand outwards. */
  const group = (slot: number, pieces: Piece[], adjective?: number): Said[] => {
    const noun = dressed(slot, pieces);
    const adj = adjective === undefined ? [] : [plain(adjective)];
    let out = syntax.adjFirst ? [...adj, noun] : [noun, ...adj];
    for (const p of pieces) {
      if (free(p)) out = marks![p]!.after ? [...out, small(p)] : [small(p), ...out];
      else if (p === 'in' && marks?.in?.stage !== Stage.Ending) {
        // Everyone has some word for ‘in’, from the very beginning.
        out = syntax.order === 'SOV' ? [...out, plain(slotOf('in'))] : [plain(slotOf('in')), ...out];
      }
    }
    return out;
  };

  const subject = group(c.subject, c.bare ? [] : ['the']);
  const object = c.object === undefined ? [] : group(c.object, ['the', 'object'], c.adjective);
  const where = c.place === undefined ? [] : group(c.place, ['the', 'in'], c.placeAdjective);

  let verb = [dressed(c.verb, c.future ? ['will'] : [])];
  if (c.future && free('will')) verb = marks!.will!.after ? [...verb, small('will')] : [small('will'), ...verb];
  if (c.not) {
    const m = marks?.not;
    // The old word stays in front until the new one can do without it.
    const old = m?.beside
      ? { word: m.beside.word, gloss: 'not', slot: null, piece: 'not' as const }
      : plain(slotOf('not'));
    if (!m) verb = [old, ...verb];
    else if (m.stage === Stage.Beside) verb = m.after ? [old, ...verb, small('not')] : [small('not'), old, ...verb];
    else verb = m.after ? [...verb, small('not')] : [small('not'), ...verb];
  }

  if (syntax.order === 'SOV') return [...subject, ...where, ...object, ...verb];
  if (syntax.order === 'VSO') return [...verb, ...subject, ...object, ...where];
  return [...subject, ...verb, ...object, ...where];
}

