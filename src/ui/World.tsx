import { useSignal } from '@preact/signals';
import { STEPS, STEP_YEARS } from '../core/history.ts';
import { LinkButton, Section } from './Word.tsx';
import { type Kept, keep, merge, parseCopy, saved, unsaved } from './saves.ts';
import { edits, growWorld, ipaFirst, languagesNow, linkFor, open, openLink, randomSeed, seed, worldLink } from './store.ts';

const keepWorlds = (change: (list: Kept[]) => Kept[]) => keep((s) => ({ ...s, worlds: change(s.worlds) }));

export function WorldPanel() {
  const said = useSignal('');
  const forgotten = useSignal<Kept | null>(null);
  const link = worldLink();
  const mine = saved.value.worlds.find((x) => x.link === link);

  const share = async () => {
    const url = new URL(linkFor(), location.href).href;
    try {
      if (typeof navigator.share === 'function') await navigator.share({ title: 'Isogloss', url });
      else {
        await navigator.clipboard.writeText(url);
        said.value = 'Link copied.';
      }
    } catch (e) {
      // Closing the share sheet isn’t a problem to report.
      if (e instanceof DOMException && e.name === 'AbortError') return;
      said.value = 'The link couldn’t be shared. You can copy it from the address bar.';
    }
  };
  const save = () => {
    const blob = new Blob([JSON.stringify(saved.value, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'isogloss-notebook.json';
    a.click();
    // Some browsers only fetch it a moment later.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const load = async (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    const other = parseCopy(await chosen.text().catch(() => ''));
    if (!other) {
      said.value = 'That file isn’t an Isogloss notebook.';
      return;
    }
    keep((s) => merge(s, other));
    const [n, days] = [other.worlds.length, Object.keys(other.days).length];
    said.value = `Your notebook now has everything in that copy: ${n} ${n === 1 ? 'world' : 'worlds'} and the results of ${days} ${days === 1 ? 'day' : 'days'}.`;
  };

  return (
    <>
      <p>
        World {seed.value}
        {edits.value.length > 0 && ', with changes'}. The same number always grows the same island, languages and
        all.
      </p>
      <div class="chips above">
        <button type="button" class="btn primary" onClick={() => growWorld(randomSeed())}>
          Grow a new world
        </button>
        <button type="button" class="btn" onClick={() => open({ kind: 'whatif' })}>
          What if…?
        </button>
        <button type="button" class="btn" onClick={() => void share()}>
          Share a link
        </button>
      </div>

      <Section title="Notebook">
        {mine ? (
          <>
            <label class="field">
              <span>Notes about {mine.title}</span>
              <textarea
                rows={4}
                value={mine.note}
                onInput={(e) => {
                  const note = e.currentTarget.value;
                  keepWorlds((list) => list.map((x) => (x.link === link ? { ...x, note } : x)));
                }}
              />
            </label>
            <button type="button" class="btn" onClick={() => {
              forgotten.value = mine;
              keepWorlds((list) => list.filter((x) => x.link !== link));
            }}>
              Forget this world and its notes
            </button>
          </>
        ) : (
          <>
            <p>Keep this world to come back to it and write notes about it.</p>
            <button
              type="button"
              class="btn"
              onClick={() => {
                // Named now: if it can’t be stored at once, another world may be on show by the time it is.
                const title = `Island of the ${languagesNow.value[0]?.name ?? seed.value}`;
                // Another tab may have kept it already, and have notes on it.
                keepWorlds((list) => (list.some((x) => x.link === link) ? list : [{ link, title, note: '' }, ...list]));
              }}
            >
              Keep this world
            </button>
          </>
        )}
        {forgotten.value && !saved.value.worlds.some((x) => x.link === forgotten.value!.link) && (
          <p role="status" class="above">
            {forgotten.value.title} is forgotten.{' '}
            <LinkButton
              onClick={() => {
                const back = forgotten.value!;
                keepWorlds((list) => (list.some((x) => x.link === back.link) ? list : [back, ...list]));
              }}
            >
              Bring it back
            </LinkButton>
          </p>
        )}
        {saved.value.worlds.length > 0 && (
          <ul class="rows above">
            {saved.value.worlds.map((x) => (
              <li key={x.link}>
                <button type="button" aria-current={x.link === link ? 'true' : undefined} onClick={() => openLink(`${x.link}&y=${STEPS * STEP_YEARS}`)}>
                  <span>
                    {x.title}
                    {x.note && <small>{x.note.split('\n')[0]!.slice(0, 80)}</small>}
                  </span>
                  {x.link === link && <span class="num">here now</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        <p role="status" class="above">
          {unsaved.value &&
            'This device isn’t letting Isogloss save, so new notes and worlds will be gone when you close it. Save a copy to keep them.'}
        </p>
        <p class="fine above">
          Your notebook and puzzle results are kept on this device only. Save a copy if you’d hate to lose them.
        </p>
        <div class="chips above">
          <button type="button" class="btn" onClick={save}>
            Save a copy
          </button>
          <label class="btn file">
            Load a copy
            <input type="file" accept="application/json,.json" onChange={(e) => void load(e.currentTarget)} />
          </label>
        </div>
        <p role="status" class="above">
          {said.value}
        </p>
      </Section>

      <Section title="Reading">
        <label class="check">
          <input
            type="checkbox"
            checked={ipaFirst.value}
            onChange={(e) => {
              const ipa = (ipaFirst.value = e.currentTarget.checked);
              keep((s) => ({ ...s, ipa }));
            }}
          />
          <span>Write words in the phonetic alphabet</span>
        </label>
        <button type="button" class="btn" onClick={() => open({ kind: 'laws' })}>
          Every kind of sound change
        </button>
      </Section>

      <Section title="About Isogloss">
        <p>
          An <em>isogloss</em> is a line on a map: on one side people say a word one way, on the other side another
          way.
        </p>
        <p class="above">
          Here, two or three peoples who speak unrelated languages settle an island. Changes of pronunciation, all of
          kinds known from real languages, start in one village and spread to others who can still understand it.
          Mountains and water slow them down. Nothing on the map is drawn by hand: the borders, the irregular plurals,
          the letters and the origin of every word come out of that history.
        </p>
        <p class="fine above">
          Everything runs on this device. Build {__BUILD_LABEL__}, {__BUILD_SHA__.slice(0, 7)}.
        </p>
      </Section>
    </>
  );
}
