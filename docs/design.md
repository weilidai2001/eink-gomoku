# Design notes (December 2026)

Goal: gomoku for a black-and-white e-ink tablet (Boox Note Air 2, 10.3" Carta, 1404 × 1872 at
227 dpi; its browser lays pages out about 702 px wide), opened from a URL, for three kinds of game:
two people on one tablet, the tablet against a laptop, and a child against the computer. The two
children it is built for are a five-year-old beginner and an eight-year-old beginner to
intermediate; the computer's hardest level should still be beatable by an adult who plays now and
then.

## The board on e-ink

- **Stones where the lines cross**, as in China and Japan, not in squares. On a 15 × 15 board in
  portrait that leaves about 42 px (9 mm) between points, enough for a finger; 9 × 9 gives about
  70 px for small hands.
- **Black stones solid, white stones with a heavy rim.** No gradients or shadows: grey dithers
  on a Carta panel and ghosts after the next repaint.
- **The board is drawn once** as one SVG (lines, star points, coordinates on all four sides, so it
  reads the same from either end of a table). Each point is an element on top that only changes
  when its stone or mark does, so a move repaints two or three small areas.
- **Marks that survive e-ink**: the last stone gets a small square of the other colour; empty
  points get rings of different styles (double: you can make five; heavy dashed: they can; thin
  dashed: the ends of their open three; small double: your open four; heavy solid with a dot: the hint; a dashed or hatched
  stone: waiting for its second tap). No colour, no animation.
- **The side to play** is shown by a doubled frame and a black chip saying "your turn". Inverting
  the whole bar, as E-ink Chess does, made a black stone on a black bar read as a white one.
- **Replay** removes the last stone for 0.7 s and puts it back: on e-ink a new stone appears with
  nothing moving to catch the eye, and a child often misses where the computer played.
- **Two taps** is an option, not the default: it halves the speed of play, but on a dense 15 × 15
  board a finger often lands one point off, and in gomoku a stone in the wrong place can lose.

## The computer levels

Gomoku is unlike chess in one way that matters here: a modest search already plays far better than
most people, because the game is decided by threats (fours, open threes, and double threats that
cannot both be blocked), and a program can check every one. The opposite problem from chess: not
"how strong can it get" but "how do we make it play like a child, and stop at a decent adult".

So the levels are not depth-limited engines. Each is a profile of what a player *notices* each move:
its own five, the other side's four, the other side's open three, its own double threats, the
other side's double-threat points, its own building moves. A point's rating only includes what was
noticed. Below that sit two levers that change how human the mistakes look: a chance of a stone at
random near the others, and noise in every rating. Reading ahead (a hunt for chains of fours, and a
one-reply safety check of the best few moves) starts at level 8 and stays shallow at level 10.

The profiles were set by playing simulated players against every level (`npm run calibrate`) and
moving the numbers until the steps were even and the end points were where we wanted them: the
five-year-old wins most games at level 1 and about four in ten at level 4; the eight-year-old has
an even game around level 6; the adult wins half at level 10. Each level beats the one below
59–75% of the time. The simulated players use the same brain with their own profiles, so they are
only as good as the guesses in them; real games should be the final judge.

Choices along the way:

- **Freestyle rules** (six in a row also wins, no restrictions on Black). Renju's forbidden moves
  for Black are hard to explain to a five-year-old and do not matter at this level of play. The
  child can take Black to get the first-move advantage.
- **A reward ladder rather than an adaptive opponent.** Chess Friends shifts a hidden handicap after
  each game. Gomoku games are short (15–30 moves), so instead each level keeps the child's wins,
  suggests the next level after two wins in a row (or three in all), and offers an easier one after
  three losses in a row. The child can see the ladder and choose.
- **Hints and helpers use the full engine**, not the level's eyes: a hint that is sometimes wrong
  would teach the wrong thing.

## Two devices

The networking, session and saving come from E-ink Chess unchanged: a four-digit room code,
public MQTT relays over secure WebSockets (one of them on port 443), and whole-state sync with
revision numbers, so lost or repeated messages and reloads recover. What is specific to gomoku:
the host picks the board size as well as the colours; there are no draw offers (a full board is a
draw, and games are short); and each device checks the other's stones against the rules before
taking them.
