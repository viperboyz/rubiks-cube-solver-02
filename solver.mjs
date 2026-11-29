// Rubik's Cube solver, written from scratch for rubiks-cube-solver-01-run-20261129.
//
// Approach: Herbert Kociemba's two-phase algorithm, implemented from the
// algorithm's published description (not from any existing solver):
//   Phase 1: reach the subgroup G1 (all corners/edges oriented, the four
//     middle-slice edges in the middle slice) with an IDA* search guided by
//     two pruning tables (flip+slice, twist+slice).
//   Phase 2: solve inside G1 with an IDA* search over the ten phase-2 moves
//     (U, D any power; R2, L2, F2, B2), guided by two pruning tables
//     (corner-perm+middle, edge-perm+middle).
// All tables are built at runtime by breadth-first search from the solved
// state, so the repository ships no lookup data. The search budget is a node
// count, never the wall clock, so two runs write identical bytes.
//
// Cube model: cubie representation (corner/edge permutation + orientation).
// The six quarter-turn face permutations below are the cube's geometry: the
// standard cubie tables for the 3x3x3 (faces U, R, F, D, L, B; corners URF,
// UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF, DL, DB,
// FR, FL, BL, BR). A move is face*3 + power (0 quarter, 1 half, 2 counter).

// ---- cube geometry -------------------------------------------------------
const BASIC = [
  // U
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const FACES = 'URFDLB';
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Facelet layout (Kociemba order, faces U, R, F, D, L, B, nine facelets each).
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** A cube from a 54-letter facelet string, or null when it names no cube. */
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j); cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j); ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// ---- combinatorics -------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const C = [];
for (let n = 0; n <= 12; n++) {
  C[n] = [];
  for (let k = 0; k <= 12; k++) C[n][k] = (k > n) ? 0 : (k === 0 || k === n) ? 1 : C[n - 1][k - 1] + C[n - 1][k];
}

/** Lehmer rank of a permutation array of 0..n-1. */
function permRank(a, n) {
  let r = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
/** Permutation of 0..n-1 with Lehmer rank r (writes into a). */
function permUnrank(r, n, a) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const idx = (r / f) | 0;
    r -= idx * f;
    a[i] = avail.splice(idx, 1)[0];
  }
  return a;
}

// ---- coordinates ---------------------------------------------------------
// twist: sum co[i]*3^i, i=0..6 (co[7] is forced by the sum being 0 mod 3).
// flip:  sum eo[i]*2^i, i=0..10 (eo[11] is forced by the sum being even).
// slice: colex rank of the four slots holding a middle edge (FR, FL, BL, BR),
// counted from the opposite end so the solved cube has slice 0.
// cperm: Lehmer rank of cp. eperm: Lehmer rank of ep[0..7] (the U/D edges).
// mperm: Lehmer rank of ep[8..11] minus 8 (the middle edges).
function twistOf(c) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + c.co[i]; return t; }
function flipOf(c) { let t = 0; for (let i = 10; i >= 0; i--) t = t * 2 + c.eo[i]; return t; }
function sliceOf(c) {
  const p = [];
  for (let s = 0; s < 12; s++) if (c.ep[s] >= 8) p.push(11 - s);
  p.sort((a, b) => a - b);
  return C[p[0]][1] + C[p[1]][2] + C[p[2]][3] + C[p[3]][4];
}
function cpermOf(c) { return permRank(c.cp, 8); }
function epermOf(c) { return permRank(c.ep.slice(0, 8), 8); }
function mpermOf(c) { return permRank([c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8], 4); }

// One quarter turn of `face` applied to a single coordinate array, in place.
function turnCo(co, face) {
  const b = BASIC[face], n = new Array(8);
  for (let to = 0; to < 8; to++) n[to] = (co[b.cp[to]] + b.co[to]) % 3;
  for (let i = 0; i < 8; i++) co[i] = n[i];
}
function turnEo(eo, face) {
  const b = BASIC[face], n = new Array(12);
  for (let to = 0; to < 12; to++) n[to] = (eo[b.ep[to]] + b.eo[to]) % 2;
  for (let i = 0; i < 12; i++) eo[i] = n[i];
}
function turnEp(ep, face) {
  const b = BASIC[face], n = new Array(12);
  for (let to = 0; to < 12; to++) n[to] = ep[b.ep[to]];
  for (let i = 0; i < 12; i++) ep[i] = n[i];
}
function turnCp(cp, face) {
  const b = BASIC[face], n = new Array(8);
  for (let to = 0; to < 8; to++) n[to] = cp[b.cp[to]];
  for (let i = 0; i < 8; i++) cp[i] = n[i];
}

