import { signal } from '@preact/signals';
import { useMemo } from 'preact/hooks';
import { SLOTS } from '../core/concepts.ts';
import { STEPS, STEP_YEARS, formAt, stockAt } from '../core/history.ts';
import { LAW } from '../core/laws.ts';
import { type Seg, segIpa, toRoman } from '../core/phon.ts';
import { type Answer, compareSpeech, explains, firstWrong, makeMissing, runLaws } from '../core/workbench.ts';
import { Hear, LinkButton, Section, Spell } from './Word.tsx';
import { type Panel, languageOf, languagesNow, nameOf, open, replace, step, world, worldLink } from './store.ts';

// ── Two villages side by side ────────────────────────────────────────────────────────────────

/** A village worth comparing with: the heart of the biggest language related to this one. */
export function partnerOf(a: number): number {
  const w = world.value!;
  const own = languageOf.value[a];
  const stock = stockAt(w.chronicles[a]!, step.value);
  const other =
    languagesNow.value.find((l) => l.id !== own && stockAt(w.chronicles[l.centre]!, step.value) === stock) ??
    languagesNow.value.find((l) => l.id !== own);
  return other?.centre ?? w.contacts[a]![0]?.to ?? w.origins.find((o) => o !== a)!;
}

/** Two villages to begin with: the heart of the biggest language that has a relative, and that relative. */
export function firstPair(): [number, number] {
  const w = world.value!;
  const stock = (v: number) => stockAt(w.chronicles[v]!, step.value);
  for (const { centre } of languagesNow.value) {
    const b = partnerOf(centre);
    if (stock(b) === stock(centre)) return [centre, b];
  }
  const a = languagesNow.value[0]!.centre;
  return [a, partnerOf(a)];
}

const sound = (x: Seg | null) => (x === null ? <span>nothing</span> : <span class="ipa">{segIpa(x)}</span>);
const WHERE = { start: ', always at the start', end: ', always at the end' };

export function ComparePanel({ a, b }: { a: number; b: number }) {
  const w = world.value!;
  const now = step.value;
  const c = useMemo(() => compareSpeech(w, a, b, now), [w, a, b, now]);
  const [x, y] = [a, b].map((v) => (
    <LinkButton onClick={() => open({ kind: 'village', id: v })}>{nameOf(v, w.chronicles[v]!.founded > now ? STEPS : now)}</LinkButton>
  ));
  if (!c) return <p>In {now * STEP_YEARS} there weren’t people yet in both {x} and {y}. Let some years go by.</p>;
  return (
    <>
      <p>
        {x} beside {y}, in {now * STEP_YEARS}. Tap the map to put another village in the place of {nameOf(b)}.
      </p>
      <button type="button" class="btn" onClick={() => replace({ kind: 'compare', a: b, b: a })}>
        Swap them
      </button>
      {c.shared.length === 0 ? (
        <p class="above">
          Not one of {c.of} words was handed down in both. {c.borrowed.length > 0 && `${c.borrowed.length} are alike only because someone borrowed them. `}
          Whatever else sounds alike is chance: these languages have nothing to do with each other.
        </p>
      ) : (
        <>
          <p class="above">
            {c.shared.length} of {c.of} words were handed down in both from the same beginning
            {c.borrowed.length > 0 && `, and ${c.borrowed.length} more are shared because someone borrowed them`}.
          </p>
          <Section title="Sounds that answer each other">
            {c.regular.length === 0 ? (
              <p>No difference turns up often enough to be a rule. They speak very much alike.</p>
            ) : (
              <p>
                Where one village has the first sound, the other has the second, in word after word. That can’t be
                chance: once they spoke alike, and each side changed by rule. This is how people found out that
                English and Hindi are cousins.
              </p>
            )}
            <ul class="rows answers">
              {c.regular.slice(0, 14).map((r) => (
                <li key={`${r.a}/${r.b}`}>
                  <details>
                    <summary>
                      {sound(r.a)} <span aria-label="answers">~</span> {sound(r.b)}{' '}
                      <small>
                        {r.slots.length} words{r.where ? WHERE[r.where] : ''}
                      </small>
                    </summary>
                    <Examples r={r} a={a} b={b} />
                  </details>
                </li>
              ))}
            </ul>
            {c.stray > 0 && (
              <p class="fine above">
                {c.stray} other {c.stray === 1 ? 'pair turns' : 'pairs turn'} up only once or twice, too seldom to prove anything.
              </p>
            )}
          </Section>
        </>
      )}
    </>
  );
}

function Examples({ r, a, b }: { r: Answer; a: number; b: number }) {
  const w = world.value!;
  return (
    <ul class="rows words">
      {r.slots.slice(0, 6).map((slot) => {
        const [p, q] = [a, b].map((v) => formAt(w, v, slot, step.value)!.word);
        return (
          <li key={slot} class="with-hear">
            <button type="button" onClick={() => open({ kind: 'word', slot, place: a })}>
              <span class="gloss-en">{SLOTS[slot]!.gloss}</span>
              <span>
                <Spell word={p!} />, <Spell word={q!} />
              </span>
            </button>
            <Hear
              id={`compare${a}/${b}/${slot}`}
              lines={[
                { words: [p!], place: a },
                { words: [q!], place: b },
              ]}
              what={`${toRoman(p!)}, ${toRoman(q!)}`}
            />
          </li>
        );
      })}
    </ul>
  );
}

