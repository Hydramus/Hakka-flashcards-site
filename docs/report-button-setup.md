# Setting up the "Report a problem" button

**For the repo owner.** This needs about 10 minutes of your time, once.

## What it is

The site now has a **Report a problem with this word** button under each word's meaning. A learner ticks what's wrong (the audio doesn't play, it sounds wrong, the spelling, the meaning, the characters) and can add a comment. Pressing **Send report** creates a GitHub issue in this repo labelled `word report`. If that word already has an open report, the new one is added as a comment instead.

The button stays hidden on the live site until the setup below is done, so nothing changes for learners in the meantime.

**What a report contains:** the word, its pronunciation and meaning, the set being studied, the ticked problems and the optional comment. Nothing about the person: no name, email, account or IP address.

**How it works:** the button sends the report to a small piece of code that runs on Cloudflare (`functions/api/report.ts`). That code first checks the sender isn't a bot, using Cloudflare Turnstile, then creates the issue through GitHub's API.

## Why it needs a token from you

To create issues, the code on Cloudflare has to sign in to GitHub. A **fine-grained personal access token** is a password made for just that. GitHub only lets the owner of a repository create one that works on it, which is why this step is yours.

With the permissions below, the token can **only read and create issues and comments in this one repository**. It can't change code, settings or anything else, and you can cancel it at any time.

## Steps for you (repo owner)

1. **Create the token.** On GitHub: profile picture → **Settings** → **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
   - **Token name:** `Hakka word reports`
   - **Expiration:** 1 year. Put a reminder in your calendar a week before it expires.
   - **Resource owner:** you
   - **Repository access:** *Only select repositories* → `Hakka-flashcards-site`
   - **Permissions** → **Repository permissions** → **Issues:** *Read and write*. Leave everything else as it is. GitHub adds *Metadata: read-only* by itself, which is expected.
   - Press **Generate token** and copy it. GitHub shows it only once.
2. **Create the label.** In this repo: **Issues** → **Labels** → **New label**, named exactly `word report`.
3. **Put the token into Cloudflare.** Use whichever of these suits you:
   - **If you have access to the Cloudflare project:** Workers & Pages → the project → **Settings** → **Variables and Secrets** → **Add**. Type: *Secret*; name: `GITHUB_TOKEN`; value: the token. Do this for both *Production* and *Preview*.
   - **If not:** hand the token to whoever manages the Cloudflare project through a password manager's secure share, or another channel that isn't stored in plain text. **Don't** post it in an issue, a commit, a chat or an email.

## Steps for whoever manages Cloudflare

1. **Turnstile:** Cloudflare dashboard → **Turnstile** → **Add widget**.
   - Name: `Hakka reports`
   - Hostname: the site's `*.pages.dev` address (and its custom domain, if it has one)
   - Mode: *Managed*

   This gives a **site key** (public) and a **secret key** (private).
2. **Secrets:** Workers & Pages → the project → **Settings** → **Variables and Secrets**. Add, as type *Secret*, for both *Production* and *Preview*:
   - `TURNSTILE_SECRET_KEY`: the Turnstile secret key
   - `GITHUB_TOKEN`: the token from the repo owner, if they didn't add it themselves
3. **Site key:** put the Turnstile **site key** in `TURNSTILE_SITE_KEY` in `src/ts/reportconfig.ts`, then run `npm run build`. The site key is meant to be public, so it's fine in the code. The secret key never goes in the code.
4. **Deploy and test.** Push, open the preview site, send one real report, check the issue appears with the `word report` label, then close it.

## If something goes wrong

- **The site says "Reporting isn't switched on yet":** one of the two secrets is missing in Cloudflare, or the site hasn't been redeployed since they were added.
- **The site says "Couldn't send the report":** check the Function's logs in Cloudflare (the project → Functions → Real-time logs). A GitHub error usually means the token has expired, or lacks *Issues: Read and write* on this repo.
- **The token leaked:** delete it on GitHub (Settings → Developer settings → Fine-grained tokens), create a new one and replace it in Cloudflare. The button simply stops working in between; nothing else is exposed.
- **Too much spam:** Turnstile blocks most bots. If more is needed, add a Cloudflare rate-limiting rule for `/api/report` (Security → WAF → Rate limiting rules; the free plan includes one rule).
- **The repo moves or is renamed:** add a `GITHUB_REPO` variable in Cloudflare set to `owner/name`. The default is `Hydramus/Hakka-flashcards-site`.
