import type { ComponentChildren } from 'preact';
import type { Form } from '../core/history.ts';
import { toIpa, toRoman, type Word } from '../core/phon.ts';
import { type Line, lineOf, talk } from './sound.ts';
import { ipaFirst } from './store.ts';

/** A form in the world's languages, set in italics as linguists cite words. */
export function Spell({ word, both = false }: { word: Word; both?: boolean }) {
  const ipa = <span class="ipa">[{toIpa(word)}]</span>;
  const roman = <i class="form">{toRoman(word)}</i>;
  if (!both) return ipaFirst.value ? ipa : roman;
  return (
    <span class="spell">
      {ipaFirst.value ? ipa : roman} <small>{ipaFirst.value ? roman : ipa}</small>
    </span>
  );
}

export function Section({ title, children }: { title: string; children: ComponentChildren }) {
  return (
    <section class="section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** Says something aloud; tapped again, it stops. */
export function Hear({ id, lines, what }: { id: string; lines: Line[]; what: string }) {
  const on = lineOf(id) >= 0;
  return (
    <button
      type="button"
      class={`icon hear${on ? ' on' : ''}`}
      aria-label={on ? 'Stop' : `Hear ${what}`}
      onClick={() => void talk(id, lines)}
    >
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path d="M4 9.5v5h3.5L12 19V5L7.5 9.5z" fill="currentColor" />
        <path
          d="M15 9a4 4 0 0 1 0 6M17.5 6.5a8 8 0 0 1 0 11"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
    </button>
  );
}

export function LinkButton({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ComponentChildren;
}) {
  return (
    <button type="button" class="link" onClick={onClick}>
      {children}
    </button>
  );
}

export function isBorrowed(form: Form, loan: number): boolean {
  for (let f: Form | null = form; f; f = f.prev) if (f.how === loan) return true;
  return false;
}
