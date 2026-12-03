# Game9KWikiRace

A party game for desktop browsers. Everyone starts on the same Wikipedia article and races to reach another one, using only the links in the text. It plays in English or Vietnamese.

**Play it:** https://khanhlegood2.github.io/WikiRace/

## How a game works

1. One person creates a room and shares the four-letter code (or the invite link).
2. Everyone else joins from their own computer or phone. Up to 12 players — and joining is open at any time, including mid-race.
3. Each round picks a random start article and a random target from a pool of about 1,550 well-known articles (about 450 in Vietnamese mode).
4. Click links until you land on the target. An overlay shows the timer and every player's click count as it happens.
5. After each round you see everyone's clicks, time, score and the path they took.
6. After the last round there is an overall winner, plus awards for fastest and fewest clicks.

### Language

The **Tiếng Việt / English** switch sits in the bottom-right corner and remembers your choice. Picking Vietnamese translates the whole game and moves it to the Vietnamese Wikipedia: articles are read from `vi.wikipedia.org` and start/target pairs come from [`pool.vi.js`](pool.vi.js).

The language belongs to the room, so everyone sees the same words and the same articles:

- The host chooses it in the waiting room; it travels with the game state, so every guest's screen follows.
- It cannot change while a round is being played; the host can switch again on the final screen, before the next game.
- The pair for the next round is picked as soon as the language changes, so the article names on screen always match the words around them.

### Scoring

```
score = clicks + factor × seconds
```

Lowest score wins. The host sets the factor ("points per second", 0.1 by default), the number of rounds and the time limit. A player who has not arrived when the time limit runs out is scored at the full time limit plus 10 points.

A player who joins while a round is already running starts on the same article as everyone else and gets whatever time is left. If they do not reach the target, that round simply does not score them — a late arrival never takes a DNF — and they are counted normally from the next round on.

## How it is built

Game9KWikiRace is a static site: plain HTML, CSS and JavaScript with no build step and no server of its own.

