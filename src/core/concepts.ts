/** What a word can be recoined from: one other meaning, or two joined together (modifier, head). */
export type Source = string | [string, string];

export interface Concept {
  id: string;
  gloss: string;
  pos: 'noun' | 'verb' | 'adj' | 'number' | 'other';
  /** How strongly the word resists being replaced, 0–1. After the ranking of stable meanings. */
  stable: number;
  /** How readily the word is borrowed from strangers, 0–1. */
  loan: number;
  from: Source[];
  plural?: string;
  past?: string;
}

const list: Concept[] = [];
type More = Partial<Pick<Concept, 'plural' | 'past'>>;
function add(pos: Concept['pos'], stable: number, loan: number, gloss: string, from = '', more: More = {}) {
  const id = gloss.replace(/ .*/, '').toLowerCase();
  const sources = from
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s): Source => (s.includes('+') ? (s.split('+') as [string, string]) : s));
  list.push({ id, gloss, pos, stable, loan, from: sources, ...more });
}
const noun = (gloss: string, stable: number, loan: number, from = '', plural?: string) =>
  add('noun', stable, loan, gloss, from, plural ? { plural } : {});
const verb = (gloss: string, stable: number, from = '', past?: string) =>
  add('verb', stable, 0.06, gloss, from, past ? { past } : {});
const adj = (gloss: string, stable: number, from = '') => add('adj', stable, 0.08, gloss, from);

