# Word list issues and audio notes

Last checked: 6 December 2026. Nothing listed here has been changed yet. The CSVs in `Hakka Dictionary/` are untouched.

**135 of the 2,779 pronunciations have no audio.** The voice server (hkilang's Hong Kong Hakka TTS) returns an error for them, so they have no pre-made clip. They don't play on the live site either, because it sends the same text to the same server.

The 135 fall into four groups. Only groups 2–4 (10 entries) need the word lists edited.

| Group | Entries | Cause | Fix |
|---|---|---|---|
| 1. Punctuation in the pronunciation | 126 | The server can't read `,` `–` `.` `;` | In code, not the CSVs (see below) |
| 2. Stray `$` | 4 | Typing slip | Delete the `$` |
| 3. Other typos | 3 | Typing slip, or a note in the pronunciation column | Correct the pronunciation |
| 4. `ng` with no tone number | 3 (one is also in group 1) | The server needs a tone on every syllable | Add the tone |

How we know the cause: we sent the same phrase with and without the suspect character. `kon4 miau4 ma2, zuk5 miau4 zai3` fails, but `kon4 miau4 ma2 zuk5 miau4 zai3` works. `ng3 giok5 den4 – deu4 do1` fails, but `ng3 giok5 den4 deu4 do1` works. `sien1 ng bat5` fails, but `sien1 ng2 bat5` works. A plain `m` (唔) with no tone is fine: `sit6 m ciet5` works.

## Group 1: punctuation (126 entries, a code fix)

This group is every entry in `flashcards-歇後語謎語.csv` (all 125 two-part sayings, proverbs and riddles), plus one example sentence: `Hakka Vocabulary.csv` line 2292, 厓去過廣州，又去過上海, `ngai2 hi4 go4 gong3 ziu1 ,yiu4 hi4 go4 song4 hoi3`.

The punctuation is correct for display and should stay. The fix is to remove it only from the text sent to the voice server. There are two ways:

- **Simple:** replace punctuation with a space before sending, so each saying is read straight through with no pause.
- **Nicer:** read each half separately and join them with a short silence, so the pause after the dash or comma is kept.

This needs a change in `src/ts/audio.ts` (what the site sends) and `scripts/generate_audio.py` (what the clip generator sends), then a re-run of the generator.

## Group 2: stray `$` (4 entries)

| File | Line | Characters | Pronunciation now | Suggested |
|---|---|---|---|---|
| flashcards-三字熟語.csv | 11 | 半做料 | `ban4 zo4 liau4 $` | `ban4 zo4 liau4` |
| flashcards-三字熟語.csv | 47 | 鬼㧍筋 | `gui3 bang1 gin1 $` | `gui3 bang1 gin1` |
| flashcards-三字熟語.csv | 230 | 尾嚲嚲 | `mui1 to2 to2$` | `mui1 to2 to2` |
| flashcards-三字熟語.csv | 257 | 丁丁轉 | `din1 din1 zon3$` | `din1 din1 zon3` |

Two more entries have a `$` in the **characters** column. Their audio works, but the `$` shows on the card:

- `flashcards-五字以上.csv`: 冇食過豬肉也看$過豬毛
- `flashcards-歇後語謎語.csv`: 瓠打瓠，瓜打瓜，唔係像阿㜆就像阿爸$

## Group 3: other typos (3 entries; please check)

| File | Line | Characters | Pronunciation now | Suggested | Why |
|---|---|---|---|---|---|
| Hakka Vocabulary.csv | 73 | 鵝卵石 (pebble) | `ngo2 1on3 sak6` | `ngo2 lon3 sak6`? | The digit `1` was probably meant to be the letter `l`. Elsewhere 卵 is spelled `lon3` (3 times) and `lin3` (4 times), so please confirm which. |
| Hakka Vocabulary.csv | 1026 | 鬥木佬 (carpenter) | `dau4 muk5 lau35` | `dau4 muk5 lau3` | Two tone numbers. 佬 is `lau3` in 19 other entries. |
| Hakka Vocabulary.csv | 1662 | 倒 (cut down a tree) | `zam3 (訓讀)` | `zam3` | The note `(訓讀)` (a reading by meaning) is in the pronunciation column. It could move to the Mandarin or English column. |

## Group 4: `ng` with no tone number (3 entries; please check)

In all three, `ng` is 魚 (fish). 魚 is spelled `ng2` in 5 other entries, which suggests `ng2`, but please confirm.

| File | Line | Characters | Pronunciation now | Suggested |
|---|---|---|---|---|
| flashcards-三字熟語.csv | 104 | 鮮魚缽 | `sien1 ng bat5` | `sien1 ng2 bat5` |
| flashcards-五字以上.csv | 45 | 更精都食鹹魚頭 | `an4 ziang1 du1 sit6 ham2 ng teu2` | `… ham2 ng2 teu2` |
| flashcards-歇後語謎語.csv | 22 | 哎條魚走，哎條魚大 | `ai4 tiau2 ng zeu3, ai4 tiau4 ng tai4` | `ai4 tiau2 ng2 zeu3, ai4 tiau4 ng2 tai4` (this one also has a comma, group 1) |

## Before editing a pronunciation

- **Learners' progress for that word resets.** Saved progress is keyed by characters plus pronunciation, so a corrected spelling counts as a new word. For a handful of words that's a small cost, but it's the reason to fix things once rather than in several passes.
- **Then make the audio:** run `python3 scripts/generate_audio.py` and commit the new files in `audio/` together with the CSV change. The generator only fetches clips that are missing, one at a time, so it's gentle on the voice server.

## How the audio works

- Every pronunciation in the word lists has a pre-made MP3 in `audio/`. Each file is named after a hash of the pronunciation text, and `audio/index.json` lists which clips exist.
- The site plays the local clip if there is one. If not, it asks the live voice server, which takes a few seconds per word.
- `scripts/generate_audio.py` makes the missing clips. When a pronunciation fails while the server reads other words fine, the script records it in `scripts/tts-unreadable.txt` and skips it on later runs. Use `--retry-unreadable` to try those again. A corrected spelling is a new pronunciation, so it's tried automatically.
- Clips are cached by browsers for a year (`_headers`). A clip's name changes whenever its pronunciation changes, so a fix is never hidden by an old cached clip.

## Report button

The site is getting a "Report a problem with this word" button that opens a GitHub issue labelled `word report` (setup: [report-button-setup.md](report-button-setup.md)). Learner reports about wrong audio, spellings or meanings will arrive as issues, which is a good place to collect future fixes like these.
