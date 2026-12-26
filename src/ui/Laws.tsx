import { useMemo } from 'preact/hooks';
import { LAWS, type LawGroup } from '../core/laws.ts';
import { parse } from '../core/phon.ts';
import { Hear, LinkButton, Section } from './Word.tsx';
import { open, reachOf, step, world } from './store.ts';

const GROUPS: [LawGroup, string][] = [
  ['softening', 'Softening'],
  ['hardening', 'Hardening'],
  ['place', 'Moving in the mouth'],
  ['palatal', 'Drawn towards i and y'],
  ['clusters', 'Easier to say'],
  ['vowels', 'Vowels on the move'],
  ['loss', 'Worn away'],
  ['melody', 'Tone and stress'],
];

/** Every sound law the simulation knows, with an example of each and where it really happened. */
export function LawsPanel() {
  const w = world.value!;
  const uses = useMemo(() => {
    const out = new Map<string, number[]>();
    for (const x of w.waves) if (x.law) out.set(x.law.id, [...(out.get(x.law.id) ?? []), x.id]);
    return out;
  }, [w]);
  return (
    <>
      <p>
        These are the {LAWS.length} changes of pronunciation that can happen here. Every one is of a kind that
        happened to real languages.
      </p>
      {GROUPS.map(([group, title]) => (
        <Section key={group} title={title}>
          <ul class="rows">
            {LAWS.filter((l) => l.group === group).map((l) => {
              const [a, b] = l.demo;
              const here = (uses.get(l.id) ?? [])
                .map((id) => w.waves.find((x) => x.id === id)!)
                .filter((x) => x.step <= step.value)
                .map((x) => ({ id: x.id, reach: reachOf(x, step.value).length }))
                .sort((x, y) => y.reach - x.reach);
              return (
                <li key={l.id}>
                  <details>
                    <summary>{l.name}</summary>
                    <p>{l.what}</p>
                    <div class="with-hear">
                      <span class="ipa">
                        [{a}] → [{b}]
                      </span>
                      <Hear
                        id={`law${l.id}`}
                        lines={[a, b].map((x) => ({ words: [parse(x)], place: 0 }))}
                        what={`${a}, then ${b}`}
                      />
                    </div>
                    <p class="rule ipa">{l.rule}</p>
                    <p>{l.real}</p>
                    <p class="fine">
                      {here.length === 0 ? (
                        'It hasn’t happened in this world yet.'
                      ) : (
                        <>
                          It has begun {here.length === 1 ? 'once' : `${here.length} times`} in this world.{' '}
                          <LinkButton onClick={() => open({ kind: 'wave', id: here[0]!.id })}>
                            See {here.length === 1 ? 'it' : 'the widest'} on the map
                          </LinkButton>
                        </>
                      )}
                    </p>
                  </details>
                </li>
              );
            })}
          </ul>
        </Section>
      ))}
    </>
  );
}
