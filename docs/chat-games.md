# Chat Games

The Games hub replaces the planned 8 Ball Pool entry with a playable Rock, Paper, Scissors game. Rave Wars and the Rewards Wheel remain available.

## Challenges

Use **Challenge player** from a message's action menu, the desktop online-user rail, the mobile online-user list, the chat + tools, or the Rock, Paper, Scissors page. Choose a game and exactly one active online opponent. The picker refreshes current presence, game availability, Rave War cooldown and star cost from the server. RPS is free; Rave War configuration and accounting are unchanged.

Recipients receive an in-site notification, preference-aware mobile push and the existing persistent, centered invitation dialog. Accepting automatically opens the correct game for both participants. Outstanding invitations and active games remain accessible under **Challenges / Game challenges** in the header/mobile menu. Declined, cancelled, expired and completed invitations leave that list automatically.

## Rock, Paper, Scissors

- Best of five: first to three wins. Ties replay without counting as deciding rounds; the former nine-round cutoff no longer ends a tied match early.
- Choosing a hand locks and submits it immediately, with no separate confirmation button. Duplicate taps are guarded while the request is pending, and the server still enforces immutable/idempotent choices. A failed request allows retry; reconnecting restores any choice that was already accepted by the server.
- Once both lock in (or a round expires), closed-fist hands shake through a 1.25-second Rock / Paper / Scissors countdown, with three equal beats. Opponent choices, round results and points remain hidden server-side until the countdown ends, including the match-winning round. The result stays visible for 2.5 seconds before the next round.
- Round timer: 30 seconds. Match limit: five minutes to accommodate five deciding rounds and ties. Invitation expiry: five minutes.
- A locked-in player wins a round if the opponent times out. If neither chooses, the match ends using the current score. Forfeiting awards the match to the opponent.
- A result remains visible for ten seconds before returning to live; Keep results open cancels the return. Scores/history are saved and recent personal matches appear on the RPS page.
- No new music, advertising, cookies, external assets or star charges are introduced. Mobile play uses ordinary touch buttons, not the Rave War native-control overlay. Next client navigation preserves the existing persistent livestream player.

## Integrity And Operations

Migration `0048_add_rock_paper_scissors` adds only `RpsMatch` and its indexes/foreign keys. User/room deletion cascades remove associated match records. Locked choices stay in private server state; HTTP responses use an explicit per-participant projection. The rules adjudicator is a typed adaptation of the ISC-licensed `@lucadv/rock-paper-scissors` 1.1.0 engine; its unused, old random-opponent dependencies are not installed. Attribution is in `docs/licenses/rock-paper-scissors.txt`.

Database row locks serialize moves and results. Sorted user locks prevent concurrent invitations bypassing busy checks. Choices cannot change after locking; stale round numbers are rejected, and repeat identical moves are idempotent. All mutations are authenticated, same-origin checked and rate-limited. Challenge creation respects active chat bans, direct-message blocks, account verification and active target presence.

`GET/POST /api/games/challenges` provides the unified invitation list/actions. Add `?compose=1&roomId=...` for picker options. `GET/POST /api/games/rock-paper-scissors/[matchId]` is participant-only and never cacheable. Visible game pages refresh once per second (2.5 seconds in reduced realtime mode), prevent overlapping requests and pause background reads. A five-second worker task settles deadlines even if both browsers close.

All artwork in `public/games/rps/` is original, bundled SVG, including a closed fist, open palm and two-finger scissors gesture. Hands mirror across the arena and reveal together. Countdown motion uses only transforms, runs once for the configured 1.25 seconds and stops even if a response is delayed; reduced-motion or disabled-animation preferences keep the hands static while preserving the countdown and reveal timing. Only while a choice is locked and waiting for the opponent, reads temporarily run every 250ms to catch the short countdown; other phases retain normal polling, pause while hidden, and prevent overlaps. A one-shot deadline read reveals promptly instead of waiting for a regular tick. No image host or image API credentials are needed. Existing version-one matches without a countdown timestamp remain compatible; no additional migration is needed. Locked rounds that cross the match deadline finish their countdown before the final score is settled.

Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`. For actual database/concurrency tests, create an empty disposable database named `bouncecore_rps_smoke_*`, apply migrations, then run `RPS_SMOKE_CONFIRM=ISOLATED_DATABASE_ONLY DATABASE_URL=... npx tsx scripts/rps-smoke.ts`. The script rejects other database names and nonempty fixtures. Never point it at the live database.
