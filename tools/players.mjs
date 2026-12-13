// Simulated players for calibration. They use the same brain as the levels (ai.js), with
// profiles meant to play like the people this app is for. They are stand-ins: watch real
// children play and tune these, then run `npm run calibrate` again.
//
//   kid5   a five-year-old beginner: knows the aim is five in a row and mostly builds its own
//          line; spots its own five most of the time, blocks a four about a third of the time,
//          rarely an open three, and often puts a stone somewhere random.
//   kid8   an eight-year-old beginner to intermediate: nearly always takes a five, blocks most
//          fours and about half the open threes, builds threes on purpose, and sometimes sets
//          up a four-three.
//   adult  an adult intermediate: never misses a five or a four, blocks most open threes, looks
//          for double threats and short chains of fours, and checks a few moves for a losing
//          reply. Not a gomoku expert: no opening theory, no long threat sequences.

export const PLAYERS = {
  kid5: { win: 0.75, block4: 0.35, block3: 0.08, attack: 0.55, combo: 0.05, comboDef: 0, blunder: 0.25, defense: 0.3, noise: 1.2, openingSpread: 2 },
  kid8: { win: 0.95, block4: 0.8, block3: 0.45, attack: 0.8, combo: 0.3, comboDef: 0.05, blunder: 0.08, defense: 0.7, noise: 0.8, openingSpread: 1 },
  adult: { win: 1, block4: 0.99, block3: 0.85, attack: 0.95, combo: 0.75, comboDef: 0.45, blunder: 0.02, defense: 1, noise: 0.5, vcf: 3, safety: 3 },
};
