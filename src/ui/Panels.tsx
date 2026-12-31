import { useSignal } from '@preact/signals';
import { type TreeNode, isJoin } from '../core/analysis.ts';
import { CONCEPTS, NAME_SLOT, SLOTS, slotOf } from '../core/concepts.ts';
import {
  How,
  STEP_YEARS,
  type Wave,
  consonantsAndVowels,
  contactsAt,
  formAt,
  irregulars,
  snapshotAt,
  stockAt,
} from '../core/history.ts';
import { segIpa, toRoman } from '../core/phon.ts';
import { makePhrase, say } from '../core/phrases.ts';
import type { Setting } from '../core/places.ts';
import { hash } from '../core/rng.ts';
import { Trace } from './Trace.tsx';
import { GrammarPanel, VillageGrammar } from './Grammar.tsx';
import { ComparePanel, MissingPanel, firstPair, partnerOf } from './Workbench.tsx';
import { StoryPanel, WelcomePanel } from './Story.tsx';
import { Sentence, TalePanel, taleTitle } from './Tale.tsx';
import { VillageWriting, WordWriting, WritingPanel } from './Writing.tsx';
import { PUZZLE_NAME, PuzzlePanel, PuzzlesPanel, puzzleKey } from './Puzzles.tsx';
import { LawsPanel } from './Laws.tsx';
import { WorldPanel } from './World.tsx';
import { WhatIfPanel } from './WhatIf.tsx';
import { WalkPanel, startWalk } from './Walk.tsx';
import { Hear, LinkButton, Section, Spell, isBorrowed } from './Word.tsx';
import { rankKinds } from './atlas.ts';
import { kindColour, speechColour } from './colour.ts';
import {
  type Panel,
  grammar,
  languageOf,
  languagesNow,
  likenessNow,
  nameOf,
  open,
  palette,
  reachOf,
  replace,
  seed,
  speechAt,
  step,
  threshold,
  treeNow,
  world,
} from './store.ts';
import { isDark } from './theme.ts';

export function Swatch({ colour }: { colour: string }) {
  return <span class="swatch" style={{ background: colour }} aria-hidden="true" />;
}

const speechSwatch = (village: number) =>
  speechColour(palette.value!.at(village, step.value), isDark.value);

export const percent = (x: number) => `${Math.round(x * 100)}%`;

/** While time runs, the figures can lag a moment behind the founding of a village. */
const Alike = ({ likeness }: { likeness: number }) =>
  Number.isNaN(likeness) ? null : <span class="num">{percent(likeness)} alike</span>;
const villagesText = (n: number) => `${n} ${n === 1 ? 'village' : 'villages'}`;

const SETTING: Record<Setting, string> = {
  coast: 'on the coast',
  river: 'by a river',
  mountain: 'in the hills',
  forest: 'in the forest',
  plain: 'on open land',
};

const COMMON = 'water fire stone mother eye hand sun night dog house bread wine'.split(' ');

// ── A village ────────────────────────────────────────────────────────────────────────────────

