import type { ComponentChildren } from 'preact';
import { SLOTS } from '../core/concepts.ts';
import { type Form, How, STEP_YEARS, lineage } from '../core/history.ts';
import { toRoman } from '../core/phon.ts';
import { Hear, LinkButton, Spell } from './Word.tsx';
import { lineOf, talk } from './sound.ts';
import { nameOf, open } from './store.ts';

const gloss = (slot: number) => `‘${SLOTS[slot]!.gloss}’`;

function Place({ id, step }: { id: number; step: number }) {
  return <LinkButton onClick={() => open({ kind: 'village', id })}>{nameOf(id, step)}</LinkButton>;
}

/** What happened to turn the previous form into this one. */
function explain(f: Form, home: number): ComponentChildren {
  const where = f.place === home ? null : (
    <>
      {' '}
      in <Place id={f.place} step={f.step} />
    </>
  );
  switch (f.how) {
    case How.Root:
      return 'The oldest form anyone can trace.';
    case How.Law:
      return (
        <>
          <LinkButton onClick={() => open({ kind: 'wave', id: f.wave!.id })}>
            {f.wave!.law!.name}
          </LinkButton>
          {where}
        </>
      );
    case How.Spread:
      return (
        <>
          Caught on{where}, copied from <Place id={f.from!} step={f.step} />
        </>
      );
    case How.Loan:
      return f.from === undefined ? (
        <>Kept{where} from the old language, when the village took up another</>
      ) : (
        <>
          Borrowed{where} from the strangers of <Place id={f.from} step={f.step} />
        </>
      );
    case How.Shift:
      return (
        <>
          The word for {gloss(f.meant!)} took on this meaning{where}
        </>
      );
    case How.Level:
      return <>An irregular form was made regular again{where}</>;
    case How.Inflect:
      return <>The new word got the regular ending{where}</>;
    case How.Compound: {
      const [a, b] = f.parts!;
      return (
        <>
          Made by joining <Spell word={a.word} /> and <Spell word={b.word} />
          {where}
        </>
      );
    }
  }
}

/** The steps worth showing in a word's history, oldest first. */
function stages(form: Form): Form[] {
  const whole = lineage(form);
  // A word handed on unchanged needs only the last hand-over; one adapted on the way is kept.
  return whole.filter((f, i) => {
    const next = whole[i + 1];
    return !(
      f.how === How.Spread &&
      next?.how === How.Spread &&
      next.word.key === f.word.key &&
      f.prev?.word.key === f.word.key
    );
  });
}

/** Every step from a word's first form to the one in use, oldest first. */
export function Trace({ form, home, depth = 0 }: { form: Form; home: number; depth?: number }) {
  const line = stages(form);
  const id = `trace${depth}/${home}/${form.word.key}/${form.ety}`;
  const said = lineOf(id);
  const { parts } = line[0]!;
  return (
    <>
      {parts && depth < 2 && (
        <div class="parts">
          {parts.map((p, i) => (
            <details key={i}>
              <summary>
                <Spell word={p.word} /> and where it came from
              </summary>
              <Trace form={p} home={home} depth={depth + 1} />
            </details>
          ))}
        </div>
      )}
      {line.length > 1 && (
        <button
          type="button"
          class="btn hear-all"
          onClick={() => void talk(id, line.map((f) => ({ words: [f.word], place: home })), 320)}
        >
          {said >= 0 ? 'Stop' : 'Hear it change'}
        </button>
      )}
      <ol class="trace">
        {line.map((f, i) => (
          <li key={i} class={said === i ? 'said' : ''}>
            <span class="year">{f.step * STEP_YEARS}</span>
            <span class="now">
              <Spell
                word={f.word}
                both={
                  i === line.length - 1 || (i > 0 && toRoman(line[i - 1]!.word) === toRoman(f.word))
                }
              />
            </span>
            <Hear
              id={`${id}/${i}`}
              lines={[{ words: [f.word], place: home }]}
              what={toRoman(f.word)}
            />
            <span class="why">{explain(f, home)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
