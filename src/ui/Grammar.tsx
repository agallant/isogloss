import type { ComponentChildren } from 'preact';
import { type Mark, PIECES, type Piece, Stage, dress, firstOf, grammarAt, markHistory } from '../core/grammar.ts';
import { slotOf } from '../core/concepts.ts';
import { STEP_YEARS } from '../core/history.ts';
import { toRoman } from '../core/phon.ts';
import { STAGE_NAME, glossOf } from './Tale.tsx';
import { Hear, LinkButton, Section, Spell } from './Word.tsx';
import { grammar, nameOf, open, replace, speechAt, step, world } from './store.ts';

const PIECE: Record<Piece, { name: string; what: string; real: string }> = {
  the: {
    name: 'the',
    what: 'No language here began with a word for ‘the’. It comes from a word that points, such as ‘this’, said so often that it stops pointing.',
    real: 'English the and that were once one word, and French le was Latin ille ‘that’. In Swedish it became an ending: hus is ‘house’, huset is ‘the house’.',
  },
  in: {
    name: 'in',
    what: 'Every language has a word for ‘in’, but it is short and always beside a noun. It sticks to the noun and becomes an ending, and in time may be replaced by a new word, such as ‘house’ or ‘heart’.',
    real: 'Hungarian házban ‘in the house’ ends in what was once a word for ‘inside’. French chez ‘at the home of’ was Latin casa ‘house’.',
  },
  object: {
    name: 'mark of the object',
    what: 'Some languages mark what is acted on. The mark can come from ‘take’: ‘take the bread, eat’ becomes one act, and ‘take’ is left with nothing to do but point at the bread.',
    real: 'Chinese bǎ, which marks an object, was once a verb meaning ‘take hold of’.',
  },
  will: {
    name: 'will',
    what: 'Languages without a future say ‘I eat tomorrow’. A verb such as ‘go’ or ‘come’ turns into a sign of what is to come.',
    real: 'English going to is becoming gonna. French chanterai ‘I will sing’ is Latin cantare habeo ‘I have to sing’, run together.',
  },
  not: {
    name: 'not',
    what: '‘Not’ is short and easily missed, so people add something small to it: ‘not a hair’, ‘not a bone’. The addition comes to be expected, and then the old word is dropped.',
    real: 'French pas in je ne sais pas ‘I don’t know’ was once ‘a step’. In everyday speech the ne has gone, and pas alone says ‘not’.',
  },
};

/** What the map shows by default: the village where a piece has come furthest. */
function furthest(piece: Piece): number | null {
  let best: number | null = null;
  let most = -1;
  world.value!.chronicles.forEach((_, v) => {
    const m = grammarAt(grammar.value!, v, step.value)[piece];
    if (!m) return;
    const far = m.stage * 100 + markHistory(m).length;
    if (far > most) [best, most] = [v, far];
  });
  return best;
}

export function GrammarPanel({ piece = 'the', place }: { piece?: Piece; place?: number }) {
  const g = grammar.value;
  const w = world.value!;
  if (!g) return <p>Still being worked out. It takes a moment.</p>;
  const { what, real } = PIECE[piece];
  const count = [0, 0, 0];
  w.chronicles.forEach((_, v) => {
    const m = grammarAt(g, v, step.value)[piece];
    if (m) count[m.stage]!++;
  });
  const home = place ?? furthest(piece);
  const m = home === null ? null : grammarAt(g, home, step.value)[piece];
  const has = count[0]! + count[1]! + count[2]!;
  return (
    <>
      <p>Words said often and without thinking wear down into grammar. Choose a piece of it to see where it has grown.</p>
      <div class="chips" role="group" aria-label="Piece of grammar">
        {PIECES.map((p) => (
          <button key={p} type="button" class="chip" aria-pressed={p === piece} onClick={() => replace({ kind: 'grammar', piece: p })}>
            {PIECE[p].name}
          </button>
        ))}
      </div>
      <p>{what}</p>
      <p>
        {has === 0
          ? `Nowhere yet by ${step.value * STEP_YEARS}. Let some years go by.`
          : `By ${step.value * STEP_YEARS} ${has} of ${w.chronicles.length} villages have it: ${[
              count[0] ? `${count[0]} beside the old word` : '',
              count[1] ? `${count[1]} as a word of its own` : '',
              count[2] ? `${count[2]} stuck to its neighbour, darkest on the map` : '',
            ]
              .filter(Boolean)
              .join(', ')}.`}
      </p>
      {home !== null && (
        <Section title={`In ${nameOf(home)}`}>
          {m ? <MarkStory m={m} home={home} /> : <p>It has no such thing.</p>}
          <p class="fine">Tap another village to see what it did.</p>
        </Section>
      )}
      <Section title="In our own world">
        <p>{real}</p>
      </Section>
      <button type="button" class="btn" onClick={() => open({ kind: 'tale', ...(home === null ? {} : { place: home }) })}>
        Hear it in a tale
      </button>
    </>
  );
}

