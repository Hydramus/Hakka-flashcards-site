# Word list issues and audio notes

Last checked: 26 December 2026.

**1 of the 2,779 pronunciations has no audio:** 倒 (cut down a tree), `Hakka Vocabulary.csv` line 1662. Its pronunciation is `zam3 (訓讀)`; the note (a reading by meaning) is part of the text, and the voice server can't read it. The repo owner chose to leave it as it is.

Already fixed:

- **Punctuation (126 entries, including all 125 riddles).** The server can't read `,` `–` `.` `;`, so the site and the generator now send a space instead. Cards still show the punctuation.
- **Stray `$` (6 entries).** Removed from the word lists.
- **Typos (2 entries).** 鵝卵石 is `ngo2 lon3 sak6` (was `1on3`, with the digit 1) and 鬥木佬 is `dau4 muk5 lau3` (was `lau35`).
- **魚 with no tone (3 entries).** 鮮魚缽, 更精都食鹹魚頭 and 哎條魚走，哎條魚大 now use `ng2`, as in the 5 other words with 魚.
- **條 in 哎條魚走，哎條魚大.** The second 條 is now `tiau2` (was `tiau4`), as everywhere else.
- **咯 at the end of a word or sentence (10 entries).** Now `gok6` (was `lo3`), as in the Hakka learning app. 死咯 in the two-character set is still `si3 lok5`: its note describes that reading on purpose.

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
