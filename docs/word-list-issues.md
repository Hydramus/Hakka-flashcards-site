# Word list issues and audio notes

Last checked: 26 December 2026.

**6 of the 2,779 pronunciations have no audio.** The voice server (hkilang's Hong Kong Hakka TTS) returns an error for them because of how they're spelled in the word lists. A Hakka speaker needs to confirm the corrections below.

Already fixed:

- **Punctuation (126 entries, including all 125 riddles; one riddle still fails, see `ng` below).** The server can't read `,` `–` `.` `;`, so the site and the generator now send a space instead. Cards still show the punctuation.
- **Stray `$` (6 entries).** Removed from the word lists.

## Other typos (3 entries; please check)

| File | Line | Characters | Pronunciation now | Suggested | Why |
|---|---|---|---|---|---|
| Hakka Vocabulary.csv | 73 | 鵝卵石 (pebble) | `ngo2 1on3 sak6` | `ngo2 lon3 sak6`? | The digit `1` was probably meant to be the letter `l`. Elsewhere 卵 is spelled `lon3` (3 times) and `lin3` (4 times), so please confirm which. |
| Hakka Vocabulary.csv | 1026 | 鬥木佬 (carpenter) | `dau4 muk5 lau35` | `dau4 muk5 lau3` | Two tone numbers. 佬 is `lau3` in 19 other entries. |
| Hakka Vocabulary.csv | 1662 | 倒 (cut down a tree) | `zam3 (訓讀)` | `zam3` | The note `(訓讀)` (a reading by meaning) is in the pronunciation column. It could move to the Mandarin or English column. |

## `ng` with no tone number (3 entries; please check)

In all three, `ng` is 魚 (fish). 魚 is spelled `ng2` in 5 other entries, which suggests `ng2`, but please confirm.

| File | Line | Characters | Pronunciation now | Suggested |
|---|---|---|---|---|
| flashcards-三字熟語.csv | 104 | 鮮魚缽 | `sien1 ng bat5` | `sien1 ng2 bat5` |
| flashcards-五字以上.csv | 45 | 更精都食鹹魚頭 | `an4 ziang1 du1 sit6 ham2 ng teu2` | `… ham2 ng2 teu2` |
| flashcards-歇後語謎語.csv | 22 | 哎條魚走，哎條魚大 | `ai4 tiau2 ng zeu3, ai4 tiau4 ng tai4` | `ai4 tiau2 ng2 zeu3, ai4 tiau4 ng2 tai4` |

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
