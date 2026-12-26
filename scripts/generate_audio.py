"""Pre-generate the pronunciation audio for every card, so the site plays
static files instead of waiting 3-5 s for live synthesis.

For each unique pronunciation in the sets listed in Hakka Dictionary/manifest.json
this fetches the clip from the hkilang TTS API once, re-encodes the WAV it returns
(~100 KB/s) to 48 kbps mono MP3 (~7 KB/s), and stores it as audio/<hash>.mp3.
audio/index.json lists the clips that exist; the site plays those locally and
falls back to the live API for anything missing (e.g. a word added to a CSV
since the last run).

The hash is 32-bit FNV-1a over the UTF-16 code units of the trimmed
pronunciation as shown on the card; src/ts/cliphash.ts computes the same thing in the browser.

It is gentle on the shared TTS server: one request at a time, a pause between
requests, backoff on errors. It is resumable: existing clips are skipped, so
just run it again after an interruption or after editing a CSV.

    python3 scripts/generate_audio.py            # generate everything missing
    python3 scripts/generate_audio.py --dry-run  # just count
    python3 scripts/generate_audio.py --limit 5  # try a few

Requires: requests, and ffmpeg on PATH.
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import quote

import requests

REPO_ROOT = Path(__file__).resolve().parent.parent
CSV_DIR = REPO_ROOT / "Hakka Dictionary"
MANIFEST_PATH = CSV_DIR / "manifest.json"
AUDIO_DIR = REPO_ROOT / "audio"
INDEX_PATH = AUDIO_DIR / "index.json"

# Must match TTS_API_URL / ttsUrl() in src/ts/audio.ts.
TTS_API_URL = "https://Chaak2.pythonanywhere.com/TTS/hakka"
VOICE = "male"
SPEED = "1"

PAUSE_S = 1.0             # between server requests
TIMEOUT_S = 90
BACKOFF_S = [5, 15, 45, 120]
MAX_CONSECUTIVE_FAILS = 5  # then stop: the server is probably down; rerun later
HEALTH_CHECK_PRON = "ngit5"  # a word the server is known to read, to tell "down" from "can't read this"
# Pronunciations the server answers with an error while it reads other words fine
# (usually a typo in the CSV). Skipped on later runs;
# see docs/word-list-issues.md. A corrected spelling is a new pronunciation, so it's tried.
UNREADABLE_PATH = REPO_ROOT / "scripts" / "tts-unreadable.txt"
INDEX_EVERY = 25           # rewrite index.json this often, so partial runs are usable


def fnv1a(s: str) -> str:
    h = 0x811C9DC5
    b = s.encode("utf-16-le")
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    return f"{h:08x}"


def spoken_text(pron: str) -> str:
    """What to send to the server, which can't read punctuation: spaces instead.
    Must match spokenText() in src/ts/cliphash.ts. Cards still show the original."""
    return " ".join(re.sub(r"[,.;:!?，。；：！？、–—-]", " ", pron).split())


def tts_url(pron: str) -> str:
    # quote() with these safe chars matches JavaScript's encodeURIComponent.
    encoded = quote(spoken_text(pron), safe="-_.!~*'()")
    return f"{TTS_API_URL}/{encoded}?voice={VOICE}&speed={SPEED}"


def collect_pronunciations() -> list[str]:
    sets = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))["sets"]
    seen: dict[str, None] = {}
    for meta in sets:
        path = CSV_DIR / meta["file"]
        with path.open(encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                row = {(k or "").strip(): v for k, v in row.items()}
                pron = (row.get("Hakka Pronunciation") or "").strip()
                if pron and (row.get("客家汉字") or "").strip():
                    seen.setdefault(pron, None)
    return list(seen)


def write_index(hashes: list[str]) -> None:
    present = sorted(h for h in hashes if (AUDIO_DIR / f"{h}.mp3").exists())
    tmp = INDEX_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"version": 1, "clips": present}, separators=(",", ":")), encoding="utf-8")
    os.replace(tmp, INDEX_PATH)


def fetch_wav(session: requests.Session, pron: str) -> bytes:
    r = session.get(tts_url(pron), timeout=TIMEOUT_S)
    r.raise_for_status()
    data = r.content
    if len(data) < 1000 or data[:4] != b"RIFF":
        raise ValueError(f"unexpected response ({len(data)} bytes, starts {data[:4]!r})")
    return data


def server_reads_words(session: requests.Session) -> bool:
    try:
        fetch_wav(session, HEALTH_CHECK_PRON)
        return True
    except Exception:  # noqa: BLE001
        return False


def load_unreadable() -> set[str]:
    if not UNREADABLE_PATH.exists():
        return set()
    lines = UNREADABLE_PATH.read_text(encoding="utf-8").splitlines()
    return {l for l in lines if l.strip() and not l.startswith("#")}


def save_unreadable(prons: set[str]) -> None:
    head = ("# Pronunciations the TTS server can't read (it returns an error for them).\n"
            "# Written by scripts/generate_audio.py; see docs/word-list-issues.md.\n")
    UNREADABLE_PATH.write_text(head + "".join(f"{p}\n" for p in sorted(prons)), encoding="utf-8")


def encode_mp3(ffmpeg: str, wav: bytes, dest: Path) -> None:
    with tempfile.TemporaryDirectory() as td:
        src = Path(td) / "in.wav"
        out = Path(td) / "out.mp3"
        src.write_bytes(wav)
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-i", str(src),
             "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "48k",
             "-map_metadata", "-1", str(out)],
            check=True,
        )
        shutil.move(str(out), dest.with_suffix(".mp3.tmp"))
    os.replace(dest.with_suffix(".mp3.tmp"), dest)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dry-run", action="store_true", help="count what is missing and exit")
    ap.add_argument("--limit", type=int, default=0, help="generate at most N clips")
    ap.add_argument("--retry-unreadable", action="store_true",
                    help="also retry pronunciations listed in scripts/tts-unreadable.txt")
    args = ap.parse_args()

    prons = collect_pronunciations()
    by_hash: dict[str, str] = {}
    for p in prons:
        h = fnv1a(p)
        if h in by_hash and by_hash[h] != p:
            print(f"Hash collision: {by_hash[h]!r} and {p!r} -> {h}", file=sys.stderr)
            return 1
        by_hash[h] = p
    hashes = list(by_hash)

    AUDIO_DIR.mkdir(exist_ok=True)
    unreadable = load_unreadable() & set(prons)  # forget entries whose word was fixed or removed
    skip = set() if args.retry_unreadable else unreadable
    todo = [h for h in hashes if not (AUDIO_DIR / f"{h}.mp3").exists() and by_hash[h] not in skip]
    orphans = sorted({p.stem for p in AUDIO_DIR.glob("*.mp3")} - set(hashes))
    print(f"{len(prons)} pronunciations, {len(hashes) - len(todo) - len(skip)} done, {len(todo)} to generate"
          + (f", {len(skip)} skipped as unreadable" if skip else "")
          + (f", {len(orphans)} unused clips in audio/" if orphans else ""))
    if args.dry_run:
        return 0
    if args.limit:
        todo = todo[: args.limit]

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("ffmpeg not found on PATH", file=sys.stderr)
        return 1

    session = requests.Session()
    session.headers["User-Agent"] = "hakka-flashcards-audio-pregen/1.0 (one-off, sequential)"
    made = fails = 0
    started = time.monotonic()
    for i, h in enumerate(todo, 1):
        pron = by_hash[h]
        for attempt in range(len(BACKOFF_S) + 1):
            try:
                encode_mp3(ffmpeg, fetch_wav(session, pron), AUDIO_DIR / f"{h}.mp3")
                made += 1
                fails = 0
                break
            except Exception as e:  # noqa: BLE001 - report and retry anything
                # A 500 for this phrase while the server reads other words: the phrase itself
                # is the problem, so retrying won't help. (502-504 are passing hiccups.)
                if isinstance(e, requests.HTTPError) and e.response.status_code == 500 and server_reads_words(session):
                    unreadable.add(pron)
                    save_unreadable(unreadable)
                    print(f"  UNREADABLE {pron!r}: {e.response.status_code if e.response is not None else ''}", file=sys.stderr)
                    fails = 0
                    break
                if attempt == len(BACKOFF_S):
                    fails += 1
                    print(f"  FAILED {pron!r}: {e}", file=sys.stderr)
                else:
                    time.sleep(BACKOFF_S[attempt])
        if fails >= MAX_CONSECUTIVE_FAILS:
            print(f"{fails} failures in a row; stopping. Rerun later to resume.", file=sys.stderr)
            break
        if i % INDEX_EVERY == 0:
            write_index(hashes)
            rate = (time.monotonic() - started) / i
            print(f"[{i}/{len(todo)}] ~{(len(todo) - i) * rate / 60:.0f} min left", flush=True)
        time.sleep(PAUSE_S)

    write_index(hashes)
    save_unreadable(unreadable)
    print(f"Generated {made} clips. index.json lists "
          f"{len(json.loads(INDEX_PATH.read_text())['clips'])} of {len(hashes)}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
