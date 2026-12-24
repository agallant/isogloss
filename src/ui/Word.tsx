import type { ComponentChildren } from 'preact';
import type { Form } from '../core/history.ts';
import { toIpa, toRoman, type Word } from '../core/phon.ts';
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
