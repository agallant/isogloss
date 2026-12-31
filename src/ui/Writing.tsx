import { STEP_YEARS } from '../core/history.ts';
import { SLOTS } from '../core/concepts.ts';
import { toRoman } from '../core/phon.ts';
import {
  SILENT,
  chosen,
  type Change,
  type Glyph,
  type Medium,
  type Page,
  type Script,
  type ScriptKind,
  type Spelling,
  glyphHistory,
  inscribe,
  letterName,
  oddSpellings,
  pageAt,
  pathOf,
  spell,
  transliterate,
} from '../core/writing.ts';
import type { Said } from '../core/phrases.ts';
import { segIpa } from '../core/phon.ts';
import { snapshotAt } from '../core/history.ts';
import { Hear, LinkButton, Section, Spell } from './Word.tsx';
import { literacy, nameOf, open, replace, speechAt, step, time, world, writingAt } from './store.ts';

const KIND: Record<ScriptKind, string> = {
  alphabet: 'an alphabet, with a letter for every sound',
  abjad: 'consonants only; readers fill in the vowels themselves',
  abugida: 'a sign for each consonant, with small marks beside or above it for the vowels',
};
const WAY = { right: 'left to right', left: 'right to left', down: 'in columns, top to bottom' };
const TOOL: Record<Medium, string> = {
  stone: 'cut in stone',
  wood: 'carved in wood',
  reed: 'written with a reed',
  brush: 'painted with a brush',
};
const DONE: Record<Change, string> = {
  drawn: 'First drawn',
  added: 'A stroke added',
  simpler: 'Simplified',
  dropped: 'A stroke dropped',
  turned: 'Turned on its side',
  mirrored: 'Flipped',
  slanted: 'Slanted',
  joined: 'Written without lifting the pen',
  squashed: 'Reshaped',
};

function Sign({ glyph, medium, size = 34 }: { glyph: Glyph; medium: Medium; size?: number }) {
  return (
    <svg class="sign" viewBox="-6 -6 112 112" width={size} height={size} aria-hidden="true">
      <path d={pathOf(glyph.strokes, medium)} />
    </svg>
  );
}

