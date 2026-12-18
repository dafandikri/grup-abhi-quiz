# Grup Abhi Quiz

[Play Grup Abhi Quiz](https://grup-abhi-quiz.dafandikri.dev/). Use the invitation code shared in the group to unlock the quiz.

A new seven-round edition opens every day at midnight Jakarta time. The archive holds the last 30 editions. Progress and results stay in the browser.

## Rules

- Four exact-answer rounds worth 100 points each.
- Three rarity rounds with up to three guesses each. Only the best guess in a round counts.
- Everybody gets the same seven rounds for a date, with a 3-second preview and 25-second answer window.
- In a rarity round, equal counts earn equal points. Scores range from 10 for the most frequently mentioned answer to 100 for the least frequently mentioned answer when the set has different counts. Only the accepted candidates and the scope described in that round's review are counted.
- The score card can be shared without revealing any answers.

## Content and access

The initial deck has 53 questions based on a LINE export. Exact answers were selected from conversations in context. Counts for rarity answers use one mention per matching message, grouped across vetted spellings for each answer. Review screens explain what each ranking counts. Editions rotate through the deck.

The repository is the game code and an AES-GCM encrypted deck. The chat export, plaintext quiz data, and random invitation code are local and Git-ignored. The static site decrypts the deck in the browser with the code. Anyone who receives the code can read the full deck using developer tools. The game needs no login, third-party tracking, or external AI API.

## Local development

With Node.js 22+ run `npm start` and open `http://localhost:4173`. The published encrypted deck works locally with the same invitation. Run `npm test` to verify matching, timing, edition calculation, scoring, and encryption.

## Publishing

Push to `main` to run the [GitHub Pages workflow](.github/workflows/pages.yml). It runs the tests and publishes `public/` to [grup-abhi-quiz.dafandikri.dev](https://grup-abhi-quiz.dafandikri.dev/). The site and score cards use this address.

GitHub Pages manages HTTPS for the custom domain. Cloudflare DNS points the DNS-only CNAME for `grup-abhi-quiz.dafandikri.dev` to `dafandikri.github.io`. The custom domain is configured in the repository’s [Pages settings](https://github.com/dafandikri/grup-abhi-quiz/settings/pages).

To publish a new private deck, put the curated array in `private/deck.json` and run `npm run pack`. It checks each question and writes `public/deck.encrypted.json`. The first pack creates `private/start-date.txt` and a random `private/invite-code.txt` if needed. Keep both files private. Changing question IDs or adding/removing questions can change the deterministic edition schedule. Commit the encrypted output.

## OpenKrillion

This game adapts the full-screen stage, HUD and panel styles, underwater camera, answer matcher, timing, score levels, answer review, and spoiler-free share format from [OpenKrillion at 33fdff4](https://github.com/VulcanEon/openkrillion.com-service/tree/33fdff48623fb4815e95081a1a1d41bd1902f99d). The adapted code is MIT-licensed under the included [license](LICENSE). The bundled VT323 font has its own [SIL Open Font License](public/assets/VT323-LICENSE.txt). Grup Abhi uses original pixel art and its own question deck.
