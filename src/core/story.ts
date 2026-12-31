/**
 * The story of an island, told from what happened there. Each part is chosen by looking through
 * the finished history for the clearest case of something: the change that travelled furthest, the
 * loan that caught on, the cousins nobody would recognise. Nothing in it is made up.
 */
import { wordLikeness } from './analysis.ts';
import { CONCEPTS, CORE, NAME_SLOT, SLOTS, slotOf } from './concepts.ts';
import { type Grammar, PIECES, type Piece, Stage, dress, firstOf, grammarAt, markHistory, speechBefore } from './grammar.ts';
import {
  type Form,
  How,
  STEPS,
  STEP_YEARS,
  type Wave,
  type World,
  formAt,
  irregulars,
  lineage,
  snapshotAt,
  stockAt,
} from './history.ts';
import type { Word } from './phon.ts';
import type { Literacy } from './writing.ts';

/** A run of text, a village by its name at the time, or a word that can be heard. */
export type Bit = string | { village: number } | { word: Word; place: number };

/** What the map shows while a part is told. */
export type View =
  | { kind: 'speech' }
  | { kind: 'word'; slot: number }
  | { kind: 'wave'; id: number }
  | { kind: 'grammar'; piece: Piece }
  | { kind: 'writing'; script: number; letter: number };

export interface Part {
  id: 'landing' | 'change' | 'loan' | 'takeover' | 'writing' | 'grammar' | 'irregular' | 'parting' | 'cousins' | 'today';
  title: string;
  /** When it is told; the names in it are those of that time. */
  step: number;
  text: Bit[][];
  view: View;
  /** Villages to point out, the most important first. */
  places: number[];
}

const NUMBER = ['No', 'One', 'Two', 'Three', 'Four'];
const year = (step: number) => String(step * STEP_YEARS);
const gloss = (slot: number) => `‘${SLOTS[slot]!.gloss.replace(/ \(.*/, '')}’`;
const villages = (n: number) => `${n} ${n === 1 ? 'village' : 'villages'}`;

/** The item that scores highest, or null if none scores above zero; pauses after each. */
function* bestSteps<T>(items: Iterable<T>, score: (x: T) => number): Generator<void, T | null> {
  let found: T | null = null;
  let most = 0;
  for (const x of items) {
    const s = score(x);
    if (s > most) [found, most] = [x, s];
    yield;
  }
  return found;
}
const best = <T>(items: Iterable<T>, score: (x: T) => number): T | null => finish(bestSteps(items, score));

