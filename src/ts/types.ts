// Shared types for the flashcards app.

export type Rating = 'Again' | 'Hard' | 'Good' | 'Easy';

/** One CSV-backed set, as described by `Hakka Dictionary/manifest.json`. */
export interface SetMeta {
  id: string;
  displayName: string;
  file: string;
  schema?: 'main' | 'idiom' | string;
  isDefault?: boolean;
}

/** A normalised CSV row. */
export interface Row {
  mandarin: string;
  hakka_chars: string;
  pronunciation: string;
  chinese_def: string;
  english: string;
}

/** SRS progress fields for one card. All optional: a new card has none. */
export interface Progress {
  due?: number;
  reps?: number;
  ease?: number;
  interval?: number;
  firstSeenAt?: number;
  lastSeenAt?: number;
  seenCount?: number;
  correctCount?: number;
  incorrectCount?: number;
  studied?: boolean;
}

/** A card in the in-memory pool: CSV text + progress + which sets it is in. */
export interface Card extends Row, Progress {
  id: string;
  /** CSV file names this card appears in. */
  sources: string[];
  /** Memoised list markup (see lists.ts). */
  _html?: { vocab?: string };
}

export interface CardPool {
  cards: Map<string, Card>;
  /** set file name -> card keys */
  setsIndex: Map<string, Set<string>>;
  /** Saved progress for words not in the pool: their word list hasn't loaded yet, or
   * failed to load this time. Not shown, but always saved again so it isn't lost. */
  unplaced: Map<string, Progress>;
  /** Saved text for some of those (words not in any list keep their own text). */
  unplacedText: Map<string, Partial<Row>>;
}

export interface LoadedSet {
  meta: SetMeta;
  rows: Row[];
}
