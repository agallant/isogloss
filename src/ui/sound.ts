import { signal } from '@preact/signals';
import type { Word } from '../core/phon.ts';
import { hash } from '../core/rng.ts';
import { RATE, makeSpeaker, speak } from '../core/voice.ts';
import { pause, playing, seed } from './store.ts';

/** Something to say, and the village whose voice says it. */
export interface Line {
  words: readonly Word[];
  place: number;
}

/** What is being said now: a name for the button that started it, and which line it is on. */
export const speaking = signal<{ id: string; line: number } | null>(null);

let context: AudioContext | null = null;
let source: AudioBufferSourceNode | null = null;
let turn = 0;

/** Browsers only let sound start from a tap, so this must be called from one. */
function listen(): AudioContext {
  if (!context) {
    // Without this, an iPhone's silent switch would mute the voices.
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = 'playback';
    const made = (context = new AudioContext());
    // A phone call, say, stops the sound for good; a new tap starts it again.
    made.onstatechange = () => {
      if (made.state !== 'running') hush();
    };
  }
  return context;
}

export function hush(): void {
  turn++;
  source?.stop();
  source = null;
  speaking.value = null;
}

function sayLine(ctx: AudioContext, line: Line): Promise<void> {
  const { samples } = speak(line.words, makeSpeaker(hash(seed.value, 91, line.place)));
  const buffer = ctx.createBuffer(1, samples.length, RATE);
  buffer.copyToChannel(samples, 0);
  const node = ctx.createBufferSource();
  node.buffer = buffer;
  node.connect(ctx.destination);
  source = node;
  return new Promise((done) => {
    node.onended = () => done();
    node.start();
  });
}

/**
 * Says lines one after another, with time standing still, as the words belong to the year on show.
 * Asking again for what is being said stops it instead.
 */
export async function talk(id: string, lines: readonly Line[], gap = 160): Promise<void> {
  const again = speaking.value?.id === id;
  hush();
  if (again) return;
  if (playing.peek()) pause();
  const mine = turn;
  const ctx = listen();
  if (ctx.state !== 'running') {
    // Without sound a line never ends, so give up rather than seem to be speaking.
    const giveUp = () => {
      if (mine === turn && ctx.state !== 'running') hush();
    };
    ctx.resume().catch(giveUp);
    setTimeout(giveUp, 1500);
  }
  for (let i = 0; i < lines.length; i++) {
    speaking.value = { id, line: i };
    await sayLine(ctx, lines[i]!);
    if (mine !== turn) return;
    if (i < lines.length - 1) await new Promise((r) => setTimeout(r, gap));
    if (mine !== turn) return;
  }
  speaking.value = null;
}

/** The line being said by the button with this name, or -1. */
export const lineOf = (id: string): number =>
  speaking.value?.id === id ? speaking.value.line : -1;

// Nobody wants a phone to go on talking in their pocket.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hush();
});