// Shifts and compounds follow paths real languages have taken: French tête ‘head’ from a word
// for ‘pot’, English window from ‘wind-eye’, German Handschuh ‘glove’ from ‘hand-shoe’.
noun('head', 0.6, 0.04, 'pot, stone, mountain');
noun('hand', 0.85, 0.02, 'take', 'hands');
noun('foot', 0.8, 0.02, 'root', 'feet');
noun('eye', 0.92, 0.01, 'see', 'eyes');
noun('ear', 0.88, 0.01, 'hear, leaf', 'ears');
noun('mouth', 0.7, 0.03, 'speak, river');
noun('tooth', 0.9, 0.01, 'bone, stone+bone', 'teeth');
noun('tongue', 0.92, 0.01, 'speak, mouth');
noun('nose', 0.86, 0.02, 'horn');
noun('blood', 0.85, 0.02, 'red+water, red');
noun('bone', 0.8, 0.03, 'stone, white+wood', 'bones');
noun('heart', 0.8, 0.02, 'blood, blood+stone', 'hearts');
noun('skin', 0.55, 0.06, 'cloth, leaf');
noun('hair', 0.65, 0.04, 'grass, head+grass');
noun('water', 0.86, 0.02, 'rain, river, drink');
noun('fire', 0.84, 0.02, 'burn, red, sun');
noun('stone', 0.8, 0.03, 'bone, mountain', 'stones');
noun('earth', 0.65, 0.05, 'field, dry+field');
noun('sky', 0.55, 0.06, 'god, high+wind, star+field');
noun('sun', 0.87, 0.02, 'day+fire, day, fire');
noun('moon', 0.82, 0.02, 'night+sun, white+star, night');
noun('star', 0.88, 0.02, 'night+fire, eye+sky, fire', 'stars');
noun('wind', 0.76, 0.03, 'speak, cold+sky');
noun('rain', 0.7, 0.03, 'water, sky+water, fall');
noun('river', 0.5, 0.09, 'water, run, road+water', 'rivers');
noun('sea', 0.5, 0.12, 'water, big+water, salt+water');
noun('mountain', 0.5, 0.12, 'stone, big+stone, head', 'mountains');
noun('tree', 0.72, 0.03, 'wood', 'trees');
noun('leaf', 0.78, 0.03, 'tree+hand, tree+hair, green', 'leaves');
noun('root', 0.74, 0.03, 'foot, tree+foot');
noun('wood', 0.5, 0.08, 'tree, mountain', 'forests');
noun('grass', 0.5, 0.05, 'green, earth+hair');
noun('snow', 0.62, 0.05, 'white, cold+rain');
noun('night', 0.85, 0.02, 'black, sleep');
noun('day', 0.75, 0.03, 'sun, white');
noun('year', 0.7, 0.05, 'sun+road, snow');
noun('smoke', 0.72, 0.03, 'fire+wind, burn');
noun('sand', 0.55, 0.06, 'dry+earth, small+stone');
noun('dog', 0.72, 0.05, 'small+wolf', 'dogs');
noun('fish', 0.82, 0.04, 'water+snake, river+bird', 'fish (plural)');
noun('bird', 0.6, 0.05, 'feather, sky+child', 'birds');
noun('cow', 0.6, 0.22, 'horn, big+sheep', 'cows');
noun('sheep', 0.55, 0.22, 'white+cow, hair', 'sheep (plural)');
noun('wolf', 0.6, 0.06, 'big+dog, wood+dog', 'wolves');
noun('snake', 0.6, 0.05, 'earth+fish, long', 'snakes');
noun('bear', 0.4, 0.06, 'honey+wolf, big+wolf');
noun('egg', 0.78, 0.03, 'bird+stone, white+stone', 'eggs');
noun('feather', 0.7, 0.03, 'bird+leaf, bird+hair, leaf');
noun('horn', 0.76, 0.04, 'head+bone, bone', 'horns');
noun('man', 0.6, 0.04, 'strong, old+child', 'men');
noun('woman', 0.66, 0.04, 'mother, house+mother', 'women');
noun('child', 0.45, 0.05, 'small, small+man', 'children');
noun('mother', 0.86, 0.02, 'woman');
noun('father', 0.84, 0.02, 'old+man');
noun('brother', 0.76, 0.03, 'mother+child, house+man', 'brothers');
noun('king', 0.3, 0.5, 'head, big+man, father', 'kings');
noun('name', 0.86, 0.03, 'word, speak');
noun('word', 0.45, 0.12, 'speak, mouth, tongue', 'words');
noun('god', 0.45, 0.3, 'sky, sky+father, king', 'gods');
noun('house', 0.55, 0.14, 'skin, wood, fire+skin', 'houses');
noun('village', 0.4, 0.3, 'house, man+field');
noun('field', 0.5, 0.12, 'earth, grass+earth', 'fields');
noun('road', 0.4, 0.2, 'go, foot+earth', 'roads');
noun('bridge', 0.35, 0.35, 'river+road, wood+road');
noun('boat', 0.4, 0.35, 'tree, water+house, wood', 'boats');
noun('bread', 0.35, 0.35, 'eat, warm+earth');
noun('salt', 0.6, 0.35, 'sea+sand, white+sand');
noun('honey', 0.65, 0.2, 'gold+water, good');
noun('beer', 0.3, 0.55, 'drink, bread+water');
noun('wine', 0.4, 0.75, 'drink, blood, red+water');
noun('iron', 0.35, 0.6, 'black+stone, strong+stone');
noun('gold', 0.4, 0.55, 'sun+stone, red+stone');
noun('knife', 0.35, 0.35, 'cut, iron, long+tooth', 'knives');
noun('pot', 0.35, 0.35, 'head, earth, fire+stone', 'pots');
noun('cloth', 0.35, 0.4, 'skin, leaf');
noun('wheel', 0.4, 0.55, 'run, sun, road+foot');
noun('market', 0.2, 0.7, 'road+field, give+field');
noun('letter', 0.15, 0.85, 'leaf, cut, word+leaf');
verb('eat', 0.86, 'mouth, take', 'ate');
verb('drink', 0.84, 'water', 'drank');
verb('see', 0.8, 'eye, know', 'saw');
verb('hear', 0.84, 'ear', 'heard');
verb('speak', 0.45, 'mouth, word', 'spoke');
verb('know', 0.7, 'see, hear', 'knew');
verb('sleep', 0.76, 'night, fall', 'slept');
verb('die', 0.84, 'fall, sleep, go', 'died');
verb('give', 0.8, 'hand', 'gave');
verb('take', 0.5, 'hand', 'took');
verb('come', 0.78, 'go, foot', 'came');
verb('go', 0.5, 'foot, road', 'went');
verb('make', 0.55, 'hand, give', 'made');
verb('sing', 0.6, 'speak, bird', 'sang');
verb('fall', 0.55, 'rain, go', 'fell');
verb('burn', 0.7, 'fire', 'burned');
verb('cut', 0.55, 'knife', 'cut (past)');
verb('run', 0.55, 'go, foot, river', 'ran');
adj('big', 0.6, 'strong, long');
adj('small', 0.55, 'child');
adj('good', 0.6, 'strong, honey');
adj('bad', 0.45, 'black, dry');
adj('old', 0.65, 'year, father');
adj('new', 0.86, 'green, child');
adj('red', 0.78, 'blood, fire');
adj('white', 0.7, 'snow, day');
adj('black', 0.7, 'night, smoke, burn');
adj('green', 0.66, 'grass, leaf');
adj('long', 0.76, 'river, road');
adj('high', 0.5, 'mountain, sky');
adj('cold', 0.7, 'snow, night');
adj('warm', 0.66, 'sun, fire, burn');
adj('dry', 0.66, 'sand, burn');
adj('strong', 0.45, 'iron, man, bone');
add('number', 0.95, 0.01, 'one', 'this');
add('number', 0.98, 0.01, 'two', '');
add('number', 0.98, 0.01, 'three', '');
add('number', 0.94, 0.02, 'four', '');
add('number', 0.94, 0.02, 'five', 'hand');
add('number', 0.92, 0.03, 'ten', 'two+hand');
add('other', 0.98, 0.0, 'I', '');
add('other', 0.97, 0.0, 'you', '');
add('other', 0.95, 0.0, 'we', '');
add('other', 0.95, 0.0, 'who', '');
add('other', 0.86, 0.0, 'not', '');
add('other', 0.85, 0.0, 'this', '');
add('other', 0.7, 0.02, 'in', 'mouth, heart');
add('other', 0.6, 0.02, 'and', 'this');