function why(m: Mark, home: number): ComponentChildren {
  const at = m.place === home ? null : (
    <>
      {' '}
      in <LinkButton onClick={() => open({ kind: 'village', id: m.place })}>{nameOf(m.place, m.step)}</LinkButton>
    </>
  );
  const from =
    m.from === undefined ? null : (
      <LinkButton onClick={() => open({ kind: 'village', id: m.from! })}>{nameOf(m.from, m.step)}</LinkButton>
    );
  switch (m.why) {
    case 'began':
      return (
        <>
          The word for {glossOf(m.meant)} began to be used this way{at}
        </>
      );
    case 'copied':
      return m.prev ? (
        <>
          Caught on{at}, copied from {from}
        </>
      ) : (
        <>
          The idea came from {from}, but the word is their own, for {glossOf(m.meant)}
          {at}
        </>
      );
    case 'worn':
      return <>Worn down, now that nobody stresses it{at}</>;
    case 'law':
      return (
        <>
          <LinkButton onClick={() => open({ kind: 'wave', id: m.wave!.id })}>{m.wave!.law!.name}</LinkButton>
          {at}
        </>
      );
    case 'alone':
      return <>The old word was dropped, and this one does the work alone{at}</>;
    case 'stuck':
      return (
        <>
          It stuck to the {m.after ? 'end' : 'front'} of the word beside it{at}
        </>
      );
  }
}

const SHOWN = ['river', 'house', 'moon', 'wolf', 'night'].map(slotOf);
const VERBS = ['eat', 'see', 'go', 'die'].map(slotOf);

function MarkStory({ m, home }: { m: Mark; home: number }) {
  const w = world.value!;
  const now = speechAt(home)!;
  const first = firstOf(m);
  return (
    <>
      <p>
        <Spell word={m.word} both /> is {STAGE_NAME[m.stage]}. It was once {glossOf(first.meant)}, which is now{' '}
        <Spell word={now.forms[first.meant]!.word} />.
      </p>
      <ol class="trace">
        {markHistory(m).map((x, i) => (
          <li key={i}>
            <span class="year">{x.step * STEP_YEARS}</span>
            <span class="now">
              <Spell word={x.word} />
            </span>
            <Hear id={`mark${home}/${m.piece}/${i}`} lines={[{ words: [x.word], place: home }]} what={toRoman(x.word)} />
            <span class="why">{why(x, home)}</span>
          </li>
        ))}
      </ol>
      {m.stage === Stage.Ending && (
        <ul class="rows words">
          {(m.piece === 'will' ? VERBS : SHOWN).map((slot) => {
            const { word } = dress(w, grammar.value!, home, step.value, slot, [m.piece]);
            return (
              <li key={slot} class="with-hear">
                <button type="button" onClick={() => open({ kind: 'word', slot, place: home })}>
                  <span class="gloss-en">{glossOf(slot)}</span>
                  <span>
                    <Spell word={now.forms[slot]!.word} />, with it <Spell word={word} />
                  </span>
                </button>
                <Hear
                  id={`dressed${home}/${m.piece}/${slot}`}
                  lines={[now.forms[slot]!.word, word].map((x) => ({ words: [x], place: home }))}
                  what={`${toRoman(now.forms[slot]!.word)}, ${toRoman(word)}`}
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** The grammar a village has, in its own panel. */
export function VillageGrammar({ id }: { id: number }) {
  if (!grammar.value) return null;
  const marks = grammarAt(grammar.value, id, step.value);
  const has = PIECES.filter((p) => marks[p]);
  return (
    <Section title="Grammar">
      {has.length === 0 && <p>Every word here still means something by itself. No word has worn down into grammar yet.</p>}
      <ul class="rows">
        {has.map((p) => (
          <li key={p}>
            <button type="button" onClick={() => open({ kind: 'grammar', piece: p, place: id })}>
              <span class="gloss-en">{PIECE[p].name}</span>
              <span>
                <Spell word={marks[p]!.word} /> <small>once {glossOf(firstOf(marks[p]!).meant)}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
