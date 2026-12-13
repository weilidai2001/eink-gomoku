# E-ink Gomoku

Gomoku (five in a row, 五子棋 wǔzǐqí) made for a black-and-white e-ink tablet (Boox Note Air 2) and
playable in any browser. Three ways to play: two players on one device, one on the tablet and one
on a laptop over the internet, or against ten computer levels pitched from a five-year-old
beginner up to an adult intermediate player. Static files, no build step, no dependencies, no
server of its own.

**Play:** https://weilidai2001.github.io/eink-gomoku/

## Rules

Black goes first; players take turns putting one stone where the lines cross. Five or more in a row
(across, down or slanting) wins; a full board is a draw. This is freestyle gomoku, the casual game
played in China and Japan, so six in a row also wins. Boards of 9 × 9 (quick, good for little
ones), 13 × 13 or 15 × 15 (the usual).

## Play the computer

| Level | Name | Plays like |
|---|---|---|
| 1 | Sleepy Panda | Puts stones down almost anywhere and hardly ever blocks you |
| 2 | Little Turtle | Builds short lines, slowly; usually forgets to block |
| 3 | Bouncy Bunny | Makes lines of three and sometimes blocks a four |
| 4 | Curious Kitten | Blocks most of your fours; watch out for its threes |
| 5 | Clever Fox | Blocks fours and some threes, makes open threes of its own |
| 6 | Wise Owl | Hardly ever misses a four and blocks most open threes |
| 7 | Swift Crane | Sets up double threats: a four and a three at once |
| 8 | Brave Tiger | Looks for a chain of fours that wins, and checks your best reply |
| 9 | Mighty Bear | Careful and quick to attack; still misses a threat now and then |
| 10 | Jade Dragon | Plays like a good adult club player: strong, but not perfect |

You choose Black (you go first, which is a real advantage in gomoku) or White. Each level keeps
your wins; after two wins in a row (or three in all) the next level is suggested, and after three
losses in a row an easier one is offered. Undo takes back your stone and the computer's reply.

**Helpers** (Menu, on by default): a double ring where you can make five, a dashed ring where the
other side can, and (optionally) small double rings where you can make an open four and thin
rings at the ends of the other side's open three. **Hint** rings a good
point, using the full-strength engine. **Replay** takes the last stone off for a moment and puts it
back, so a move is easy to spot on e-ink.

### How the levels think