export const CONCEPTS: readonly Concept[] = list;
export const CONCEPT_INDEX = new Map(CONCEPTS.map((c, i) => [c.id, i]));

/**
 * The slots of a village's lexicon: every concept, then the inflected forms (each a word in its
 * own right, so sound laws can wear a plural away from its singular), then the village's name.
 */
export interface Slot {
  gloss: string;
  /** Index of the concept this belongs to; -1 for the village name. */
  concept: number;
  form: 'base' | 'plural' | 'past' | 'name';
}

export const SLOTS: readonly Slot[] = [
  ...CONCEPTS.map((c, i): Slot => ({ gloss: c.gloss, concept: i, form: 'base' })),
  ...CONCEPTS.flatMap((c, i): Slot[] =>
    c.plural ? [{ gloss: c.plural, concept: i, form: 'plural' }] : [],
  ),
  ...CONCEPTS.flatMap((c, i): Slot[] =>
    c.past ? [{ gloss: c.past, concept: i, form: 'past' }] : [],
  ),
  { gloss: 'the village’s name', concept: -1, form: 'name' },
];
export const NAME_SLOT = SLOTS.length - 1;

/** The slot of a concept's plural or past form, or -1. */
export const INFLECTED: readonly number[] = CONCEPTS.map((_, i) =>
  SLOTS.findIndex((s) => s.concept === i && s.form !== 'base'),
);

export function slotOf(id: string): number {
  const i = CONCEPT_INDEX.get(id);
  if (i === undefined) throw new Error(`No such concept: ${id}`);
  return i;
}

/** The most stable meanings, used to judge how alike two languages are. */
export const CORE: readonly number[] = CONCEPTS.map((c, i) => [c.stable, i] as const)
  .sort((a, b) => b[0] - a[0] || a[1] - b[1])
  .slice(0, 48)
  .map(([, i]) => i);
