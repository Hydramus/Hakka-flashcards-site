// "Report a problem" settings, kept apart from report.ts so render.ts can read them
// without importing the dialog code.
//
// TURNSTILE_SITE_KEY is the public key from Cloudflare dashboard → Turnstile (the bot
// check). It's public by design, so it lives here. While it's empty the report button
// is hidden on the live site; on localhost Cloudflare's test key (always passes) is used.
const TURNSTILE_SITE_KEY = '';
const TEST_SITE_KEY = '1x00000000000000000000AA';
const IS_LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export const turnstileSiteKey = TURNSTILE_SITE_KEY || (IS_LOCAL ? TEST_SITE_KEY : '');
export const reportsEnabled = Boolean(turnstileSiteKey);

/** What a learner can tick. The ids must match PROBLEMS in functions/api/report.ts. */
export const REPORT_PROBLEMS: Array<[id: string, label: string]> = [
  ['audio-missing', "The audio doesn't play"],
  ['audio-wrong', 'The audio sounds wrong'],
  ['pronunciation', 'The pronunciation spelling or tones look wrong'],
  ['meaning', 'A meaning is wrong or missing'],
  ['characters', 'The characters look wrong'],
];
