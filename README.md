# WordBuzz

[Play WordBuzz](https://playwordbuzz.vercel.app) solo or race up to eleven friends to find words on a shared board. Battle bots, or play Sting, where long words stick your rival’s tiles in honey. Start with a 4×4 grid and 90 seconds, or choose your own multiplayer settings.

![Green tiles spell INTOLERATIONS and preview 4,200 points on a 5×5 board](screenshots/playing.png)

## How to play

Drag through neighboring letters, including diagonals. Use a tile once per word and backtrack one tile to undo a letter. Selected tiles light up white, then turn green when you find a new word. Its point value appears above the board. Lift to submit, or keep going for a longer word. A red flash explains why a submission didn’t count.

| Letters | 3 | 4 | 5 | 6 | Each extra letter |
| --- | ---: | ---: | ---: | ---: | ---: |
| Points | 100 | 400 | 800 | 1,400 | +400 |

After the round, select any word in **All words** to see its path. Previews, scoring, and solutions use [ENABLE](public/enable1.txt) and [additional words](public/yawl-short.txt) from [YAWL](https://github.com/BartMassey/wordlists/blob/main/README-yawl-official.md).

## Play with friends

1. Choose **Create room**, enter a name, and share the link or four-letter code. Guests can play without signing in.
2. The leader chooses a 3×3, 4×4, or 5×5 board and a timer of 60, 90, 120, or 180 seconds. Use **Pass crown** to change leaders.
3. Tap **Ready** to show the leader you’re set. The leader can start at any time once a second player has joined. Changing settings or starting a round clears the ready checks.
4. Each player tied for the highest positive score earns a trophy if at least two players finish. Wins carry across rematches until you leave the room or lose your seat.
5. Choose **Next round** to play again or **Lobby** to invite more players. The link stays the same. Anyone trying to join a WordBuzz round can wait for the next opening between rounds.

| Room settings and ready checks | Round results | Profile and friends |
| --- | --- | --- |
| ![Lobby with two ready players](screenshots/lobby.png) | ![Results with a winning score and solution path](screenshots/results.png) | ![Profile with lifetime stats and a friends list](screenshots/profile.png) |

## Sting, Claim, and bots

![Queen Bee has stuck five tiles in honey on a 4×4 board during a Sting round](screenshots/sting.png)

Choose **Battle bots** to pick an opponent and start right away, or let the leader set **Rules** and **Add bot** in any WordBuzz room.

| Rules | How it changes the round |
| --- | --- |
| Race | Everyone scores every word they find. New rooms start here. |
| Claim | Only the first player to find a word scores it. |
| Sting | A word of five or more letters sticks its own tiles in honey for five seconds on the board of your highest-scoring rival who isn’t already stuck. |

Bumble is easy, Hornet is medium, and Queen Bee is hard. Over 5,000 simulated 4×4, 90-second Race rounds each, their median scores were 2,400, 6,700, and 16,500.

Bots take seats like anyone else and can win room trophies. A win only counts toward your profile if another person is still in the room when the round ends.

## WordBook

Choose **WordBook** at the top of the home page for a turn-based battle on the same letters.

Pick tiles from anywhere on a 4×4 board, in any order, to spell a word. Nobody is on the clock until the first player attacks. Everyone else then has five seconds. If time runs out while your letters spell a word, you attack with it. Words stay hidden until the turn ends.

Everyone’s points are then counted together, one at a time. If yours run out first, you lose 1 health for each point you’re behind the best word. Spent letters are replaced when the count ends, and the next turn starts right away. Everyone starts with 15 health, and the last player standing wins the match and a trophy.

| Tile | Plain | Gold | Gray |
| --- | ---: | ---: | ---: |
| Points | 1 | 2 | 0 |

All players draw from one queue, so equal-length words bring the same new letters. Only the tiles you used are replaced. Missing a turn or choosing **Pass** scores 0 and replaces the whole board.

If you’re knocked out, you watch the other players spell their words live. You can also join in the middle of a match to watch, and you’ll play in the next one.

Solo games have no health or clock. Try to raise your average per turn. WordBook games don’t add to your profile totals.

## Imposter Who

Choose **Imposter Who** at the top of the home page, or open [/imposter](https://playwordbuzz.vercel.app/imposter), for a party game on one shared phone.

1. Add 3 to 12 players, pick word categories, and choose how many imposters to hide. Blank names become Player 1, Player 2, and so on.
2. Pass the phone to the player on the card. They tap to flip it, read it, then tap to hide it. The next player’s card slides in.
3. Everyone sees the same word except the imposters, who are told their role and get a hint.
4. When every card has been seen, the game picks a random player to give the first clue.
5. Talk it out, then choose **Reveal imposter** to see who it was. **Play again** deals a new word to the same players.

The game runs in the browser with no account or room. Names, settings, and the round in progress are saved on the device. Words don’t repeat until the chosen categories run out. Add or edit words and hints in [words.ts](app/imposter/words.ts).

## Join a public room

Choose **Public rooms**, enter a name, and pick a room. Each one shows its board size, round time, player count, and whether it’s waiting or how long its round has left. Pick a WordBuzz room mid-round to join when the round ends. Pick a WordBook room mid-match to watch until the next one starts.

Rooms are private unless you select **List this room publicly** when you create one. The leader can switch a room between **Private** and **Public** between rounds without clearing the ready checks. The list never shows player names or full rooms. WordBuzz and WordBook have separate lists, and a room link or code works from either one.

## Add friends

Sign in and open [Profile](https://playwordbuzz.vercel.app/profile). Share your 10-character friend code with someone you know, or enter theirs and choose **Add friend**. The recipient can accept or decline under **Requests**. Use **Sent** to cancel a pending request. The refresh button checks for changes.

Friend requests and lists show your Google display name. Your lifetime stats stay private. To play together, share a room link or four-letter room code.

Between rounds, inactive tabs pause room updates after two minutes, or ten in a public room. Select **Resume** to reconnect. If your seat has expired, the room code is filled in for you.

## Run locally

Install Bun and Node.js 20.9 or newer, then run the following from the project root.

```sh
bun install --frozen-lockfile
bun run dev
```

Open [localhost:3000](http://localhost:3000). To test multiplayer, open an invite in a separate browser window with a fresh session. With no environment variables, the development server keeps rooms in memory and loses them on restart.

## Configure services

Use an ignored `.env` file locally and the hosting provider’s environment settings in production. Use a separate Redis database for development.

| Variable | Purpose |
| --- | --- |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST endpoint |
| `UPSTASH_REDIS_REST_TOKEN` | Server-side read/write token for the same database |
| `GOOGLE_CLIENT_ID` | Optional web client ID for Google sign-in and persistent profile totals |
| `ROOM_SOCKET` | Public `wss://` address of the WordBuzz Worker, set on Next.js |
| `ROOM_SECRET` | Same private 32-byte base64url key on Next.js and the Worker |

Set both Redis variables together. To enable Google sign-in, configure Redis and register each app origin, including `http://localhost:3000` for local testing, as an authorized JavaScript origin. The app verifies Google ID tokens on the server and needs no OAuth client secret.

Production runs one SQLite-backed Cloudflare Durable Object per room. Next.js issues a 30-second encrypted admission ticket. The room validates each path and round clock, then pushes scores over WebSockets. Signed-in players’ totals sync to Redis at round end or on departure. Guest moves never touch Redis.

A second Durable Object, `Directory`, keeps the public room list. Each public room updates it when its player count, settings, or round changes, never when someone submits a word. Next.js reads the list from the Worker’s `/rooms` endpoint with its own encrypted ticket and lets the CDN cache it for two seconds. Without the Worker, the HTTP game server keeps the list in Redis or memory.

For local WebSocket testing, use a fresh development key in both `.env` and `worker/.dev.vars`. Set `APP_ORIGIN=http://localhost:3000` in `worker/.dev.vars` and `ROOM_SOCKET=ws://127.0.0.1:8787` in `.env`. Run `bunx wrangler dev --config worker/wrangler.jsonc` alongside Next.js. Leaving both room variables unset uses the HTTP game server.

Vercel deploys Next.js from `main`. Deploy Worker changes separately with `bunx wrangler deploy --config worker/wrangler.jsonc`. Deploy the Worker before merging a Next.js change that depends on it. Public rooms need this order because the list stays unavailable and new rooms stay private until the Worker’s `v2` migration creates `Directory`. The Worker needs only its room key and the app’s addresses: `APP_ORIGIN`, which also receives round stats, and an optional second address in `ALIAS_ORIGIN`. Keep Redis credentials on Next.js.

Choose **Sign in** at the top right before playing. Open **Profile** to see lifetime points, words found, rounds finished, and multiplayer wins across devices. Guest games stay separate. Existing profiles keep their points and words. Rounds and wins start counting when the new counters are deployed.

## Verify changes

```sh
bun run typecheck
bun run typecheck:worker
bun run lint
bun test
bun run build
```