export function Inscribed(p: {
  script: Script;
  page: Page;
  spelling: Spelling;
  size?: number;
  /** What to read out in place of the usual reading. */
  label?: string;
}) {
  const { script, page, spelling, size = 24 } = p;
  const { paths, width, height } = inscribe(script, page, spelling.letters);
  const k = (script.direction === 'down' ? size * 0.85 : size) / 122;
  return (
    <svg
      class="sign"
      viewBox={`0 0 ${width} ${height}`}
      width={width * k}
      height={height * k}
      role="img"
      aria-label={p.label ?? `Written ${transliterate(script, spelling)}`}
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/** A line of writing as the village would put it, if it can write. */
export function WrittenLine({ place, said, at }: { place: number; said: Said[]; at: number }) {
  const page = literacy.value && pageAt(literacy.value, place, at);
  if (!page) return null;
  const script = literacy.value!.scripts[page.script]!;
  return (
    <div class={`inscription ${script.direction}`}>
      {said.map(({ slot, word }, i) => {
        // Words with grammar stuck to them have no spelling of long standing; they are written as heard.
        const spelling = slot === null ? { letters: spell(script, word), step: at, heard: word } : page.spelled[slot]!;
        return <Inscribed key={i} script={script} page={page} spelling={spelling} />;
      })}
    </div>
  );
}

export function WordWriting({ place, slot }: { place: number; slot: number }) {
  const page = writingAt(place);
  if (!page) return null;
  const script = literacy.value!.scripts[page.script]!;
  const s = page.spelled[slot]!;
  const now = snapshotAt(world.value!.chronicles[place]!, step.value)!.forms[slot]!.word;
  return (
    <div class="written">
      <Inscribed script={script} page={page} spelling={s} size={34} />
      <p>
        Written <b>{transliterate(script, s)}</b> since {s.step * STEP_YEARS}
        {s.heard.key !== now.key && (
          <>
            , when it was said <Spell word={s.heard} />. The spelling stayed; the sound moved on
          </>
        )}
        .
      </p>
    </div>
  );
}

export function VillageWriting({ id }: { id: number }) {
  const page = writingAt(id);
  if (!page) return null;
  const l = literacy.value!;
  const script = l.scripts[page.script]!;
  const scribes = l.scribes[id]!;
  const { forms } = speechAt(id)!;
  const odd = oddSpellings(script, page, forms).slice(0, 6);
  const since = scribes.pages[0]!.step * STEP_YEARS;
  const reform = scribes.reforms.filter((r) => r <= step.value).pop();
  return (
    <Section title="Writing">
      <p>
        {scribes.from < 0 ? (
          <>Someone here invented writing in {since}.</>
        ) : (
          <>
            People here learned to write in {since} from{' '}
            <LinkButton onClick={() => open({ kind: 'village', id: scribes.from })}>{nameOf(scribes.from)}</LinkButton>.
          </>
        )}{' '}
        {reform !== undefined && <>In {reform * STEP_YEARS} they reformed their spelling to match their speech. </>}
        It is {TOOL[page.medium]}, {WAY[script.direction]}.
      </p>
      {odd.length > 0 && (
        <>
          <p class="fine above">Spellings that speech has left behind:</p>
          <ul class="rows">
            {odd.map((slot) => (
              <li key={slot}>
                <button type="button" onClick={() => open({ kind: 'word', slot, place: id })}>
                  <span class="gloss-en">{SLOTS[slot]!.gloss}</span>
                  <span class="spelled">
                    <Inscribed script={script} page={page} spelling={page.spelled[slot]!} />
                    <span>
                      <b>{transliterate(script, page.spelled[slot]!)}</b>, said <Spell word={forms[slot]!.word} />
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" class="btn" onClick={() => open({ kind: 'writing', script: page.script, place: id })}>
        See their letters
      </button>
    </Section>
  );
}

export function WritingPanel(p: { script?: number; letter?: number; place?: number }) {
  const l = literacy.value;
  const w = world.value!;
  if (!l) return <p>Finding out who wrote what…</p>;
  const known = l.scripts.filter((s) => s.step <= step.value);
  if (known.length === 0) {
    const first = Math.min(...l.scripts.map((s) => s.step));
    return (
      <>
        <p>Nobody has thought of writing yet. The first letters are drawn in {first * STEP_YEARS}.</p>
        <button type="button" class="btn" onClick={() => (time.value = first)}>
          Go to {first * STEP_YEARS}
        </button>
      </>
    );
  }
  const asked = p.place === undefined ? null : pageAt(l, p.place, step.value);
  const { script, letter: at } = chosen(l, p, step.value);
  const writers = l.scribes.flatMap((_, v) => (pageAt(l, v, step.value)?.script === script.id ? [v] : []));
  const place = asked ? p.place! : (writers.includes(script.place) ? script.place : (writers[0] ?? script.place));
  const page = pageAt(l, place, step.value) ?? l.scribes[script.place]!.pages[0]!;
  const letter = script.letters[at]!;
  const line = glyphHistory(page.glyphs[at]!);
  const named = letterName(letter);
  const then = snapshotAt(w.chronicles[script.place]!, script.step)!;
  const pick = (more: { script?: number; letter?: number; place?: number }) =>
    replace({ kind: 'writing', script: script.id, letter: at, place: p.place, ...more });
  return (
    <>
      {known.length > 1 && (
        <div class="toggle" role="group" aria-label="Script">
          {known.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === script.id}
              onClick={() => pick({ script: s.id, letter: undefined, place: undefined })}
            >
              From {nameOf(s.place, s.step)}
            </button>
          ))}
        </div>
      )}
      {p.place !== undefined && !asked && <p class="fine">No one in {nameOf(p.place)} can write.</p>}
      <p>
        Invented in {nameOf(script.place, script.step)} in {script.step * STEP_YEARS}: {KIND[script.kind]}. Written{' '}
        {WAY[script.direction]}, and known in {writers.length} {writers.length === 1 ? 'village' : 'villages'}.
      </p>
      <Section title={`Letters as written in ${nameOf(place)}`}>
        <div class="letters">
          {script.letters.map((x, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === at}
              aria-label={x.sound !== SILENT ? `Letter for ${segIpa(x.sound)}` : 'Sign that carries a vowel'}
              onClick={() => pick({ letter: i })}
            >
              <Sign glyph={page.glyphs[i]!} medium={page.medium} />
              <span class="ipa">{x.sound !== SILENT ? segIpa(x.sound) : '–'}</span>
            </button>
          ))}
        </div>
        <p class="fine">The map shows how each village writes the chosen letter. Tap one to compare.</p>
      </Section>
      <Section title={letter.sound !== SILENT ? `The story of the letter for ${segIpa(letter.sound)}` : 'The story of the vowel sign'}>
        {named !== null ? (
          <p class="with-hear">
            <span>
              It began as a drawing of ‘{SLOTS[named]!.gloss}’, <Spell word={then.forms[named]!.word} both />.
            </span>
            <Hear
              id={`letter${script.id}/${at}`}
              lines={[{ words: [then.forms[named]!.word], place: script.place }]}
              what={toRoman(then.forms[named]!.word)}
            />
          </p>
        ) : letter.from !== undefined ? (
          <p>
            It was made from the letter for {segIpa(script.letters[letter.from]!.sound)}, a sound much like it, by adding a
            stroke.
          </p>
        ) : letter.mark ? (
          <p>A small mark, added to the consonant that comes before the vowel.</p>
        ) : (
          <p>It has no sound of its own. It holds the place of a consonant where a word has none.</p>
        )}
        <ol class="ages">
          {line.map((g, i) => (
            <li key={i}>
              <Sign glyph={g} medium={i === line.length - 1 ? page.medium : 'reed'} size={48} />
              <b>{g.step * STEP_YEARS}</b>
              <small>{DONE[g.change]}</small>
            </li>
          ))}
        </ol>
      </Section>
    </>
  );
}
