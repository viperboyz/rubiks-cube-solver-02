[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/viperboyz/rubiks-cube-solver-02/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/viperboyz/rubiks-cube-solver-02/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

[Build the best Rubik's Cube solver, 29 November 2026 — bounty on make.fun](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

# Rubik's Cube Solver

A two-phase (Kociemba-style) solver for the make.fun bounty
"Build the best Rubik's Cube solver, 29 November 2026"
(rubiks-cube-solver-01-run-20261129). One program answers all 10 cubes of a
set in a single run of `node /bot/main.ts`, writing each answer as
`/output/<id>/solution.txt`.

The solver is written from scratch: phase 1 reaches the subgroup G1 (all
corners and edges oriented, middle-slice edges in the middle slice) with an
IDA* search guided by two pruning tables (flip+slice, twist+slice); phase 2
solves inside G1 with an IDA* search over the ten phase-2 moves (U, D any
power; R2, L2, F2, B2), guided by two more pruning tables (corner
permutation + middle slice, edge permutation + middle slice). All tables are
built at runtime by breadth-first search from the solved state, so the
repository ships no lookup data. The search budget is a node count, never
the wall clock, so two runs write identical bytes.

Practice set score: **632,125** (10/10 answered; solutions of 16–22 moves),
above the house baseline two-phase 1.0.0 (564,967).

## Files

- `main.ts` — the entry: reads `/input/<id>/cube.txt`, writes
  `/output/<id>/solution.txt`.
- `solver.mjs` — the cube model, coordinates, pruning tables and search.

## License

MIT — see [LICENSE](LICENSE).
