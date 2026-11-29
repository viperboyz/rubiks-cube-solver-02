// Rubik's Cube solver entry: Node 22 runs `node /bot/main.ts`.
// Reads /input/<id>/cube.txt for each instance, writes the solution as
// /output/<id>/solution.txt. The search budget is a node count, never the
// wall clock, so two runs write identical bytes.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moveName, solveCube } from './solver.mjs';

// Nodes per cube. Ten cubes share one 60-second wall in the sandbox; the
// count below keeps a full run far inside it while still finding short
// two-phase solutions.
const NODE_BUDGET_PER_CUBE = 8000000;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8');
  const solved = solveCube(facelets, NODE_BUDGET_PER_CUBE);
  if (solved === null) throw new Error(`${id}: no solution found within the node budget`);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), solved.moves.map(moveName).join(' ') + '\n');
}
