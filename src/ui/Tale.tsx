import { SLOTS } from '../core/concepts.ts';
import { PIECES, type Piece, Stage, speechBefore } from '../core/grammar.ts';
import { STEPS, STEP_YEARS } from '../core/history.ts';
import { type Said, TALE, TALE_NAME, say } from '../core/phrases.ts';
import { Hear, LinkButton, Section, Spell } from './Word.tsx';
import { WrittenLine } from './Writing.tsx';
import { lineOf, talk } from './sound.ts';
import { grammar, languageOf, languagesNow, nameOf, open, replace, step, world } from './store.ts';

/** A sentence word by word, with what each word means, how it is written, and its English. */
export function Sentence(p: { said: Said[]; place: number; at?: number; id: string; english: string; on?: boolean }) {
  return (
    <div class={`phrase${p.on ? ' said' : ''}`}>
      <div class="gloss">
        {p.said.map((x, i) => (
          <span key={i}>
            <Spell word={x.word} />
            <small>{x.gloss}</small>
          </span>
        ))}
        <Hear id={p.id} lines={[{ words: p.said.map((x) => x.word), place: p.place }]} what={p.english} />
      </div>
      <WrittenLine place={p.place} said={p.said} at={p.at ?? step.value} />
      <p>{p.english}</p>
    </div>
  );
}

/** Which village tells the tale unless another is asked for: the one at the heart of the biggest language. */
export const teller = (place?: number): number => place ?? languagesNow.value[0]?.centre ?? world.value!.origins[0]!;

/**
 * The village where it is told in the year shown. A village tells the tale in the language it had
 * then, or before it was founded, in that of its founders; a line that is followed leads back from
 * the language it has today.
 */
export function toldAt({ place, line }: { place?: number; line?: number }): number {
  const w = world.value!;
  const home = teller(place);
  const now = line === undefined ? Math.max(step.value, w.chronicles[home]!.founded) : STEPS;
  return speechBefore(w, home, step.value, now);
}

/** The years shown when one line is followed: every five centuries. */
const EVERY = 20;

export function TalePanel({ place, line }: { place?: number; line?: number }) {
  const w = world.value!;
  const g = grammar.value;
  const home = teller(place);
  const from = toldAt({ place, line });
  if (line !== undefined) return <OneLine home={home} line={line} />;
  const told = TALE.map((c) => say(w, g, from, step.value, c));
  const id = `tale${home}/${step.value}`;
  const now = lineOf(id);
  const others = languagesNow.value.filter((l) => l.id !== languageOf.value[home]).slice(0, 8);
  return (
    <>
      <p>
        One small story, as they tell it in{' '}
        <LinkButton onClick={() => open({ kind: 'village', id: from })}>{nameOf(from)}</LinkButton> in{' '}
        {step.value * STEP_YEARS}.{' '}
        {from !== home && <>The people whose children will found {nameOf(home, STEPS)} live here now. </>}
        Drag the years to hear it change, or tap another village.
      </p>
      <button
        type="button"
        class="btn primary"
        onClick={() => void talk(id, told.map((said) => ({ words: said.map((x) => x.word), place: from })), 420)}
      >
        {now >= 0 ? 'Stop' : 'Tell me the tale'}
      </button>
      {TALE.map((c, i) => (
        <div key={i} class="tale-line">
          <Sentence said={told[i]!} place={from} id={`${id}/${i}`} english={c.english} on={now === i} />
          <LinkButton onClick={() => open({ kind: 'tale', place: home, line: i })}>Follow this line down the years</LinkButton>
        </div>
      ))}
      {others.length > 0 && (
        <Section title="Hear it in another language">
          <div class="chips">
            {others.map((l) => (
              <button key={l.id} type="button" class="chip" onClick={() => replace({ kind: 'tale', place: l.centre })}>
                {l.name}
              </button>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

function OneLine({ home, line }: { home: number; line: number }) {
  const w = world.value!;
  const clause = TALE[line]!;
  const told: { at: number; from: number; said: Said[] }[] = [];
  for (let at = 0; at <= STEPS; at += EVERY) {
    const from = speechBefore(w, home, at);
    told.push({ at, from, said: say(w, grammar.value, from, at, clause) });
  }
  const id = `line${home}/${line}`;
  const now = lineOf(id);
  return (
    <>
      <p>
        “{clause.english.replace(/[“”]/g, '')}” as the people of {nameOf(home, STEPS)} and those before them
        have said it.
      </p>
      <button
        type="button"
        class="btn primary"
        onClick={() => void talk(id, told.map((t) => ({ words: t.said.map((x) => x.word), place: t.from })), 420)}
      >
        {now >= 0 ? 'Stop' : 'Hear 3,000 years in one go'}
      </button>
      <ol class="ages-of">
        {told.map(({ at, from, said }, i) => (
          <li key={at}>
            <h3>
              {at * STEP_YEARS}, in {nameOf(from, at)}
            </h3>
            <Sentence said={said} place={from} at={at} id={`${id}/${at}`} english={news(told[i - 1]?.said, said)} on={now === i} />
          </li>
        ))}
      </ol>
      <div class="pair">
        <button type="button" class="btn" onClick={() => replace({ kind: 'tale', place: home, line: (line + TALE.length - 1) % TALE.length })}>
          Previous line
        </button>
        <button type="button" class="btn" onClick={() => replace({ kind: 'tale', place: home, line: (line + 1) % TALE.length })}>
          Next line
        </button>
      </div>
    </>
  );
}

const CALLED: Record<Piece, string> = {
  the: '‘the’',
  in: '‘in’',
  object: 'a mark for the object',
  will: '‘will’',
  not: '‘not’',
};
const listed = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** What is new in a sentence since the last time it was heard, in a few words. */
function news(before: Said[] | undefined, now: Said[]): string {
  if (!before) return 'The oldest way anyone can trace.';
  const bits = (x: Said[]) => x.flatMap((s) => (s.piece ? [`${s.piece}`] : s.gloss.split('-').length > 1 ? s.gloss.split('-').map((b) => `-${b}`) : []));
  const [old, fresh] = [bits(before), bits(now)];
  const stuck = PIECES.filter((p) => fresh.includes(`-${p}`) && !old.includes(`-${p}`));
  const begun = PIECES.filter((p) => fresh.includes(p) && !old.includes(p) && !old.includes(`-${p}`) && !stuck.includes(p));
  const out: string[] = [];
  if (begun.length) out.push(`There is a new word for ${listed(begun.map((p) => CALLED[p]))}.`);
  if (stuck.length) out.push(`${listed(stuck.map((p) => CALLED[p]))} ${stuck.length > 1 ? 'have' : 'has'} become part of the word beside it.`);
  // Small words come and go without the others moving.
  const order = (x: Said[]) => x.flatMap((s) => s.gloss.split('-').filter((b) => !s.piece && !(PIECES as readonly string[]).includes(b)));
  if (order(before).join() !== order(now).join()) out.push('The words stand in a new order.');
  const same = before.map((x) => x.word.key).join() === now.map((x) => x.word.key).join();
  const text = out.length ? out.join(' ') : same ? 'Nothing has changed.' : 'Only the sounds, or the words themselves, have changed.';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export const taleTitle = (line?: number) => (line === undefined ? TALE_NAME : 'One line of the tale');
export const STAGE_NAME: Record<Stage, string> = {
  [Stage.Beside]: 'said along with the old word',
  [Stage.Word]: 'a word of its own',
  [Stage.Ending]: 'part of the word beside it',
};
export const glossOf = (slot: number) => `‘${SLOTS[slot]!.gloss}’`;