export function VillagePanel({ id }: { id: number }) {
  const w = world.value!;
  const all = useSignal(false);
  const talkCount = useSignal(0);
  const now = speechAt(id);
  const c = w.chronicles[id]!;
  if (!now) {
    return <p>No one lives here yet. The village is founded in {c.founded * STEP_YEARS}.</p>;
  }
  const lang = languagesNow.value[languageOf.value[id]!];
  const founders = c.parent >= 0 ? nameOf(c.parent, c.founded) : null;
  const like = likenessNow.value!;
  const neighbours = contactsAt(w, step.value)[id]!.filter((n) => w.chronicles[n.to]!.founded <= step.value).sort(
    (a, b) => (like.at[id * like.n + b.to]! || 0) - (like.at[id * like.n + a.to]! || 0),
  );
  const slots = all.value ? CONCEPTS.map((_, i) => i) : COMMON.map(slotOf);
  const odd = irregulars(now.forms);
  const sounds = consonantsAndVowels(now.forms);
  const heard = c.waves
    .filter((x) => x.wave.law && x.step <= step.value && (x.until ?? Infinity) > step.value)
    .reverse()
    .sort((a, b) => b.step - a.step);
  const takeover = w.takeovers.filter((t) => t.place === id && t.step <= step.value).pop();

  return (
    <>
      <p class="lead with-hear">
        <Spell word={now.forms[NAME_SLOT]!.word} both />
        <Hear
          id={`name${id}`}
          lines={[{ words: [now.forms[NAME_SLOT]!.word], place: id }]}
          what={nameOf(id)}
        />
      </p>
      <p>
        {lang && lang.villages.length > 1 ? (
          <>
            People here speak <b>{lang.name}</b>, like {villagesText(lang.villages.length - 1)} more.
          </>
        ) : (
          'No other village speaks quite like this one.'
        )}{' '}
        {founders ? (
          <>
            It was founded {SETTING[w.places.villages[id]!.setting]} in {c.founded * STEP_YEARS} by people
            from{' '}
            <LinkButton onClick={() => open({ kind: 'village', id: c.parent })}>{founders}</LinkButton>.
          </>
        ) : (
          'This is one of the first villages, where a whole family of languages began.'
        )}
        {takeover && (
          <>
            {' '}
            In {takeover.step * STEP_YEARS} it gave up its old language for that of{' '}
            <LinkButton onClick={() => open({ kind: 'village', id: takeover.from })}>
              {nameOf(takeover.from)}
            </LinkButton>
            .
          </>
        )}
      </p>

      <Section title="Overheard">
        {[0, 1].map((k) => {
          const p = makePhrase(hash(seed.value, id, talkCount.value, k));
          return (
            <Sentence
              key={k}
              said={say(w, grammar.value, id, step.value, p)}
              place={id}
              id={`phrase${id}/${talkCount.value}/${k}`}
              english={p.english}
            />
          );
        })}
        <div class="chips">
          <button type="button" class="btn" onClick={() => talkCount.value++}>
            Listen in again
          </button>
          <button type="button" class="btn" onClick={() => open({ kind: 'tale', place: id })}>
            Hear them tell a tale
          </button>
        </div>
      </Section>

      <Section title="Words">
        <WordRows place={id} slots={slots} />
        <button type="button" class="btn" onClick={() => (all.value = !all.value)}>
          {all.value ? 'Show fewer words' : `Show all ${CONCEPTS.length} words`}
        </button>
      </Section>

      <VillageGrammar id={id} />
      <VillageWriting id={id} />

      {odd.length > 0 && (
        <Section title="Irregular words">
          <p class="fine">Nobody planned these. Tap one to see which sound changes did it.</p>
          <ul class="rows">
            {odd.slice(0, 8).map(({ base, slot }) => (
              <li key={slot}>
                <button type="button" onClick={() => open({ kind: 'word', slot, place: id })}>
                  <span class="gloss-en">
                    {SLOTS[base]!.gloss}, {SLOTS[slot]!.gloss}
                  </span>
                  <span>
                    <Spell word={now.forms[base]!.word} />, <Spell word={now.forms[slot]!.word} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="The neighbours">
        <ul class="rows">
          {neighbours.map((n) => (
            <li key={n.to}>
              <button type="button" onClick={() => open({ kind: 'village', id: n.to })}>
                <span>
                  <Swatch colour={speechSwatch(n.to)} /> {nameOf(n.to)}
                </span>
                <Alike likeness={like.at[id * like.n + n.to]!} />
              </button>
            </li>
          ))}
        </ul>
        <button type="button" class="btn" onClick={() => open({ kind: 'compare', a: id, b: partnerOf(id) })}>
          Compare it with another language
        </button>
      </Section>

      <Section title="Sounds">
        <p class="sounds ipa">{sounds.consonants.sort((a, b) => a - b).map(segIpa).join('  ')}</p>
        <p class="sounds ipa">{sounds.vowels.sort((a, b) => a - b).map(segIpa).join('  ')}</p>
      </Section>

      <Section title="How speech changed here">
        {heard.length === 0 && <p>Nothing has changed yet.</p>}
        <ul class="rows">
          {heard.map(({ wave, step: s }) => (
            <li key={wave.id}>
              <button type="button" onClick={() => open({ kind: 'wave', id: wave.id })}>
                <span>{wave.law!.name}</span>
                <span class="num">{s === c.founded && wave.origin !== id ? 'from the founders' : s * STEP_YEARS}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

function WordRows({ place, slots }: { place: number; slots: number[] }) {
  const now = speechAt(place)!;
  return (
    <ul class="rows words">
      {slots.map((slot) => {
        const form = now.forms[slot]!;
        return (
          <li key={slot} class="with-hear">
            <button type="button" onClick={() => open({ kind: 'word', slot, place })}>
              <span class="gloss-en">{SLOTS[slot]!.gloss}</span>
              <span>
                <Spell word={form.word} both />
                {isBorrowed(form, How.Loan) && <em class="tag">borrowed</em>}
              </span>
            </button>
            <Hear
              id={`word${place}/${slot}`}
              lines={[{ words: [form.word], place }]}
              what={toRoman(form.word)}
            />
          </li>
        );
      })}
    </ul>
  );
}

// ── A word ───────────────────────────────────────────────────────────────────────────────────

export function WordPanel({ slot, place }: { slot: number; place?: number }) {
  const w = world.value!;
  const forms = w.chronicles.map((_, i) => formAt(w, i, slot, step.value));
  const { order, common } = rankKinds(forms);
  const home = place ?? languagesNow.value[0]?.centre ?? w.origins[0]!;
  const here = forms[home];
  const distinct = new Set(forms.filter(Boolean).map((f) => f!.word.key)).size;
  const move = (d: number) => {
    const n = SLOTS.length - 1;
    replace({ kind: 'word', slot: (slot + d + n) % n, place });
  };
  return (
    <>
      <p>
        {distinct === 1
          ? 'Everyone still says it the same way.'
          : `Said ${distinct} ways, from ${order.length} ${order.length === 1 ? 'origin' : 'different origins'}. A solid line parts words of different origin; a dashed line parts pronunciations.`}
      </p>
      <Section title={`In ${nameOf(home)}`}>
        {here ? (
          <Trace form={here} home={home} />
        ) : (
          <p>No one lives there yet.</p>
        )}
        {here && <WordWriting place={home} slot={slot} />}
        <p class="fine">Tap another village to see its word instead.</p>
        <button type="button" class="btn" onClick={() => startWalk(slot)}>
          Walk across the island with it
        </button>
      </Section>
      <Section title="Origins">
        <ul class="rows">
          {order.map(([ety, count], k) => (
            <li key={ety}>
              <button
                type="button"
                onClick={() =>
                  replace({ kind: 'word', slot, place: forms.findIndex((f) => f?.ety === ety) })
                }
              >
                <span>
                  <Swatch colour={kindColour(k, isDark.value)} /> <Spell word={common.get(ety)!} both />
                </span>
                <span class="num">{villagesText(count)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <div class="pair">
        <button type="button" class="btn" onClick={() => move(-1)}>
          Previous word
        </button>
        <button type="button" class="btn" onClick={() => move(1)}>
          Next word
        </button>
      </div>
    </>
  );
}

export function WordsPanel() {
  const query = useSignal('');
  const q = query.value.trim().toLowerCase();
  const groups: [string, (i: number) => boolean][] = [
    ['Things and people', (i) => SLOTS[i]!.form === 'base' && CONCEPTS[i]!.pos === 'noun'],
    ['Doing', (i) => SLOTS[i]!.form === 'base' && CONCEPTS[i]!.pos === 'verb'],
    ['Describing', (i) => SLOTS[i]!.form === 'base' && CONCEPTS[i]!.pos === 'adj'],
    [
      'Counting and pointing',
      (i) => SLOTS[i]!.form === 'base' && ['number', 'other'].includes(CONCEPTS[i]!.pos),
    ],
    ['Plurals', (i) => SLOTS[i]!.form === 'plural'],
    ['Past tenses', (i) => SLOTS[i]!.form === 'past'],
  ];
  return (
    <>
      <p>Choose a word to see it on the map, wherever people say it differently.</p>
      <button type="button" class="btn" onClick={() => open({ kind: 'tale' })}>
        Hear a whole tale instead
      </button>
      <label class="field">
        <span>Find a word</span>
        <input
          type="search"
          value={query.value}
          onInput={(e) => (query.value = e.currentTarget.value)}
          autocomplete="off"
          autocapitalize="off"
        />
      </label>
      {groups.map(([title, fits]) => {
        const slots = SLOTS.flatMap((s, i) =>
          i !== NAME_SLOT && fits(i) && s.gloss.toLowerCase().includes(q) ? [i] : [],
        );
        if (slots.length === 0) return null;
        return (
          <Section key={title} title={title}>
            <div class="chips">
              {slots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  class="chip"
                  onClick={() => open({ kind: 'word', slot })}
                >
                  {SLOTS[slot]!.gloss}
                </button>
              ))}
            </div>
          </Section>
        );
      })}
    </>
  );
}

// ── Changes ──────────────────────────────────────────────────────────────────────────────────

export function WavePanel({ id }: { id: number }) {
  const w = world.value!;
  const wave = w.waves.find((x) => x.id === id);
  if (!wave?.law) return <p>That change isn’t part of this world.</p>;
  const { law } = wave;
  const reach = reachOf(wave, step.value).length;
  const before = snapshotAt(w.chronicles[wave.origin]!, wave.step - 1);
  const samples: number[] = [];
  if (before) {
    for (let i = 0; i < CONCEPTS.length && samples.length < 5; i++) {
      if (law.run(before.forms[i]!.word).key !== before.forms[i]!.word.key) samples.push(i);
    }
  }
  return (
    <>
      <p>{law.what}</p>
      <p class="rule ipa">{law.rule}</p>
      <p>
        {step.value < wave.step ? (
          <>It hasn’t begun yet: it starts in {wave.step * STEP_YEARS}. </>
        ) : (
          <>
            It began in{' '}
            <LinkButton onClick={() => open({ kind: 'village', id: wave.origin })}>
              {nameOf(wave.origin)}
            </LinkButton>{' '}
            in {wave.step * STEP_YEARS}, and by {step.value * STEP_YEARS} it is heard in{' '}
            {villagesText(reach)}.{' '}
          </>
        )}
        The line on the map is its isogloss. Drag the years to watch it travel.
      </p>
      {samples.length > 0 && (
        <Section title="Words it changed at the start">
          <ul class="rows">
            {samples.map((slot) => (
              <li key={slot} class="with-hear">
                <button type="button" onClick={() => open({ kind: 'word', slot, place: wave.origin })}>
                  <span class="gloss-en">{SLOTS[slot]!.gloss}</span>
                  <span>
                    <Spell word={before!.forms[slot]!.word} /> became{' '}
                    <Spell word={law.run(before!.forms[slot]!.word)} />
                  </span>
                </button>
                <Hear
                  id={`wave${id}/${slot}`}
                  lines={[before!.forms[slot]!.word, law.run(before!.forms[slot]!.word)].map((x) => ({
                    words: [x],
                    place: wave.origin,
                  }))}
                  what={`${SLOTS[slot]!.gloss} before and after`}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="In our own world">
        <p>{law.real}</p>
      </Section>
    </>
  );
}

export function WavesPanel() {
  const w = world.value!;
  const byReach = useSignal(false);
  const total = w.chronicles.length;
  const list: { wave: Wave; reach: number }[] = w.waves
    .filter((x) => x.kind === 'sound' && x.step <= step.value)
    .map((wave) => ({ wave, reach: reachOf(wave, step.value).length }))
    .filter((x) => x.reach > 0);
  list.sort((a, b) => (byReach.value ? b.reach - a.reach : b.wave.step - a.wave.step));
  return (
    <>
      <p>
        Every change of pronunciation starts in one village and spreads as neighbours copy it. Choose
        one to see how far it got by {step.value * STEP_YEARS}.
      </p>
      <div class="toggle" role="group" aria-label="Order">
        <button type="button" aria-pressed={!byReach.value} onClick={() => (byReach.value = false)}>
          Newest first
        </button>
        <button type="button" aria-pressed={byReach.value} onClick={() => (byReach.value = true)}>
          Widest first
        </button>
      </div>
      <div class="chips">
        <button type="button" class="btn" onClick={() => open({ kind: 'grammar' })}>
          How grammar grows
        </button>
        <button type="button" class="btn" onClick={() => open({ kind: 'laws' })}>
          Every kind of sound change
        </button>
      </div>
      {list.length === 0 && <p>Nothing has changed yet. Let some years go by.</p>}
      <ul class="rows">
        {list.map(({ wave, reach }) => (
          <li key={wave.id}>
            <button type="button" onClick={() => open({ kind: 'wave', id: wave.id })}>
              <span>
                {wave.law!.name}
                <small>
                  {nameOf(wave.origin, wave.step)}, {wave.step * STEP_YEARS}
                </small>
              </span>
              <span class="num">
                {reach} of {total}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// ── Languages ────────────────────────────────────────────────────────────────────────────────

export function LanguagesPanel() {
  const w = world.value!;
  const langs = languagesNow.value;
  return (
    <>
      <p>
        Where does one language end and the next begin? That’s a choice. Move the slider and watch the
        borders redraw.
      </p>
      <label class="field">
        <span>Villages share a language if they are at least {percent(threshold.value)} alike</span>
        <input
          type="range"
          min="0.3"
          max="0.95"
          step="0.05"
          value={threshold.value}
          onInput={(e) => (threshold.value = Number(e.currentTarget.value))}
        />
      </label>
      <Section title={`${langs.length} ${langs.length === 1 ? 'language' : 'languages'}`}>
        <ul class="rows">
          {langs.map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => open({ kind: 'village', id: l.centre })}>
                <span>
                  <Swatch colour={speechSwatch(l.centre)} /> {l.name}
                </span>
                <span class="num">{villagesText(l.villages.length)}</span>
              </button>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="How do we know they are related?">
        <p>Put two villages side by side, and see which sounds answer each other.</p>
        <button
          type="button"
          class="btn"
          onClick={() => {
            const [a, b] = firstPair();
            open({ kind: 'compare', a, b });
          }}
        >
          Compare two villages
        </button>
      </Section>
      <Section title="Family tree">
        <p class="fine">
          Branches join further left the less alike they are. Trees that never join come from peoples
          who arrived separately.
        </p>
        {treeNow.value.map((t, i) => (
          <Tree key={i} root={t} protoName={nameOf(w.origins[stockAt(w.chronicles[t.villages[0]!]!, step.value)]!, 0)} />
        ))}
      </Section>
    </>
  );
}

/** A dendrogram of languages; the horizontal axis is likeness. */
function Tree({ root, protoName }: { root: TreeNode; protoName: string }) {
  const langs = languagesNow.value;
  const of = languageOf.value;
  const cut = threshold.value;
  const row = 26;
  const width = 340;
  const plot = 200;
  const xAt = (likeness: number) => 6 + (plot - 6) * Math.max(0, Math.min(1, likeness / cut));
  let rows = 0;
  const lines: { d: string }[] = [];
  const leaves: { y: number; id: number }[] = [];
  const place = (t: TreeNode): { x: number; y: number } => {
    if (!isJoin(t) || t.likeness >= cut) {
      const y = row * rows++ + row / 2;
      leaves.push({ y, id: of[t.villages[0]!]! });
      return { x: plot, y };
    }
    const a = place(t.left);
    const b = place(t.right);
    const x = xAt(t.likeness);
    lines.push({ d: `M${a.x} ${a.y}H${x}V${b.y}H${b.x}` });
    return { x, y: (a.y + b.y) / 2 };
  };
  const top = place(root);
  lines.push({ d: `M${top.x} ${top.y}H0` });
  return (
    <svg
      class="tree"
      viewBox={`0 0 ${width} ${rows * row}`}
      role="img"
      aria-label={`Family tree of ${leaves.length} languages descended from the speech of ${protoName}`}
    >
      {lines.map((l, i) => (
        <path key={i} d={l.d} />
      ))}
      {leaves.map(({ y, id }) => {
        const l = langs[id];
        if (!l) return null;
        return (
          <g key={id}>
            <circle cx={plot} cy={y} r="6" style={{ fill: speechSwatch(l.centre) }} />
            <text x={plot + 13} y={y + 5}>
              {l.name}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// ── Which panel ─────────────────────────────────────────────────────────────────────────────

export function panelTitle(p: Panel): string {
  switch (p.kind) {
    case 'village':
      return nameOf(p.id);
    case 'word':
      return `‘${SLOTS[p.slot]!.gloss}’`;
    case 'wave':
      return world.value?.waves.find((x) => x.id === p.id)?.law?.name ?? 'Change';
    case 'walk':
      return `Walking with ‘${SLOTS[p.slot]!.gloss}’`;
    case 'words':
      return 'Words';
    case 'waves':
      return 'Changes';
    case 'languages':
      return 'Languages';
    case 'writing':
      return 'Writing';
    case 'tale':
      return taleTitle(p.line);
    case 'grammar':
      return 'How grammar grows';
    case 'story':
      return 'The story so far';
    case 'welcome':
      return 'An island of languages';
    case 'compare':
      return 'Side by side';
    case 'missing':
      return 'The missing years';
    case 'puzzles':
      return 'Puzzles';
    case 'puzzle':
      return PUZZLE_NAME[p.type];
    case 'whatif':
      return 'What if?';
    case 'laws':
      return 'Every kind of change';
    case 'world':
      return 'World';
  }
}

export function PanelBody({ panel: p }: { panel: Panel }) {
  switch (p.kind) {
    case 'village':
      return <VillagePanel key={p.id} id={p.id} />;
    case 'word':
      return <WordPanel slot={p.slot} place={p.place} />;
    case 'wave':
      return <WavePanel id={p.id} />;
    case 'walk':
      return <WalkPanel slot={p.slot} way={p.way} />;
    case 'words':
      return <WordsPanel />;
    case 'waves':
      return <WavesPanel />;
    case 'languages':
      return <LanguagesPanel />;
    case 'writing':
      return <WritingPanel script={p.script} letter={p.letter} place={p.place} />;
    case 'tale':
      return <TalePanel place={p.place} line={p.line} />;
    case 'grammar':
      return <GrammarPanel piece={p.piece} place={p.place} />;
    case 'story':
      return <StoryPanel at={p.at} />;
    case 'welcome':
      return <WelcomePanel />;
    case 'compare':
      return <ComparePanel a={p.a} b={p.b} />;
    case 'missing':
      return <MissingPanel n={p.n} />;
    case 'puzzles':
      return <PuzzlesPanel />;
    case 'puzzle':
      return <PuzzlePanel key={puzzleKey(p)} at={p} />;
    case 'whatif':
      return <WhatIfPanel />;
    case 'laws':
      return <LawsPanel />;
    case 'world':
      return <WorldPanel />;
  }
}
