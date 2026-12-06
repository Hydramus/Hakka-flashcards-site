// Friendly titles and descriptions for the known sets, shown in the set picker,
// the set bar and the dictionary badges. A new CSV that isn't listed here still
// works: it shows its manifest displayName and no description.
import { ALL_SET_ID } from './data';
import type { SetMeta } from './types';

export interface SetInfo { title: string; zh?: string; blurb: string; level: string }

export const SET_INFO: Record<string, SetInfo> = {
  core: { title: 'Core vocabulary', blurb: 'Everyday words for family, food, nature, the body and more.', level: 'Beginner' },
  'idiom-2': { title: 'Two-character expressions', zh: '兩字熟語', blurb: 'Short everyday expressions, many with no Mandarin equivalent, each explained in English.', level: 'Intermediate' },
  'idiom-3': { title: 'Three-character sayings', zh: '三字熟語', blurb: 'Vivid little sayings, like <span class="han">鴨公聲</span> “a drake\'s voice” for someone who sounds hoarse.', level: 'Intermediate' },
  'idiom-4': { title: 'Four-character idioms', zh: '四字熟語', blurb: 'Like <span class="han">鴨子聽雷</span> “a duck listening to thunder”: not understanding a word.', level: 'Intermediate' },
  'idiom-5': { title: 'Longer sayings and proverbs', zh: '五字以上', blurb: 'Proverbs of five characters or more, like <span class="han">打蛇打七寸</span> “hit a snake where it counts”.', level: 'Advanced' },
  riddles: { title: 'Two-part sayings and riddles', zh: '歇後語謎語', blurb: 'The first half paints a picture and the second half lands a pun: <span class="han">火燒竹筒——直爆</span>.', level: 'Advanced' },
  [ALL_SET_ID]: { title: 'All sets', blurb: 'Every word from every set, mixed together.', level: 'Mixed' },
};

export function setTitle(meta: SetMeta | null): string {
  if (!meta) return SET_INFO[ALL_SET_ID].title;
  return SET_INFO[meta.id]?.title || meta.displayName;
}