// ---- move tables (built once, by applying each move to each coordinate) ---
const P2 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2
let twistMove, flipMove, sliceMove;
let cpermMove, epermMove, mpermMove;       // phase-2 moves only (10)
let cpermMove18; // all 18 moves (phase-1 corner tracking)
let pruneFS, pruneTS, pruneCS, pruneES;

function buildMoveTables() {
  twistMove = new Int16Array(2187 * 18);
  flipMove = new Int16Array(2048 * 18);
  sliceMove = new Int16Array(495 * 18);
  cpermMove = new Int32Array(40320 * 10);
  epermMove = new Int32Array(40320 * 10);
  mpermMove = new Int16Array(24 * 10);
  cpermMove18 = new Int32Array(40320 * 18);
  const co = new Array(8), eo = new Array(12), ep = new Array(12), cp = new Array(8);

  // twist
  for (let v = 0; v < 2187; v++) {
    let r = v, sum = 0;
    for (let i = 0; i < 7; i++) { co[i] = r % 3; sum += co[i]; r = (r / 3) | 0; }
    co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const save = co.slice();
      const times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnCo(co, (m / 3) | 0);
      twistMove[v * 18 + m] = twistOf({ co });
      for (let i = 0; i < 8; i++) co[i] = save[i];
    }
  }
  // flip
  for (let v = 0; v < 2048; v++) {
    let r = v, sum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = r % 2; sum += eo[i]; r = (r / 2) | 0; }
    eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) {
      const save = eo.slice();
      const times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnEo(eo, (m / 3) | 0);
      flipMove[v * 18 + m] = flipOf({ eo });
      for (let i = 0; i < 12; i++) eo[i] = save[i];
    }
  }
  // slice
  for (let v = 0; v < 495; v++) {
    let r = v;
    const p = [];
    for (let k = 4; k >= 1; k--) {
      let n = k - 1;
      while (C[n + 1][k] <= r) n++;
      p.push(n); r -= C[n][k];
    }
    p.reverse();
    // p holds the mirrored positions (11 - slot); the real slots are 11 - p.
    let mi = 0, ui = 0;
    for (let s = 0; s < 12; s++) ep[s] = p.includes(11 - s) ? 8 + (mi++) : (ui++);
    for (let m = 0; m < 18; m++) {
      const save = ep.slice();
      const times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnEp(ep, (m / 3) | 0);
      sliceMove[v * 18 + m] = sliceOf({ ep });
      for (let i = 0; i < 12; i++) ep[i] = save[i];
    }
  }
  // corner permutation, all 18 moves and the 10 phase-2 moves
  for (let v = 0; v < 40320; v++) {
    permUnrank(v, 8, cp);
    for (let m = 0; m < 18; m++) {
      const save = cp.slice();
      const times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnCp(cp, (m / 3) | 0);
      cpermMove18[v * 18 + m] = cpermOf({ cp });
      for (let i = 0; i < 8; i++) cp[i] = save[i];
    }
    for (let pi = 0; pi < 10; pi++) {
      const save = cp.slice();
      const m = P2[pi], times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnCp(cp, (m / 3) | 0);
      cpermMove[v * 10 + pi] = cpermOf({ cp });
      for (let i = 0; i < 8; i++) cp[i] = save[i];
    }
  }
  // U/D edge permutation (ep[0..7]) and middle-edge permutation (ep[8..11])
  for (let v = 0; v < 40320; v++) {
    permUnrank(v, 8, ep);
    for (let i = 8; i < 12; i++) ep[i] = i;
    for (let pi = 0; pi < 10; pi++) {
      const save = ep.slice();
      const m = P2[pi], times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnEp(ep, (m / 3) | 0);
      epermMove[v * 10 + pi] = epermOf({ ep });
      for (let i = 0; i < 12; i++) ep[i] = save[i];
    }
  }
  for (let v = 0; v < 24; v++) {
    const mid = permUnrank(v, 4, new Array(4));
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + mid[i];
    for (let pi = 0; pi < 10; pi++) {
      const save = ep.slice();
      const m = P2[pi], times = (m % 3) + 1;
      for (let k = 0; k < times; k++) turnEp(ep, (m / 3) | 0);
      mpermMove[v * 10 + pi] = mpermOf({ ep });
      for (let i = 0; i < 12; i++) ep[i] = save[i];
    }
  }
}

