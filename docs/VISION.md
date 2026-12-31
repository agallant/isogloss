# The vision

Languages are the largest things people have ever made without a plan. Nobody decided that
Latin *noctem* should become *nuit*, *noche* and *notte*; it happened one village at a time. I
want something you can hold in your hand that lets you watch that happen, hear it, and work it
out backwards the way historical linguists do.

## Principles

1. **Nothing is painted on.** If the map shows a dialect border, it's because changes stopped
   there. If a plural is irregular, a sound law made it so. Etymologies are records of what
   happened in the simulation, never stories made up afterwards.
2. **The changes are real.** Every sound law in the engine is a kind attested in real languages,
   and is described with a real example.
3. **You can hear it.** Every form of every word in every village can be spoken aloud, offline,
   by a synthesizer that's part of the app.
4. **Same seed, same world.** Worlds are shared as a short link and replay exactly.
5. **For curious people, not only linguists.** Plain words first; the notation is there for
   those who want it.

## Done means

| # | Criterion | How it's checked |
| --- | --- | --- |
| 1 | A seed grows an island settled by at least two unrelated families, about 100 villages, over 3,000 years | tests |
| 2 | Sound laws are regular: a change alters every matching word in a village, and replaying a village's history from the ancestor's words gives exactly its words today | tests |
| 3 | At least 45 sound laws, each tested against a hand-worked example | tests |
| 4 | Geography matters: across worlds, villages further apart by travel share less vocabulary | tests |
| 5 | Loanwords, compounds, shifts of meaning and irregular plurals emerge, each with a true etymology | tests |
| 6 | You can scrub through all 3,000 years smoothly and see speech areas form | measured: a frame under 32 ms on a mid-range phone profile |
| 7 | Tap any village to read and hear its words, and trace any word to its root step by step | browser check |
| 8 | Pick any word or sound law and see its isogloss drawn | browser check |
| 9 | Draw a route and hear a word change village by village | browser check |
| 10 | Vowels come out of the synthesizer with the intended resonances | tests on the signal |
| 11 | Writing is invented, spreads and drifts, and spelling fossilises old pronunciation | tests |
| 12 | Three kinds of puzzle, always solvable, plus a daily one that's the same for everyone | tests |
| 13 | Raise mountains or cut a strait, and compare the history that follows | tests and browser check |
| 14 | Worlds, notes and progress survive on the device and can be exported and imported | tests |
| 15 | Works offline, installable, 360 px phone to 13" tablet, light and dark, keyboard and screen reader usable; Lighthouse accessibility 95 or more | browser check and CI |
| 16 | A new world is ready in under five seconds on a mid-range phone | measured |

### And then

Those goals made a world that evolves. Looking at it again, three things were still missing: grammar
stood still, nothing told a newcomer what they were looking at, and the only linguistics anyone
could do was multiple choice.

| # | Criterion | How it's checked |
| --- | --- | --- |
| 17 | Grammar grows out of words, as it does in real languages: small words wear down, stick to their neighbours as endings, wear away and are replaced, and neighbours copy the idea. No word of an existing world changes for it | tests |
| 18 | One tale can be heard in every village in any year, and each line followed through all 3,000 | tests and browser check |
| 19 | Someone who has never been here is told what they are looking at, and can follow the story of their island in about ten steps, every one of them something that really happened there | tests and browser check |
| 20 | The linguistics can be done, not just read about: lay any two villages side by side and find the sounds that answer each other, and work out which changes, in which order, lead from old words to new ones, with every explanation that fits accepted | tests and browser check |
