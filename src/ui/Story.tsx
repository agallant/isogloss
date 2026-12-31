import { STEP_YEARS } from '../core/history.ts';
import { toRoman } from '../core/phon.ts';
import { type Bit, type View, landing } from '../core/story.ts';
import { LinkButton, Spell } from './Word.tsx';
import { lineOf, talk } from './sound.ts';
import { type Panel, closePanel, growWorld, nameOf, open, panel, randomSeed, story, storyTo, world } from './store.ts';

/** The parts known so far; the first can be told while the rest are still being looked for. */
export const partsNow = () => story.value ?? (world.value ? [landing(world.value)] : []);

/** The part of the story on show, if any. */
export function partNow() {
  const p = panel.value;
  if (p?.kind !== 'story') return null;
  if (!story.value && p.at > 0) return null;
  const parts = partsNow();
  return parts[Math.min(p.at, parts.length - 1)] ?? null;
}

/** Where to find out more about what a part of the story is about. */
const closer = (view: View): [string, Panel] => {
  switch (view.kind) {
    case 'speech':
      return ['See all the languages', { kind: 'languages' }];
    case 'word':
      return ['Look closer at this word', { kind: 'word', slot: view.slot }];
    case 'wave':
      return ['Look closer at this change', { kind: 'wave', id: view.id }];
    case 'grammar':
      return ['See how it happened', { kind: 'grammar', piece: view.piece }];
    case 'writing':
      return ['Look closer at the letters', { kind: 'writing', script: view.script, letter: view.letter }];
  }
};

export function StoryPanel({ at }: { at: number }) {
  if (!story.value && at > 0) return <p>Looking through the years for what happened here.</p>;
  const parts = partsNow();
  const n = Math.min(at, parts.length - 1);
  const part = parts[n]!;
  const id = `story${n}`;
  const words = part.text.flat().filter((b) => typeof b !== 'string' && 'word' in b);
  const now = lineOf(id);
  let said = 0;
  const show = (b: Bit, i: number) => {
    if (typeof b === 'string') return b;
    if ('village' in b) {
      return (
        <LinkButton key={i} onClick={() => open({ kind: 'village', id: b.village })}>
          {nameOf(b.village, part.step)}
        </LinkButton>
      );
    }
    const mine = said++;
    return (
      <button
        key={i}
        type="button"
        class={`link spoken${now === mine || lineOf(`${id}/${mine}`) === 0 ? ' on' : ''}`}
        aria-label={`Hear ${toRoman(b.word)}`}
        onClick={() => void talk(`${id}/${mine}`, [{ words: [b.word], place: b.place }])}
      >
        <Spell word={b.word} />
      </button>
    );
  };
  const [label, more] = closer(part.view);
  const last = story.value !== null && n === parts.length - 1;
  return (
    <div class="story">
      <div aria-live="polite">
        <h3>
          {part.title} <small>{part.step === 0 ? 'Year 0' : part.step * STEP_YEARS}</small>
        </h3>
        {part.text.map((line, i) => (
          <p key={i}>{line.map(show)}</p>
        ))}
      </div>
      <div class="chips">
        {words.length > 0 && (
          <button
            type="button"
            class="btn"
            onClick={() => void talk(id, words.map((b) => ({ words: [b.word], place: b.place })), 380)}
          >
            {now >= 0 ? 'Stop' : 'Hear the words'}
          </button>
        )}
        {last ? (
          <button type="button" class="btn" onClick={() => growWorld(randomSeed(), { panels: [{ kind: 'story', at: 0 }], step: 0 })}>
            Grow another island
          </button>
        ) : (
          part.id !== 'landing' && (
            <button type="button" class="btn" onClick={() => open(more)}>
              {label}
            </button>
          )
        )}
      </div>
      <div class="story-nav">
        <button type="button" class="btn" disabled={n === 0} onClick={() => storyTo(n - 1)}>
          Previous
        </button>
        <span>{story.value ? `${n + 1} of ${parts.length}` : ''}</span>
        {last ? (
          <button type="button" class="btn primary" onClick={closePanel}>
            Explore
          </button>
        ) : (
          <button type="button" class="btn primary" disabled={!story.value} onClick={() => storyTo(n + 1)}>
            {story.value ? 'Next' : 'One moment'}
          </button>
        )}
      </div>
    </div>
  );
}

/** What someone sees who has never been here. */
export function WelcomePanel() {
  return (
    <>
      <p class="lead">This island never existed, and nobody wrote its languages. They grew.</p>
      <p>
        Two or three peoples landed on it. For 3,000 years their children moved on, copied their neighbours and
        slurred their words, one village at a time, until they could no longer understand each other. Every word here
        can be heard, and followed back to the beginning.
      </p>
      <div class="chips">
        <button type="button" class="btn primary" onClick={() => storyTo(0)}>
          Tell me its story
        </button>
        <button type="button" class="btn" onClick={closePanel}>
          Let me explore
        </button>
      </div>
    </>
  );
}