A real engine is easy to write and no fun for a child: freestyle gomoku is a win for the first
player, and a program that reads chains of threats finds wins no person sees. So, as in
[Chess Friends](https://github.com/weilidai2001/eink-chess-friends), each level is a configurable
player rather than a weakened engine ([js/levels.js](js/levels.js) holds them as data;
[js/ai.js](js/ai.js) is the brain):

- **Shapes.** Every empty point is rated by what a stone there would make in each direction, for
  each side: five, open four, four, open three, three, open two. A table of all 6561 ways the eight
  neighbours along a line can look makes that a handful of look-ups per point.
- **Perception.** Each move a level *notices* its own five, your four, your open three, its own
  and your double threats only with the chances in its profile. What it does not notice does not
  count, so a beginner level really does miss your four, the way a child does.
- **Slips and noise:** now and then a stone near the others at random, and some randomness in every
  rating.
- **Reading**, from level 8: a hunt for a chain of fours that wins (VCF), and a check of its best
  few moves for a winning reply. Level 10 reads only four fours deep and still misses some threes.

All of it runs in a Web Worker (or on the main thread in browsers that cannot), with seeded
randomness so games replay exactly in tests. The slowest move takes a few tens of milliseconds on a
laptop.

### Calibration

`npm run calibrate` plays simulated players against every level ([tools/players.mjs](tools/players.mjs)):
*kid5* knows the aim, builds its own line, takes its five 75% of the time, blocks a four 35% of
the time and an open three 8%; *kid8* takes its five 95%, blocks 80% of fours and 45% of open
threes, and builds threes on purpose; *adult* never misses a five or a four, blocks 85% of open
threes, looks for double threats and short chains of fours. Score (win 1, draw ½), 15 × 15,
colours alternating, three seeds of 60 games:

| | L1 | L2 | L3 | L4 | L5 | L6 | L7 | L8 | L9 | L10 |
|---|---|---|---|---|---|---|---|---|---|---|
| kid5 | 88% | 78% | 61% | 39% | 22% | 13% | 4% | 1% | 0% | 0% |
| kid8 | 99% | 99% | 98% | 86% | 78% | 49% | 29% | 13% | 9% | 7% |
| adult | 100% | 100% | 100% | 100% | 99% | 94% | 82% | 67% | 58% | 50% |

So a five-year-old starts at levels 1–3, an eight-year-old has a fair game around levels 5–7, and
level 10 is an even match for an adult intermediate player. Each level beats the one below
59–75% of the time, and the full-strength engine behind Hint beats level 10 90% of the time.
The 9 × 9 board gives much the same numbers. These players are stand-ins: watch your children play
and tune the profiles in `js/levels.js`.

## Two devices

1. On one device tap **New → Host an online game**, pick your colour and board, and read out the
   four-digit room code.
2. On the other device tap **New → Join an online game** and enter the code (keypad or keyboard).
   A link with `?join=1234` joins straight away.

Both devices meet through public MQTT relays over secure WebSockets, the same approach as
[E-ink Chess](https://github.com/weilidai2001/eink-chess): lost or repeated messages, the tablet
sleeping, and page reloads all recover. Each device plays only its own colour, can undo its own
last stone until the other player replies, can resign, and can ask for a rematch (colours swap;
both must agree). Leaving the room brings back the game that was on the device before.

## Made for e-ink

- Pure black and white: black stones, white stones with a heavy rim, no shading or animation.
- Only the points that change are redrawn; the board lines are one drawing made once.
- The side to play has a doubled frame and a black "your turn" chip; the last stone has a small
  square in its middle; the winning five gets a line through it, and the result box moves to the
  half of the screen away from that line.
- **Two taps** (Menu): the first shows a dashed stone, the second puts it there, for fingers that
  miss on a dense board. **Numbers on stones** shows the order of play.
- **Face to face** (two players on one tablet): White's name turns round for a tablet lying flat.
- **Menu → Clear ghosting** flashes the panel black then white.
- Every game is saved on every move; the app works offline after the first visit.

## On a Boox

Open the link in the browser, then use the browser menu's **Add to Home screen** to get a
full-screen app (and a bigger board). The Normal or HD refresh mode in the E-Ink Center shows the
thin grid lines best.

## Development

```bash
npm test          # rules, shapes and the brain, and online games over a lossy relay (Node 18+)
npm run calibrate # simulated players against every level (a few seconds)
npm start         # serves on http://localhost:8644
```

To play both sides of an online game on one computer, open the second tab with `?seat=b` so the
two keep separate saved games, e.g. `http://localhost:8644/?seat=b&join=1234`.

| File | What it does |
|---|---|
| `js/rules.js` | Board, turns, five in a row, point names |
| `js/ai.js` | Shapes, the levels' brain, chains of fours, the helpers' threats |
| `js/levels.js` | The ten levels as data, and the hint's profile |
| `js/brain.js`, `js/ai-worker.js` | Thinking in a Web Worker, with a main-thread fallback |
| `js/match.js` | One online game as plain data: who may play, undo, rematch, merging the other device's state |
| `js/session.js`, `js/net.js`, `js/mqtt.js` | Keeping two devices in step over public MQTT relays (from E-ink Chess) |
| `js/app.js` | Board, screens, taps, layout |
| `tools/` | Calibration: simulated players and the level table |

[docs/design.md](docs/design.md) explains the design choices. For older e-reader WebViews, code
avoids optional chaining and class fields, and CSS avoids `inset`, `aspect-ratio` and
`min()/max()` in new rules. When you change a file the app caches, bump `CACHE` in `sw.js` so
installed copies update.

## License

MIT