// ---- pruning tables (BFS from solved, depths as signed bytes) -------------
// nextState(s, mi): state reached from state s by move index mi (mi is the
// move number for phase 1, the index into P2 for phase 2).
function bfsPrune(size, nextState, moveCount) {
  const prune = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  prune[0] = 0;
  let head = 0, tail = 1;
  queue[0] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = prune[s];
    for (let mi = 0; mi < moveCount; mi++) {
      const ns = nextState(s, mi);
      if (prune[ns] < 0) { prune[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return prune;
}

function buildPruneTables() {
  pruneFS = bfsPrune(2048 * 495, (s, m) =>
    flipMove[((s / 495) | 0) * 18 + m] * 495 + sliceMove[(s % 495) * 18 + m], 18);
  pruneTS = bfsPrune(2187 * 495, (s, m) =>
    twistMove[((s / 495) | 0) * 18 + m] * 495 + sliceMove[(s % 495) * 18 + m], 18);
  pruneCS = bfsPrune(40320 * 24, (s, pi) =>
    cpermMove[((s / 24) | 0) * 10 + pi] * 24 + mpermMove[(s % 24) * 10 + pi], 10);
  pruneES = bfsPrune(40320 * 24, (s, pi) =>
    epermMove[((s / 24) | 0) * 10 + pi] * 24 + mpermMove[(s % 24) * 10 + pi], 10);
}

// ---- search ----------------------------------------------------------------
const ABORT = { abort: true };
let nodes = 0;
let nodeLimit = 0;
let solvedD2 = 0;
const path1 = new Array(24);
const path2 = new Array(24);

// Face-order pruning: never the same face twice running, and never an
// opposite face right after its partner in U-D, R-L, F-B order (the two
// orders name the same cube state, so one of them is enough).
function faceBlocked(face, prevFace) {
  return prevFace >= 0 && (face === prevFace || (face === (prevFace ^ 3) && prevFace < face));
}

// The UD-edge and middle-edge coordinates only make sense inside G1, so they
// are computed at a G1 leaf by replaying the phase-1 moves on the starting
// edge permutation (kept in epStart); the corner permutation is tracked
// through phase 1 directly (corners always permute among themselves).
let epStart = null;
const LEAFCAP = { leafcap: true };

function dfs2(depth, maxDepth, cp, ep, md, prevFace) {
  if (++nodes > nodeLimit) throw ABORT;
  if (depth === maxDepth) return cp === 0 && ep === 0 && md === 0;
  const rem = maxDepth - depth;
  if (Math.max(pruneCS[cp * 24 + md], pruneES[ep * 24 + md]) > rem) return false;
  for (let pi = 0; pi < 10; pi++) {
    const m = P2[pi];
    const face = (m / 3) | 0;
    if (faceBlocked(face, prevFace)) continue;
    const ncp = cpermMove[cp * 10 + pi];
    const nep = epermMove[ep * 10 + pi];
    const nmd = mpermMove[md * 10 + pi];
    if (Math.max(pruneCS[ncp * 24 + nmd], pruneES[nep * 24 + nmd]) > rem - 1) continue;
    path2[depth] = m;
    if (dfs2(depth + 1, maxDepth, ncp, nep, nmd, face)) return true;
  }
  return false;
}

// Phase-1 DFS to exactly maxDepth; at each G1 leaf, onLeaf(cp, prevFace) runs
// (true stops the whole enumeration).
let enumLeaves = 0;
let enumLeafCap = 0;
function dfs1Enum(depth, maxDepth, tw, fl, sl, cp, prevFace, onLeaf) {
  if (++nodes > nodeLimit) throw ABORT;
  if (depth === maxDepth) {
    if (tw !== 0 || fl !== 0 || sl !== 0) return false;
    if (++enumLeaves > enumLeafCap) throw LEAFCAP;
    return onLeaf(cp, prevFace);
  }
  const rem = maxDepth - depth;
  if (Math.max(pruneFS[fl * 495 + sl], pruneTS[tw * 495 + sl]) > rem) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (faceBlocked(face, prevFace)) continue;
    const ntw = twistMove[tw * 18 + m];
    const nfl = flipMove[fl * 18 + m];
    const nsl = sliceMove[sl * 18 + m];
    if (Math.max(pruneFS[nfl * 495 + nsl], pruneTS[ntw * 495 + nsl]) > rem - 1) continue;
    path1[depth] = m;
    if (dfs1Enum(depth + 1, maxDepth, ntw, nfl, nsl, cpermMove18[cp * 18 + m], face, onLeaf)) return true;
  }
  return false;
}

let globalLimit = 0;

// Try one G1 leaf's phase 2, capped at leafCap nodes. Returns the phase-2
// length found, or -1. A leaf-cap abort just skips the leaf; a global-budget
// abort is rethrown.
function tryLeaf(cp, d1, prevFace, maxD2, leafCap) {
  const ep = epStart.slice();
  for (let i = 0; i < d1; i++) {
    const m = path1[i], times = (m % 3) + 1;
    for (let k = 0; k < times; k++) turnEp(ep, (m / 3) | 0);
  }
  const epC = epermOf({ ep }), mdC = mpermOf({ ep });
  const h2 = Math.max(pruneCS[cp * 24 + mdC], pruneES[epC * 24 + mdC]);
  if (h2 > maxD2) return -1;
  const savedLimit = nodeLimit;
  nodeLimit = Math.min(globalLimit, nodes + leafCap);
  let foundDd = -1;
  try {
    for (let dd = h2; dd <= maxD2; dd++) {
      if (dfs2(0, dd, cp, epC, mdC, prevFace)) { foundDd = dd; break; }
    }
  } catch (e) {
    if (e !== ABORT) throw e;
    if (nodes >= globalLimit) throw e;
    foundDd = -1;
  } finally {
    nodeLimit = savedLimit;
  }
  if (foundDd >= 0) solvedD2 = foundDd;
  return foundDd;
}

let tablesReady = false;
export function initTables() {
  if (tablesReady) return;
  buildMoveTables();
  buildPruneTables();
  tablesReady = true;
}

/** Solve one cube (facelet string). Returns {moves, length, nodesUsed} or null. */
export function solveCube(facelets, budget) {
  initTables();
  const cube = cubeFromFacelets(facelets.trim());
  if (cube === null) return null;
  const tw0 = twistOf(cube), fl0 = flipOf(cube), sl0 = sliceOf(cube);
  const cp0 = cpermOf(cube);
  const h1 = Math.max(pruneFS[fl0 * 495 + sl0], pruneTS[tw0 * 495 + sl0]);
  nodes = 0;
  globalLimit = budget;
  nodeLimit = budget;
  epStart = cube.ep;
  let best = null, bestLen = Infinity;
  try {
    for (let d1 = h1; d1 <= 12; d1++) {
      if (best !== null && d1 >= bestLen) break;
      if (nodes >= globalLimit) break;
      enumLeaves = 0;
      enumLeafCap = 6000;
      const savedLimit = nodeLimit;
      nodeLimit = Math.min(globalLimit, nodes + 3000000);
      try {
        dfs1Enum(0, d1, tw0, fl0, sl0, cp0, -1, (cp, prevFace) => {
          const maxD2 = best === null ? Math.min(18, 22 - d1) : bestLen - d1 - 1;
          if (maxD2 < 0) return false;
          const dd = tryLeaf(cp, d1, prevFace, maxD2, 250000);
          if (dd >= 0 && d1 + dd < bestLen) {
            bestLen = d1 + dd;
            best = path1.slice(0, d1).concat(path2.slice(0, dd));
          }
          return false;
        });
      } catch (e) {
        if (e === LEAFCAP) {
          // leaf cap reached at this depth: move on to the next depth
        } else if (e === ABORT) {
          if (nodes >= globalLimit) throw e;
          // per-depth node cap reached: move on to the next depth
        } else throw e;
      } finally {
        nodeLimit = savedLimit;
      }
    }
  } catch (e) {
    if (e !== ABORT) throw e;
  }
  return best === null ? null : { moves: best, length: bestLen, nodesUsed: nodes };
}