// ── The missing years ────────────────────────────────────────────────────────────────────────

interface Work {
  /** Changes laid down so far, oldest first. */
  laws: string[];
  hints: number;
  /** What the last hint said. */
  hint: string;
}
const work = signal<Record<string, Work>>({});
const FRESH: Work = { laws: [], hints: 0, hint: '' };

export const missingAt = (p: Panel | null): number | null => {
  if (p?.kind !== 'missing' || !world.value) return null;
  return puzzleOf(p.n)?.place ?? null;
};
let made: { key: string; puzzle: ReturnType<typeof makeMissing> } | null = null;
function puzzleOf(n: number) {
  const key = `${worldLink()}/${n}`;
  if (made?.key !== key) made = { key, puzzle: makeMissing(world.value!, n) };
  return made.puzzle;
}

export function MissingPanel({ n }: { n: number }) {
  const m = puzzleOf(n);
  if (!m) return <p>Not enough changed on this island to make a puzzle of.</p>;
  const key = `${worldLink()}/${n}`;
  const mine = work.value[key] ?? FRESH;
  const set = (change: Partial<Work>) => (work.value = { ...work.value, [key]: { ...mine, hint: '', ...change } });
  const laws = mine.laws.map((id) => LAW.get(id)!);
  const solved = explains(m, laws);
  const right = m.words.filter((x) => runLaws(laws, x.old).key === x.now.key).length;
  const name = nameOf(m.place, STEPS);
  const old = m.step * STEP_YEARS;
  const asItWas = laws.length === m.laws.length && laws.every((l, i) => l === m.laws[i]);
  const swap = (i: number) => {
    const next = [...mine.laws];
    [next[i - 1], next[i]] = [next[i]!, next[i - 1]!];
    set({ laws: next });
  };
  const ask = () => {
    const wrong = firstWrong(m, laws)!;
    set({
      hints: mine.hints + 1,
      hint: wrong.law ? `Change number ${wrong.at + 1} was “${wrong.law.name}”.` : 'There are more changes here than there really were.',
    });
  };
  return (
    <>
      {solved ? (
        <div class="finished" role="status">
          <p>
            <b>That explains every word.</b>{' '}
            {asItWas
              ? `And it’s what really happened in ${name}.`
              : `What really happened in ${name} was: ${m.laws.map((l) => l.name).join(', then ')}. From these words alone nobody could tell the difference.`}{' '}
            {mine.hints === 0 ? 'You did it without a hint.' : `You had ${mine.hints} ${mine.hints === 1 ? 'hint' : 'hints'}.`}
          </p>
          <button type="button" class="btn primary" onClick={() => replace({ kind: 'missing', n: n + 1 })}>
            Another one
          </button>
        </div>
      ) : (
        <p>
          These words were noted down in {name} in {old}, and again in {STEPS * STEP_YEARS}. Nobody wrote anything
          in between. {m.laws.length} changes of pronunciation left their mark on them. Which, and in what order?
        </p>
      )}
      <div class="table-box">
        <table class="years">
          <thead>
            <tr>
              <th scope="col">Word</th>
              <th scope="col">{old}</th>
              <th scope="col">Yours</th>
              <th scope="col">{STEPS * STEP_YEARS}</th>
            </tr>
          </thead>
          <tbody>
            {m.words.map((x) => {
              const got = runLaws(laws, x.old);
              const ok = got.key === x.now.key;
              return (
                <tr key={x.slot} class={ok ? 'ok' : ''}>
                  <th scope="row">{SLOTS[x.slot]!.gloss}</th>
                  <td>
                    <Spell word={x.old} />
                  </td>
                  <td>
                    <Spell word={got} />
                  </td>
                  <td>
                    <Spell word={x.now} /> <span role="img" aria-label={ok ? 'matches' : 'does not match'}>{ok ? '✓' : '·'}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p role="status" class="score">
        {right} of {m.words.length} words come out right.
      </p>
      <Section title="Your changes, oldest first">
        {laws.length === 0 && <p>None yet. Choose one below and see what it does to the words.</p>}
        <ol class="mine">
          {laws.map((l, i) => (
            <li key={l.id}>
              <span>{l.name}</span>
              {i > 0 && (
                <button type="button" class="btn" aria-label={`Move “${l.name}” earlier`} onClick={() => swap(i)}>
                  Earlier
                </button>
              )}
              <button
                type="button"
                class="btn"
                aria-label={`Remove “${l.name}”`}
                onClick={() => set({ laws: mine.laws.filter((id) => id !== l.id) })}
              >
                Remove
              </button>
            </li>
          ))}
        </ol>
      </Section>
      {!solved && (
        <>
          <Section title="Changes that may have happened">
            <ul class="rows">
              {m.offered
                .filter((l) => !mine.laws.includes(l.id))
                .map((l) => (
                  <li key={l.id}>
                    <button type="button" onClick={() => set({ laws: [...mine.laws, l.id] })}>
                      <span>
                        {l.name}
                        <small>{l.what}</small>
                      </span>
                    </button>
                  </li>
                ))}
            </ul>
          </Section>
          <Section title="Stuck?">
            <button type="button" class="btn" onClick={ask}>
              Give me a hint
            </button>
            <p role="status">{mine.hint}</p>
          </Section>
        </>
      )}
    </>
  );
}