- **Rooms** use [PeerJS](https://peerjs.com/) (WebRTC). The host's tab holds the game state and sends it to every guest. PeerJS's free public broker is only used to introduce the browsers to each other.
- **The room outlives its host.** Every tab keeps a copy of the game, so when the host's tab closes or reloads, the player who joined first takes the room over with the round, the scores and the clock exactly as they were, and everyone else reconnects to them. A host's name can stay reserved for a while after the tab is gone, so the room also has backup names (`CODE_2`, `CODE_3`, up to `CODE_4`): whoever takes over uses the first free one, and everyone else joins by walking the names in order. The room code on screen never changes.
- **Articles** come from Wikipedia's public API (`action=parse`) and are rendered inside the page, so every link click can be counted. Only links to other articles are clickable.
- **The pool** of English start and target articles lives in [`pool.js`](pool.js); the Vietnamese one lives in [`pool.vi.js`](pool.vi.js). Add any exact article title to either (not a redirect or a disambiguation page). The Vietnamese list does not need to match the English one entry for entry: when a concept has no Vietnamese article, its title is simply left out.
- **Words** for both languages live in [`i18n.js`](i18n.js). Each screen asks for its copy with `t('key')`; a missing Vietnamese key falls back to English.

| File | What it holds |
| --- | --- |
| `index.html` | The screens |
| `styles.css` | All styling |
| `app.js` | Rooms, game rules, article rendering, results |
| `pool.js` | The English article pool |
| `pool.vi.js` | The Vietnamese article pool |
| `i18n.js` | Every word in English and Vietnamese, and the language switch |
| `qr.js` | The QR encoder and the scan panel behind every screen's QR button |
| `relay.js` | Where the TURN relay credentials come from (optional) |
| `api/turn.js` | A small serverless function that hands out those credentials |

### Joining by QR code

Every screen has a **QR code** button (home, waiting room, race, results and the final board). It opens a panel with the room's invite link as a QR code, so someone at the table can point a phone camera at the screen and join without typing a code. The code is drawn by [`qr.js`](qr.js), a small self-contained encoder (byte mode, error correction level L, versions 1–10 — plenty for any invite link), so the page keeps loading no libraries. A scanned link carries both the room code and the room's language, and the phone opens the game with the code already filled in.

### The host decides what the room may use

In the waiting room the host has two switches, and every player sees them:

- **Camera and microphone** — the room's own switch on top of each player's private choice. Off means no tab in the room can open a camera, and every camera that is already on is released at once.
- **Highlighting** — whether players may mark a passage in the article for each other.

A guest can read the switches but not move them, and a room that never touches them allows both.

**Four cameras at a time.** Media goes from every tab to every other tab, so each camera sends one copy of itself per person. Four is the limit that keeps a full room playable: the fifth press is told to wait for a free place (and the place frees the moment anyone turns their camera off).

### Highlighting a passage

During a round, select a passage in the article and press the pencil in the race bar. The whole room sees it picked out in the player's colour, with their name on it. Only a short description travels — which article, the words, and roughly how far into the page they were — so the mark lands even where Wikipedia rendered the page a little differently on two screens. A mark only appears on the article it was made on, and the host's list keeps the last sixty.

### Camera and microphone

Any player can turn on their camera and microphone while in a room: the buttons sit in the waiting room and in the race bar. It is **off by default** — the browser is only asked for the camera when the button is pressed, and a player who never presses it is never on screen.

Media goes straight from browser to browser, separately from the game's data channel: every tab calls every other tab, so two people seeing each other is one call each way. A face is drawn only for players whose camera is actually on, and turning the camera off stops the tracks (the browser's camera light goes out) and hangs every call up. Media needs the same network access as the game itself, so [a TURN relay](#when-the-network-is-strict-a-turn-relay) is what helps a strict office network see faces as well as take part.

### When the network is strict: a TURN relay

Connections go straight between browsers, which most home and mobile networks allow. A strict office or school network may not, and then players cannot reach each other at all. A TURN relay solves that by passing the connection through a server both sides can reach.

Game9KWikiRace ships with a public STUN server only, which is enough almost everywhere. To add a relay, point [`relay.js`](relay.js) at something that returns ICE servers:

```js
// relay.js
window.GAME9K_RELAY = { turnCredentialsUrl: '/api/turn' };
```

The endpoint must answer with an array in the browser's own shape, for example:

```json
[{ "urls": "turn:relay.example.com:3478", "username": "u", "credential": "c" }]
```

A missing or slow relay never blocks a join: the game asks once, waits at most 2.5 seconds, and carries on with STUN alone. `api/turn.js` is a ready-made endpoint for [Vercel](https://vercel.com/) backed by [Metered](https://www.metered.ca/)'s Open Relay; set `METERED_API_KEY` (and optionally `METERED_APP`) in the project's environment and deploy. With no key it answers with an empty list, so the site works unchanged. On GitHub Pages, where there is no serverless function, set `turnCredentialsUrl` to any other host that can produce the same JSON.

## Run it yourself

Serve the folder with any static file server and open it in a browser, for example:

```bash
npx serve .
```

To host your own copy, fork the repo and turn on GitHub Pages for the `main` branch.

## Good to know

- **Anyone may join at any time, including mid-round.** A late arrival starts on the same article as everyone else and gets their own full clock from the moment they walk in, so they are never handed a round that is nearly over. If they reach the target, that round scores them; if they do not, it simply does not count against them.
- **Late arrivals are labelled, not hidden.** A player whose name is followed by a small *joined late* (or *came in mid-round*, on the board of the round they walked into) arrived after the game had started. The label explains a smaller round count; it does not cost them anything, and a late arrival can still win.
- **The board is an average, not a total.** A player is ranked by their mean score per round, so someone who joined for two rounds and played them well outranks someone who was there for five and played them badly. Being early is not worth points; playing well is.
- If the host closes or reloads their tab, the room carries on: the next player in line takes it over and everyone reconnects, with the game where it was. Players who joined after the host left keep the same room code. If nobody is left the room is gone, as usual.
- Connections go directly between browsers. Some strict office or school networks block that; see [a TURN relay](#when-the-network-is-strict-a-turn-relay).
- Wikipedia limits bursts of requests from one network. The game waits and retries, but a big group on the same Wi-Fi may see slower article loads.
- The name is set on two lines — **Game9K** above **WikiRace** — so it fits a phone held upright instead of running off the side.
- Built for desktop. It works on a phone, but the articles are easier to read on a big screen.

## Credits and license

Code is released under the [MIT License](LICENSE).

Article text and images are loaded live from [Wikipedia](https://www.wikipedia.org/) and are available under the [Creative Commons Attribution-ShareAlike 4.0 License](https://creativecommons.org/licenses/by-sa/4.0/). Game9KWikiRace is not affiliated with Wikipedia or the Wikimedia Foundation.

Fonts are [Fredoka](https://fonts.google.com/specimen/Fredoka) and [Lilita One](https://fonts.google.com/specimen/Lilita+One), both under the SIL Open Font License. Vietnamese lettering uses [Baloo 2](https://fonts.google.com/specimen/Baloo+2), which has the Vietnamese glyphs and the same round, chunky look; it is under the SIL Open Font License too.

## Tests

`test/` holds the suites. They drive the real page in jsdom against a fake PeerJS signalling network — real code, real messages, no browser or server needed:

```bash
cd test && npm install && npm test
```

| suite | what it holds down |
| --- | --- |
| test.js | creating and joining a room, a round raced and scored, the board, play again |
| test2.js | names, codes, the language belonging to the host, settings, invites |
| test3.js | the room outliving its host: the next player takes over, twice in a row |
| test4.js | every file exists, scripts load in order, every id and every word is there |
| test5.js | the article: what is stripped, what is clickable, what a click counts |
| test6.js | the QR encoder's structure, and the dialog's link agreeing with the copy button |
| test7.js | a crashed host still holding the first name; the room moving to a backup name |
| test8.js | camera and microphone, the four-camera rule, the host's switches, highlighting, handover with faces on |
| test9.js | joining mid-round: the same article, their own clock, scored if they arrive, no did-not-finish when they do not, the "joined late" label on both boards, and a final board ordered by average |
