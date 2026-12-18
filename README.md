# Grup Abhi Quiz

[Play Grup Abhi Quiz](https://grup-abhi-quiz.dafandikri.dev/). Try three open rounds first, or use the group invitation to unlock the private quiz.

- **Harian** gives everyone the same seven questions for a Jakarta date. A new edition opens at midnight WIB. The archive holds the previous 30 editions.
- **Acak** draws seven questions, avoiding recently played questions from Acak and the current daily edition wherever possible. Once a question type runs out, it brings back the ones seen longest ago. Enable **Acak tanpa timer** in settings for untimed play.
- Daily and shuffle progress is saved in the current browser. Completed results resume when the saved question IDs still match the edition. The revised opening edition has a new lineup, so old progress for that edition starts fresh.

## How scoring works

Exact rounds give one guess for 100 points. Rarity rounds give up to three guesses and keep the best score. A rarity round shows the eligible answers on demand in alphabetical order. Answers mentioned less often earn more points. Ties receive equal points. The 25-second timer starts after a short preview on timed rounds.

The reveal after each round explains the answer. Group answers use dated references to the LINE archive or direct playtest feedback, and rarity reviews include message counts for the defined scope. Score sharing shows the round scores and game link without displaying answers.

## Local development

Run `npm start` with Node.js 22+ and open `http://localhost:4173`. Run `npm test` to verify matching, round timing, replay, saved progress, and invitation compatibility.

## Editing the private deck

The current deck has 96 questions. Each question has an ID, type, category, prompt, reveal, and optional clue and source label. Exact rounds have a canonical answer and vetted aliases. Rarity rounds list accepted candidates, aliases, and message counts. Count each matching message once per candidate and document the scope in the reveal.

With the curated array in `private/deck.json`, run `npm run pack`. Packing validates the deck before replacing `public/deck.encrypted.json`. Optional `launchRound` pins are reserved for edition one, with exact rounds in odd slots and rarity rounds in even slots. Adding or removing questions can change the generated lineup. Review the affected editions before publishing.

Set a custom invitation of 8–64 letters or digits in `private/invite-phrase.txt`. The packer generates a random invitation if absent, creates `private/start-date.txt` when needed, and preserves support for the original invitation if `private/invite-code.txt` is present. Keep those files, the plaintext deck, and the LINE export local. The public bundle encrypts the deck with AES-GCM. Each invitation can unlock the same deck. Access to an invitation means access to the whole deck in the browser.

## Publishing

The [GitHub Pages workflow](.github/workflows/pages.yml) runs the tests and publishes `public/` when changes reach `main`. GitHub Pages manages HTTPS for the custom domain. Cloudflare DNS points the DNS-only CNAME for `grup-abhi-quiz.dafandikri.dev` to `dafandikri.github.io`.

## Credits

The daily rhythm, rarity scoring, and spoiler-free share format draw on [Krillion](https://krillion.io/) and [OpenKrillion](https://openkrillion.com/). Adapted rules are licensed under [MIT](LICENSE). The VT323 typeface is distributed under the [SIL Open Font License](public/assets/VT323-LICENSE.txt). The arcade artwork and synthesized audio are original to this quiz.
