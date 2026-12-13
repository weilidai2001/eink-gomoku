// The ten computer players as data. ai.js reads these profiles; tune a level here without
// touching the brain. `npm run calibrate` plays simulated children and an adult against each
// one (see tools/players.mjs), which is how the numbers below were set.
//
// Chances are per move: the chance of noticing that kind of thing this move.
//   win       own five to make            block4   the other side's four (stop the five)
//   block3    the other side's open three  attack   own fours and threes to build
//   combo     own double threats (open four, four-three, three-three)
//   comboDef  the other side's double-threat points
// and
//   blunder   chance of a move at random near the stones, ignoring everything but a five
//   defense   how much the ordinary blocking value counts (1 = as much as building)
//   noise     spread of the random factor on every rating (0 = always its best guess)
//   vcf       how many fours long a winning chain of fours it looks for (0 = none)
//   safety    how many of its best moves it checks for a winning reply (0 = none)
//   oppVcf    how many fours long a chain it looks for on the other side after its move
//   openingSpread  how far from the centre its first stone may land (the youngest levels wander)

export const LEVELS = [
  {
    level: 1,
    name: 'Sleepy Panda',
    blurb: 'Puts stones down almost anywhere and hardly ever blocks you.',
    profile: { win: 0.3, block4: 0.12, block3: 0, attack: 0.15, combo: 0, comboDef: 0, blunder: 0.55, defense: 0.2, noise: 1.6, openingSpread: 2 },
  },
  {
    level: 2,
    name: 'Little Turtle',
    blurb: 'Builds short lines, slowly. Usually forgets to block.',
    profile: { win: 0.5, block4: 0.25, block3: 0.03, attack: 0.3, combo: 0.03, comboDef: 0, blunder: 0.42, defense: 0.3, noise: 1.4, openingSpread: 2 },
  },
  {
    level: 3,
    name: 'Bouncy Bunny',
    blurb: 'Makes lines of three and sometimes blocks a four.',
    profile: { win: 0.6, block4: 0.28, block3: 0.1, attack: 0.4, combo: 0.06, comboDef: 0, blunder: 0.36, defense: 0.4, noise: 1.2, openingSpread: 1 },
  },
  {
    level: 4,
    name: 'Curious Kitten',
    blurb: 'Blocks most of your fours. Watch out for its threes.',
    profile: { win: 0.85, block4: 0.45, block3: 0.2, attack: 0.45, combo: 0.1, comboDef: 0, blunder: 0.25, defense: 0.55, noise: 1.0, openingSpread: 1 },
  },
  {
    level: 5,
    name: 'Clever Fox',
    blurb: 'Blocks fours and some threes, and makes open threes of its own.',
    profile: { win: 0.95, block4: 0.6, block3: 0.32, attack: 0.62, combo: 0.2, comboDef: 0.05, blunder: 0.17, defense: 0.7, noise: 0.85 },
  },
  {
    level: 6,
    name: 'Wise Owl',
    blurb: 'Hardly ever misses a four and blocks most open threes.',
    profile: { win: 1, block4: 0.76, block3: 0.4, attack: 0.75, combo: 0.3, comboDef: 0.15, blunder: 0.12, defense: 0.85, noise: 0.7 },
  },
  {
    level: 7,
    name: 'Swift Crane',
    blurb: 'Sets up double threats: a four and a three at once.',
    profile: { win: 1, block4: 0.88, block3: 0.58, attack: 0.85, combo: 0.5, comboDef: 0.3, blunder: 0.07, defense: 0.9, noise: 0.55, vcf: 0 },
  },
  {
    level: 8,
    name: 'Brave Tiger',
    blurb: 'Looks for a chain of fours that wins, and checks your best reply.',
    profile: { win: 1, block4: 0.95, block3: 0.7, attack: 0.92, combo: 0.62, comboDef: 0.4, blunder: 0.05, defense: 1, noise: 0.5, vcf: 2, safety: 2 },
  },
  {
    level: 9,
    name: 'Mighty Bear',
    blurb: 'Careful and quick to attack. Still misses a threat now and then.',
    profile: { win: 1, block4: 0.99, block3: 0.78, attack: 0.96, combo: 0.72, comboDef: 0.42, blunder: 0.035, defense: 1, noise: 0.45, vcf: 3, safety: 2 },
  },
  {
    level: 10,
    name: 'Jade Dragon',
    blurb: 'Plays like a good adult club player: strong, but not perfect.',
    profile: { win: 1, block4: 1, block3: 0.84, attack: 1, combo: 0.8, comboDef: 0.5, blunder: 0.03, defense: 1, noise: 0.45, vcf: 4, safety: 3 },
  },
];

/** The Hint button: the top level's eye with no noise and no slips. */
export const HINT_PROFILE = { win: 1, block4: 1, block3: 1, attack: 1, combo: 1, comboDef: 1, blunder: 0, defense: 1, noise: 0, vcf: 5, safety: 6, oppVcf: 3 };

export function levelInfo(level) {
  return LEVELS.find((l) => l.level === level) || LEVELS[0];
}

export function profileFor(level) {
  return levelInfo(level).profile;
}