function finish<T>(steps: Generator<void, T>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

export function landing(w: World): Part {
  const say = (o: number): Bit => ({ word: formAt(w, o, slotOf('water'), 0)!.word, place: o });
  const list = (f: (o: number) => Bit[]): Bit[] =>
    w.origins.flatMap((o, i) => [...(i === 0 ? [] : [i === w.origins.length - 1 ? ' and ' : ', ']), ...f(o)]);
  return {
    id: 'landing',
    title: 'An empty island',
    step: 0,
    text: [
      [
        `${NUMBER[w.origins.length]} peoples come ashore, far apart, at `,
        ...list((o) => [{ village: o }]),
        '. They have never met, and their languages have nothing in common.',
      ],
      ['For ‘water’ they say ', ...list((o) => [say(o)]), '.'],
      [
        'From here on nobody is in charge. Children move to the next valley, neighbours copy each other, mountains keep them apart. Everything you are about to see came out of that.',
      ],
    ],
    view: { kind: 'speech' },
    places: w.origins,
  };
}

function change(w: World): Part | null {
  const reach = new Map<number, number>();
  for (const c of w.chronicles) {
    for (const x of c.waves) if (x.until === undefined) reach.set(x.wave.id, (reach.get(x.wave.id) ?? 0) + 1);
  }
  const all = w.chronicles.length;
  const words = (wave: Wave): number[] => {
    const before = snapshotAt(w.chronicles[wave.origin]!, wave.step - 1);
    if (!before) return [];
    return CORE.filter((s) => {
      const old = before.forms[s]!.word;
      return SLOTS[s]!.concept === s && wave.law!.run(old).key !== old.key;
    });
  };
  // One that stopped somewhere makes a line on the map; one that went everywhere doesn't.
  const wave = best(
    w.waves.filter((x) => x.law && x.step > 6),
    (x) => {
      const n = reach.get(x.id) ?? 0;
      return n > all * 0.7 || words(x).length < 3 ? 0 : n;
    },
  );
  if (!wave) return null;
  const { origin } = wave;
  const before = snapshotAt(w.chronicles[origin]!, wave.step - 1)!;
  const step = Math.min(STEPS, wave.step + 14);
  const then = w.chronicles.filter((c) =>
    c.waves.some((x) => x.wave.id === wave.id && x.step <= step && (x.until ?? Infinity) > step),
  ).length;
  const slots = words(wave).slice(0, 2);
  return {
    id: 'change',
    title: 'Somebody says it differently',
    step,
    text: [
      [
        `Around ${year(wave.step)}, people in `,
        { village: origin },
        ' begin to say some of their words another way. ',
        wave.law!.what,
      ],
      slots.flatMap((s, i): Bit[] => {
        const old = before.forms[s]!.word;
        return [
          i === 0 ? '' : ' ',
          `${gloss(s).replace(/^‘(.)/, (_, c: string) => `‘${c.toUpperCase()}`)} was `,
          { word: old, place: origin },
          ' and becomes ',
          { word: wave.law!.run(old), place: origin },
          '.',
        ];
      }),
      [
        `Nobody decides it, and every word with that sound goes along. Neighbours pick it up. By ${year(step)} it is heard in ${villages(then)}, and by ${year(STEPS)} in ${reach.get(wave.id)!}. Where it stopped, there is a line across the island. That line is an isogloss.`,
      ],
    ],
    view: { kind: 'wave', id: wave.id },
    places: [origin],
  };
}

function loan(w: World): Part | null {
  /** Where each borrowed word came in from strangers, and how many villages say it now. */
  const from = new Map<Form, { slot: number; n: number }>();
  for (let v = 0; v < w.chronicles.length; v++) {
    const { forms } = snapshotAt(w.chronicles[v]!, STEPS)!;
    CONCEPTS.forEach((c, slot) => {
      if (c.pos !== 'noun') return;
      const f = lineage(forms[slot]!).find((x) => x.how === How.Loan && x.from !== undefined && x.meant === slot);
      if (!f) return;
      const got = from.get(f);
      if (got) got.n++;
      else from.set(f, { slot, n: 1 });
    });
  }
  const found = best(from, ([f, { slot, n }]) =>
    // Better still when it's the kind of thing people trade, and from people of another stock.
    stockAt(w.chronicles[f.place]!, f.step) === stockAt(w.chronicles[f.from!]!, f.step)
      ? 0
      : n * (0.4 + CONCEPTS[slot]!.loan),
  );
  if (!found) return null;
  const [f, { slot, n }] = found;
  const own = formAt(w, f.place, slot, f.step - 1);
  return {
    id: 'loan',
    title: 'A word crosses over',
    step: f.step,
    text: [
      [
        `In ${year(f.step)} the people of `,
        { village: f.place },
        ' trade with strangers from ',
        { village: f.from! },
        `. They come home with a new word for ${gloss(slot)}: `,
        { word: f.word, place: f.place },
        '.',
      ],
      own
        ? ['Until then they had said ', { word: own.word, place: f.place }, '. The two words have no common origin, and never will.']
        : [],
      [
        `It catches on. By ${year(STEPS)} ${villages(n)} use it, and most have no idea that it was ever foreign. The colours on the map show whose word people use for ${gloss(slot)}.`,
      ],
    ].filter((p) => p.length > 0),
    view: { kind: 'word', slot },
    places: [f.place, f.from!],
  };
}

function takeover(w: World): Part | null {
  const kept = (t: World['takeovers'][number]) =>
    snapshotAt(w.chronicles[t.place]!, t.step)!.forms.flatMap((f, slot) =>
      f.how === How.Loan && f.from === undefined && f.step === t.step && f.place === t.place && slot < CONCEPTS.length ? [slot] : [],
    );
  const t = best(w.takeovers, (x) =>
    w.chronicles[x.place]!.founded >= x.step || stockAt(w.chronicles[x.place]!, x.step - 1) === stockAt(w.chronicles[x.from]!, x.step) ? 0 : 1 + kept(x).length,
  );
  if (!t) return null;
  const words = kept(t).slice(0, 3);
  const water = slotOf('water');
  return {
    id: 'takeover',
    title: 'A language is given up',
    step: t.step,
    text: [
      [
        `In ${year(t.step)} the people of `,
        { village: t.place },
        ' stop speaking their own language to their children, and speak that of ',
        { village: t.from },
        ' instead. The grandparents say ',
        { word: formAt(w, t.place, water, t.step - 1)!.word, place: t.place },
        ' for ‘water’; the children say ',
        { word: formAt(w, t.place, water, t.step)!.word, place: t.place },
        '.',
      ],
      words.length > 0
        ? [
            'A few homely words stay behind: ',
            ...words.flatMap((s, i): Bit[] => [
              i === 0 ? '' : ', ',
              { word: formAt(w, t.place, s, t.step)!.word, place: t.place },
              ` ${gloss(s)}`,
            ]),
            '. So does the name of the village. Names outlive languages.',
          ]
        : ['Only the name of the village stays behind. Names outlive languages.'],
    ],
    view: { kind: 'speech' },
    places: [t.place, t.from],
  };
}

function writing(w: World, l: Literacy): Part | null {
  const script = l.scripts[0];
  if (!script) return null;
  const { place, step } = script;
  const letter = Math.max(0, script.letters.findIndex((x) => x.drawn !== undefined));
  const drawn = script.letters[letter]?.drawn;
  const readers = l.scribes.filter((s) => s?.pages.some((p) => p.script === script.id && p.step <= STEPS)).length;
  return {
    id: 'writing',
    title: 'Somebody writes it down',
    step: Math.min(STEPS, step + 12),
    text: [
      [
        `In ${year(step)} someone in `,
        { village: place },
        ' has the idea that a drawing can stand for a sound.',
      ],
      drawn === undefined
        ? []
        : [
            `They draw ${gloss(slotOf(drawn))}, which they call `,
            { word: formAt(w, place, slotOf(drawn), step)!.word, place },
            ', and use the drawing for the sound the word begins with.',
          ],
      [
        `The idea travels faster than any language. ${readers > 1 ? `In time ${villages(readers)} learn these letters` : 'The letters stay at home'}, and every hand wears them down a little. Speech keeps moving, but spelling stays where it was.`,
      ],
    ].filter((p) => p.length > 0),
    view: { kind: 'writing', script: script.id, letter },
    places: [place],
  };
}

const PIECE: Record<Piece, string> = {
  the: '‘the’',
  in: '‘in’',
  object: 'the thing acted on',
  will: '‘will’',
  not: '‘not’',
};

function grammar(w: World, g: Grammar): Part | null {
  const cases = PIECES.filter((p) => p === 'the' || p === 'in').flatMap((piece) =>
    w.chronicles.flatMap((_, v) => {
      const m = grammarAt(g, v, STEPS)[piece];
      return m?.stage === Stage.Ending ? [{ piece, v, m }] : [];
    }),
  );
  const slot = slotOf('river');
  const found = best(cases, ({ piece, v, m }) => {
    const plain = formAt(w, v, slot, STEPS)!.word;
    const whole = dress(w, g, v, STEPS, slot, [piece]).word;
    // The clearest is one with a long history that can still be seen.
    return whole.s.length > plain.s.length ? markHistory(m).length + (firstOf(m).meant === slotOf('in') ? 0 : 3) : 0;
  });
  if (!found) return null;
  const { piece, v, m } = found;
  const first = firstOf(m);
  const line = markHistory(m);
  const stuck = line.find((x) => x.stage === Stage.Ending)!;
  const worn = line.find((x) => x.why === 'worn');
  return {
    id: 'grammar',
    title: 'A word becomes an ending',
    step: STEPS,
    text: [
      [
        `Around ${year(first.step)} people in `,
        { village: speechBefore(w, v, first.step) },
        ` begin to use their word for ${gloss(first.meant)}, `,
        { word: first.word, place: v },
        `, to say ${PIECE[piece]}.`,
      ],
      [
        ...(worn ? ['Nobody stresses it, so it wears down to ', { word: worn.word, place: v }, '. '] : []),
        `By ${year(stuck.step)} it has stuck to the ${m.after ? 'end' : 'front'} of the word beside it. Today `,
        { village: v },
        ' says ',
        { word: formAt(w, v, slot, STEPS)!.word, place: v },
        ` for ‘river’ and `,
        { word: dress(w, g, v, STEPS, slot, [piece]).word, place: v },
        ` for ‘${piece === 'in' ? 'in a' : piece} river’.`,
      ],
      ['That is where grammar comes from: it is made of old words that nobody recognises any more.'],
    ],
    view: { kind: 'grammar', piece },
    places: [v],
  };
}

function* irregular(w: World): Generator<void, Part | null> {
  const regularAt = (v: number, base: number, slot: number, step: number) => {
    const { forms } = snapshotAt(w.chronicles[speechBefore(w, v, step)]!, step)!;
    const [a, b] = [forms[base]!.word, forms[slot]!.word];
    return a.s.every((x, i) => b.s[i] === x);
  };
  const cases: { v: number; base: number; slot: number; far: number }[] = [];
  for (const [v, c] of w.chronicles.entries()) {
    const { forms } = snapshotAt(c, STEPS)!;
    for (const { base, slot } of irregulars(forms)) {
      // Both must come straight down from the beginning, with nothing but sound changes between.
      const plain = [base, slot].every((s) => lineage(forms[s]!).every((f) => f.how === How.Root || f.how === How.Law));
      if (!plain || SLOTS[slot]!.form !== 'plural' || SLOTS[slot]!.gloss.includes('(') || !regularAt(v, base, slot, 0)) continue;
      cases.push({ v, base, slot, far: 1 - wordLikeness(forms[base]!.word, forms[slot]!.word) });
    }
    yield;
  }
  const found = best(cases, (x) => x.far);
  if (!found) return null;
  const { v, base, slot } = found;
  const at = (s: number, step: number): Bit => {
    const place = speechBefore(w, v, step);
    return { word: formAt(w, place, s, step)!.word, place };
  };
  const steps = new Set([base, slot].flatMap((s) => lineage(formAt(w, v, s, STEPS)!).map((f) => f.step)));
  const broke = [...steps].sort((a, b) => a - b).find((s) => !regularAt(v, base, slot, s)) ?? STEPS;
  return {
    id: 'irregular',
    title: 'An accident sets hard',
    step: STEPS,
    text: [
      [
        `In the beginning the plural was simple: ${gloss(base)} was `,
        at(base, 0),
        `, and ${gloss(slot)} was `,
        at(slot, 0),
        ', the same word with an ending.',
      ],
      [
        `But sound changes care only about neighbouring sounds, and the ending gave one of the two words different neighbours. Around ${year(broke)} they part. Today in `,
        { village: v },
        ' they are ',
        at(base, STEPS),
        ' and ',
        at(slot, STEPS),
        '.',
      ],
      ['Children there have to learn that by heart, as English children learn foot and feet. It happened to English the same way.'],
    ],
    view: { kind: 'word', slot },
    places: [v],
  };
}

function* parting(w: World): Generator<void, Part | null> {
  const like = (a: number, b: number, step: number) => {
    const [x, y] = [a, b].map((v) => snapshotAt(w.chronicles[v]!, step)!.forms);
    let sum = 0;
    for (const s of CORE) if (x![s]!.ety === y![s]!.ety) sum += wordLikeness(x![s]!.word, y![s]!.word);
    return sum / CORE.length;
  };
  const pairs = w.contacts.flatMap((list, a) => list.filter((c) => c.to > a).map((c) => ({ a, b: c.to })));
  const found = yield* bestSteps(pairs, ({ a, b }) =>
    stockAt(w.chronicles[a]!, STEPS) === stockAt(w.chronicles[b]!, STEPS) ? Math.max(0, 0.75 - like(a, b, STEPS)) : 0,
  );
  if (!found) return null;
  const { a, b } = found;
  let step = STEPS;
  while (step > 0 && speechBefore(w, a, step) !== speechBefore(w, b, step)) step--;
  const home = speechBefore(w, a, step);
  // The same old words, where they have moved furthest from each other.
  const differ = CORE.flatMap((s) => {
    const [x, y] = [formAt(w, a, s, STEPS)!, formAt(w, b, s, STEPS)!];
    return SLOTS[s]!.concept === s && x.ety === y.ety && x.word.key !== y.word.key ? [{ s, like: wordLikeness(x.word, y.word) }] : [];
  })
    .sort((x, y) => x.like - y.like)
    .slice(0, 2)
    .map((x) => x.s);
  return {
    id: 'parting',
    title: 'One language becomes two',
    step: STEPS,
    text: [
      [
        { village: a },
        ' and ',
        { village: b },
        step > 0
          ? ` are neighbours. Until about ${year(step)} the speech of both was one and the same, that of `
          : ' are neighbours. In the beginning the speech of both was one and the same, that of ',
        { village: home },
        '.',
      ],
      differ.flatMap((s, i): Bit[] => [
        i === 0 ? 'Now one says ' : ', and one says ',
        { word: formAt(w, a, s, STEPS)!.word, place: a },
        ' where the other says ',
        { word: formAt(w, b, s, STEPS)!.word, place: b },
        `, for ${gloss(s)}`,
        ...(i === differ.length - 1 ? ['.'] : []),
      ]),
      ['There was no day on which one language became two. In every generation, children understood their parents.'],
    ],
    view: { kind: 'speech' },
    places: [a, b],
  };
}

function* cousins(w: World): Generator<void, Part | null> {
  let found: { slot: number; a: number; b: number; far: number } | null = null;
  // Straight down from the first settlers, with no borrowing and no coining on the way.
  const pure = (f: Form) => lineage(f).every((x) => x.how === How.Root || x.how === How.Law);
  for (const slot of CORE) {
    const kinds = new Map<string, number>();
    w.chronicles.forEach((_, v) => {
      const f = formAt(w, v, slot, STEPS)!;
      if (f.word.s.length >= 3 && pure(f) && !kinds.has(f.word.key)) kinds.set(f.word.key, v);
    });
    const at = [...kinds.values()];
    for (let i = 0; i < at.length; i++) {
      for (let k = i + 1; k < at.length; k++) {
        const [x, y] = [formAt(w, at[i]!, slot, STEPS)!, formAt(w, at[k]!, slot, STEPS)!];
        if (x.ety !== y.ety) continue;
        const far = 1 - wordLikeness(x.word, y.word);
        if (!found || far > found.far) found = { slot, a: at[i]!, b: at[k]!, far };
      }
    }
    yield;
  }
  if (!found || found.far < 0.3) return null;
  const { slot, a, b } = found;
  const line = lineage(formAt(w, a, slot, STEPS)!);
  return {
    id: 'cousins',
    title: 'Cousins nobody would recognise',
    step: STEPS,
    text: [
      [
        'In ',
        { village: a },
        ` ${gloss(slot)} is `,
        { word: line[line.length - 1]!.word, place: a },
        '. In ',
        { village: b },
        ' it is ',
        { word: formAt(w, b, slot, STEPS)!.word, place: b },
        '.',
      ],
      [
        'They are the same word. Both were once ',
        { word: line[0]!.word, place: line[0]!.place },
        `, handed down from parent to child for ${year(STEPS)} years without a break. All that ever happened to it was sound change, ${line.length - 1} times over on one side and ${lineage(formAt(w, b, slot, STEPS)!).length - 1} on the other.`,
      ],
      ['English wheel and Hindi chakkar are cousins like these. So are five and French cinq.'],
    ],
    view: { kind: 'word', slot },
    places: [a, b],
  };
}

function today(w: World): Part {
  const name = [...w.chronicles.keys()].reduce((a, b) => {
    const len = (v: number) => lineage(formAt(w, v, NAME_SLOT, STEPS)!).length;
    return len(b) > len(a) ? b : a;
  });
  const old = lineage(formAt(w, name, NAME_SLOT, STEPS)!);
  const { parts } = old[0]!;
  return {
    id: 'today',
    title: 'And this is only one island',
    step: STEPS,
    text: [
      [
        `${villages(w.chronicles.length)}, ${year(STEPS)} years, and ${w.waves.filter((x) => x.law).length} changes of pronunciation, each begun by someone in particular.`,
      ],
      parts
        ? [
            'Even the names on the map have a story. ',
            { village: name },
            ' was once ',
            { word: old[0]!.word, place: name },
            ', made of ',
            { word: parts[0].word, place: name },
            ' and ',
            { word: parts[1].word, place: name },
            '. No one who lives there knows it now.',
          ]
        : [],
      ['The rest is yours to find. Tap any village to hear it speak, or grow another island: it will have a story nobody has read.'],
    ].filter((p) => p.length > 0),
    view: { kind: 'speech' },
    places: [name],
  };
}

/** The whole story, a little at a time, in the order it happened, leaving out whatever this island never saw. */
export function* tellStorySteps(w: World, g: Grammar, l: Literacy): Generator<void, Part[]> {
  const middle: (Part | null)[] = [];
  for (const make of [() => change(w), () => loan(w), () => takeover(w), () => writing(w, l), () => grammar(w, g)]) {
    middle.push(make());
    yield;
  }
  const ending = middle.pop() ?? null;
  const end = [yield* parting(w), yield* irregular(w), ending, yield* cousins(w)];
  const told = (list: (Part | null)[]) => list.filter((p) => p !== null);
  return [landing(w), ...told(middle).sort((a, b) => a.step - b.step), ...told(end), today(w)];
}

export const tellStory = (w: World, g: Grammar, l: Literacy): Part[] => finish(tellStorySteps(w, g, l));

