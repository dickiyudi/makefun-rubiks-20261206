// Two-phase Rubik's Cube solver — written from scratch for
// rubiks-cube-solver-01-run-20261206 (make.fun).
//
// IO: reads /input/<id>/cube.txt (a 54-letter facelet string, Kociemba order),
// writes /output/<id>/solution.txt (moves separated by single spaces).
// Method: Kociemba two-phase search. Phase 1 brings the cube into the G1 subgroup
// (all edges and corners oriented, E-slice edges in the E-slice); phase 2 solves
// inside G1. Pruning tables are generated at runtime by BFS, and every search is
// bounded by a deterministic node count (never by the wall clock), so the two
// grader executions produce byte-identical outputs.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------- cubie model ----------------
// Faces U, R, F, D, L, B. A move number is face * 3 + power (0 = quarter turn,
// 1 = half turn, 2 = counter-quarter). The six quarter-turn tables below are the
// standard Kociemba/cubejs face turns.
const FACES = 'URFDLB';
const B_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7], [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 3, 7, 4, 5, 2, 6],
];
const B_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0], [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0], [0, 0, 1, 2, 0, 0, 2, 1],
];
const B_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const B_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of each face
// Edge permutation of a face's half turn (B_EP applied twice): needed for the
// phase-2 tables, where a single quarter turn of R/L/F/B would move slice
// edges into UD slots and the UD/slice coordinates would be undefined.
const B_EP2 = B_EP.map((row) => row.map((v) => row[v]));
const MOVE_NAME = [];
for (let f = 0; f < 6; f++) for (let p = 0; p < 3; p++) MOVE_NAME.push(FACES[f] + ['', '2', "'"][p]);
// Phase-2 moves only: U, U2, U', D, D2, D', R2, L2, F2, B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

function solvedCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function applyBasic(c, f) {
  const ncp = new Array(8); const nco = new Array(8);
  for (let to = 0; to < 8; to++) { const from = B_CP[f][to]; ncp[to] = c.cp[from]; nco[to] = (c.co[from] + B_CO[f][to]) % 3; }
  const nep = new Array(12); const neo = new Array(12);
  for (let to = 0; to < 12; to++) { const from = B_EP[f][to]; nep[to] = c.ep[from]; neo[to] = (c.eo[from] + B_EO[f][to]) % 2; }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}
function applyMove(c, m) {
  const f = (m / 3) | 0; const p = m % 3;
  for (let k = 0; k <= p; k++) applyBasic(c, f);
}
function applySeq(c, seq) { for (const m of seq) applyMove(c, m); return c; }

// ---------------- facelet string -> cubie cube ----------------
const FL = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [FL('U', 9), FL('R', 1), FL('F', 3)], [FL('U', 7), FL('F', 1), FL('L', 3)],
  [FL('U', 1), FL('L', 1), FL('B', 3)], [FL('U', 3), FL('B', 1), FL('R', 3)],
  [FL('D', 3), FL('F', 9), FL('R', 7)], [FL('D', 1), FL('L', 9), FL('F', 7)],
  [FL('D', 7), FL('B', 9), FL('L', 7)], [FL('D', 9), FL('R', 9), FL('B', 7)],
];
const EDGE_FACELET = [
  [FL('U', 6), FL('R', 2)], [FL('U', 8), FL('F', 2)], [FL('U', 4), FL('L', 2)], [FL('U', 2), FL('B', 2)],
  [FL('D', 6), FL('R', 8)], [FL('D', 2), FL('F', 8)], [FL('D', 4), FL('L', 8)], [FL('D', 8), FL('B', 8)],
  [FL('F', 6), FL('R', 4)], [FL('F', 4), FL('L', 6)], [FL('B', 6), FL('L', 4)], [FL('B', 4), FL('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

// ---------------- coordinates ----------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) { BINOM.push([]); for (let k = 0; k <= 12; k++) BINOM[n].push(k === 0 || k === n ? 1 : k > n ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k]); }

// Corner orientation: 3^7 = 2187 (co[7] follows from the sum being 0 mod 3).
function twistOf(co) { let idx = 0; for (let i = 6; i >= 0; i--) idx = idx * 3 + co[i]; return idx; }
function coFromTwist(idx) {
  const co = new Array(8).fill(0); let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = idx % 3; idx = (idx / 3) | 0; s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
// Edge orientation: 2^11 = 2048 (eo[11] follows from the sum being 0 mod 2).
function flipOf(eo) { let idx = 0; for (let i = 10; i >= 0; i--) idx = idx * 2 + eo[i]; return idx; }
function eoFromFlip(idx) {
  const eo = new Array(12).fill(0); let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = idx & 1; idx >>= 1; s += eo[i]; }
  eo[11] = s % 2;
  return eo;
}
// E-slice edge positions: C(12,4) = 495. The rank is the sum of C(p_j, j) over
// the four slice-edge positions p_1 < p_2 < p_3 < p_4 (1-based j); the solved
// cube has rank 494, so the coordinate is stored as 494 - rank, making the
// solved state 0 (which the pruning BFS and the goal test both assume).
function sliceOf(ep) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  let rank = 0;
  for (let j = 0; j < 4; j++) rank += BINOM[pos[j]][j + 1];
  return 494 - rank;
}
function epFromSlice(idx) {
  const pos = []; let r = 494 - idx;
  for (let j = 4; j >= 1; j--) {
    let p = j - 1;
    while (BINOM[p + 1][j] <= r) p++;
    pos.push(p);
    r -= BINOM[p][j];
  }
  pos.sort((a, b) => a - b);
  const ep = new Array(12).fill(-1);
  let si = 0; let ui = 0;
  for (let i = 0; i < 12; i++) {
    if (si < 4 && pos[si] === i) { ep[i] = 8 + si; si++; } else { ep[i] = ui; ui++; }
  }
  return ep;
}
// Permutation coordinates (Lehmer code).
function permOf(arr, n) {
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (arr[j] < arr[i]) c++;
    idx += c * FACT[n - 1 - i];
  }
  return idx;
}
function permFrom(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const out = [];
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    idx %= f;
    out.push(avail.splice(d, 1)[0]);
  }
  return out;
}
const cpPermOf = (cp) => permOf(cp, 8);
const udPermOf = (ep) => permOf(ep.slice(0, 8), 8);
const slicePermOf = (ep) => permOf(ep.slice(8, 12).map((v) => v - 8), 4);

// ---------------- move tables ----------------
// twistMove[t][m], flipMove[f][m], sliceMove[s][m]: coordinate after move m.
// cpMove, udMove, spMove: phase-2 coordinates, defined for the 10 phase-2 moves
// (other slots stay 0 and are never read).
function buildTwistMove() {
  const t = new Uint16Array(2187 * 18);
  for (let v = 0; v < 2187; v++) {
    const co0 = coFromTwist(v);
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0; const p = m % 3;
      let cur = co0;
      for (let k = 0; k <= p; k++) {
        const nc = new Array(8);
        for (let to = 0; to < 8; to++) nc[to] = (cur[B_CP[f][to]] + B_CO[f][to]) % 3;
        cur = nc;
      }
      t[v * 18 + m] = twistOf(cur);
    }
  }
  return t;
}
function buildFlipMove() {
  const t = new Uint16Array(2048 * 18);
  for (let v = 0; v < 2048; v++) {
    const eo0 = eoFromFlip(v);
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0; const p = m % 3;
      let cur = eo0;
      for (let k = 0; k <= p; k++) {
        const ne = new Array(12);
        for (let to = 0; to < 12; to++) ne[to] = (cur[B_EP[f][to]] + B_EO[f][to]) % 2;
        cur = ne;
      }
      t[v * 18 + m] = flipOf(cur);
    }
  }
  return t;
}
function buildSliceMove() {
  const t = new Uint16Array(495 * 18);
  for (let v = 0; v < 495; v++) {
    const ep0 = epFromSlice(v);
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0; const p = m % 3;
      let cur = ep0;
      for (let k = 0; k <= p; k++) {
        // position `to` holds a slice edge after the move iff the edge at old
        // position B_EP[f][to] was a slice edge.
        const inSlice = new Array(12).fill(false);
        for (let i = 0; i < 12; i++) if (cur[i] >= 8) inSlice[i] = true;
        const ne = new Array(12).fill(-1);
        let si = 0; let ui = 0;
        for (let to = 0; to < 12; to++) {
          if (inSlice[B_EP[f][to]]) { ne[to] = 8 + si; si++; } else { ne[to] = ui; ui++; }
        }
        cur = ne;
      }
      t[v * 18 + m] = sliceOf(cur);
    }
  }
  return t;
}
function buildCpMove() {
  const t = new Uint16Array(40320 * 18);
  for (let v = 0; v < 40320; v++) {
    const cp0 = permFrom(v, 8);
    for (const m of P2_MOVES) {
      const f = (m / 3) | 0; const p = m % 3;
      let cur = cp0;
      for (let k = 0; k <= p; k++) {
        const nc = new Array(8);
        for (let to = 0; to < 8; to++) nc[to] = cur[B_CP[f][to]];
        cur = nc;
      }
      t[v * 18 + m] = permOf(cur, 8);
    }
  }
  return t;
}
function buildUdMove() {
  const t = new Uint16Array(40320 * 18);
  for (let v = 0; v < 40320; v++) {
    const ud0 = permFrom(v, 8);
    for (const m of P2_MOVES) {
      const f = (m / 3) | 0; const p = m % 3;
      let cur = ud0;
      if (p === 1) {
        // Half turn of R/L/F/B: apply the combined permutation once — a single
        // quarter turn would move slice edges into UD slots.
        const nu = new Array(8);
        for (let to = 0; to < 8; to++) nu[to] = cur[B_EP2[f][to]];
        cur = nu;
      } else {
        for (let k = 0; k <= p; k++) {
          const nu = new Array(8);
          for (let to = 0; to < 8; to++) nu[to] = cur[B_EP[f][to]];
          cur = nu;
        }
      }
      t[v * 18 + m] = permOf(cur, 8);
    }
  }
  return t;
}
function buildSpMove() {
  const t = new Uint16Array(24 * 18);
  for (let v = 0; v < 24; v++) {
    const sp0 = permFrom(v, 4);
    for (const m of P2_MOVES) {
      const f = (m / 3) | 0; const p = m % 3;
      let cur = sp0;
      if (p === 1) {
        // Half turn: combined permutation (see buildUdMove).
        const ns = new Array(4);
        for (let j = 0; j < 4; j++) ns[j] = cur[B_EP2[f][8 + j] - 8];
        cur = ns;
      } else {
        for (let k = 0; k <= p; k++) {
          const ns = new Array(4);
          for (let j = 0; j < 4; j++) ns[j] = cur[B_EP[f][8 + j] - 8];
          cur = ns;
        }
      }
      t[v * 18 + m] = permOf(cur, 4);
    }
  }
  return t;
}

// ---------------- pruning tables (BFS from solved) ----------------
function bfsSingle(moveTable, n, moves) {
  const depth = new Uint8Array(n).fill(255);
  depth[0] = 0;
  const q = new Int32Array(n);
  let head = 0; let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    for (const m of moves) {
      const ns = moveTable[s * 18 + m];
      if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}
function bfsTwistFlip(twistMove, flipMove) {
  const n = 2187 * 2048;
  const depth = new Uint8Array(n).fill(255);
  depth[0] = 0;
  const q = new Int32Array(n);
  let head = 0; let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    const t = (s / 2048) | 0;
    const f = s % 2048;
    for (let m = 0; m < 18; m++) {
      const ns = twistMove[t * 18 + m] * 2048 + flipMove[f * 18 + m];
      if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}
function bfsSliceTwist(sliceMove, twistMove) {
  const n = 495 * 2187;
  const depth = new Uint8Array(n).fill(255);
  depth[0] = 0;
  const q = new Int32Array(n);
  let head = 0; let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    const sl = (s / 2187) | 0;
    const t = s % 2187;
    for (let m = 0; m < 18; m++) {
      const ns = sliceMove[sl * 18 + m] * 2187 + twistMove[t * 18 + m];
      if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}
function bfsSliceFlip(sliceMove, flipMove) {
  const n = 495 * 2048;
  const depth = new Uint8Array(n).fill(255);
  depth[0] = 0;
  const q = new Int32Array(n);
  let head = 0; let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    const sl = (s / 2048) | 0;
    const f = s % 2048;
    for (let m = 0; m < 18; m++) {
      const ns = sliceMove[sl * 18 + m] * 2048 + flipMove[f * 18 + m];
      if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}
function bfsCombined2(moveA, sizeA, moveB, sizeB, moves) {
  const n = sizeA * sizeB;
  const depth = new Uint8Array(n).fill(255);
  depth[0] = 0;
  const q = new Int32Array(n);
  let head = 0; let tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const s = q[head++];
    const d = depth[s] + 1;
    const a = (s / sizeB) | 0;
    const b = s % sizeB;
    for (const m of moves) {
      const ns = moveA[a * 18 + m] * sizeB + moveB[b * 18 + m];
      if (depth[ns] === 255) { depth[ns] = d; q[tail++] = ns; }
    }
  }
  return depth;
}

// Tables, built once at startup.
const TWIST_MOVE = buildTwistMove();
const FLIP_MOVE = buildFlipMove();
const SLICE_MOVE = buildSliceMove();
const CP_MOVE = buildCpMove();
const UD_MOVE = buildUdMove();
const SP_MOVE = buildSpMove();
const SLICE_P = bfsSingle(SLICE_MOVE, 495, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
const TWIST_FLIP_P = bfsTwistFlip(TWIST_MOVE, FLIP_MOVE);
const SLICE_TWIST_P = bfsSliceTwist(SLICE_MOVE, TWIST_MOVE);
const SLICE_FLIP_P = bfsSliceFlip(SLICE_MOVE, FLIP_MOVE);
const CP_P = bfsSingle(CP_MOVE, 40320, P2_MOVES);
const UD_P = bfsSingle(UD_MOVE, 40320, P2_MOVES);
const SP_P = bfsSingle(SP_MOVE, 24, P2_MOVES);
const CP_SP_P = bfsCombined2(CP_MOVE, 40320, SP_MOVE, 24, P2_MOVES);
const UD_SP_P = bfsCombined2(UD_MOVE, 40320, SP_MOVE, 24, P2_MOVES);

function h1(t, f, s) {
  let h = TWIST_FLIP_P[t * 2048 + f];
  const a = SLICE_TWIST_P[s * 2187 + t];
  if (a > h) h = a;
  const b = SLICE_FLIP_P[s * 2048 + f];
  if (b > h) h = b;
  const c = SLICE_P[s];
  if (c > h) h = c;
  return h;
}
function h2(cp, ud, sp) {
  let h = CP_P[cp];
  if (UD_P[ud] > h) h = UD_P[ud];
  if (SP_P[sp] > h) h = SP_P[sp];
  const a = CP_SP_P[cp * 24 + sp];
  if (a > h) h = a;
  const b = UD_SP_P[ud * 24 + sp];
  if (b > h) h = b;
  return h;
}

// ---------------- phase-2 meet-in-the-middle table ----------------
// Every G1 position within 6 moves of solved, mapping the position key
// (cp * 967680 + ud * 24 + sp) to len * 1e8 + code, where code encodes the
// shortest phase-2 sequence from solved in base 18 (digit = move + 1, most
// significant digit = first move; base 18 because move indices run to 16).
// Decoding yields the moves in reverse order, which is exactly the order of
// the inverse sequence that solves the position. The phase-2 search then only
// has to DFS to depth (bound - 6) and look the rest up, which makes it
// orders of magnitude faster than plain IDA*.
const P2_TABLE = new Map();
function p2key(cp, ud, sp) { return cp * 967680 + ud * 24 + sp; }
function invMove(m) { const f = (m / 3) | 0; const p = m % 3; return f * 3 + (p === 1 ? 1 : 2 - p); }
function tableInverse(val) {
  const len = (val / 100000000) | 0;
  let code = val % 100000000;
  const out = [];
  for (let i = 0; i < len; i++) {
    out.push(invMove((code % 18) - 1));
    code = (code / 18) | 0;
  }
  return out;
}
function buildP2Table() {
  P2_TABLE.set(0, 0);
  let frontier = [0, 0, 0, 0]; // flat [cp, ud, sp, code] per position
  for (let depth = 1; depth <= 6; depth++) {
    const next = [];
    for (let i = 0; i < frontier.length; i += 4) {
      const cp0 = frontier[i], ud0 = frontier[i + 1], sp0 = frontier[i + 2], code0 = frontier[i + 3];
      for (const m of P2_MOVES) {
        const cp = CP_MOVE[cp0 * 18 + m];
        const ud = UD_MOVE[ud0 * 18 + m];
        const sp = SP_MOVE[sp0 * 18 + m];
        const k = p2key(cp, ud, sp);
        if (!P2_TABLE.has(k)) {
          const code = code0 * 18 + (m + 1);
          P2_TABLE.set(k, depth * 100000000 + code);
          next.push(cp, ud, sp, code);
        }
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }
}
buildP2Table();

// Merge/cancel adjacent moves on the same face (U U -> U2, U U' -> cancel).
// Used on the final combined sequence, where the phase-1/phase-2 junction
// (and the table-completion junction) can create such pairs.
function simplify(seq) {
  const out = [];
  for (const m of seq) {
    const f = (m / 3) | 0;
    if (out.length > 0 && ((out[out.length - 1] / 3) | 0) === f) {
      const prev = out.pop();
      const q = (((prev % 3) + 1) + ((m % 3) + 1)) % 4;
      if (q === 1) out.push(f * 3 + 0);
      else if (q === 2) out.push(f * 3 + 1);
      else if (q === 3) out.push(f * 3 + 2);
    } else {
      out.push(m);
    }
  }
  return out;
}

// ---------------- search ----------------
// Tuning knobs. Every budget below is a deterministic node count — the wall
// clock is never read, so repeated executions produce identical outputs.
const NODE_LIMIT_PER_CUBE = 15000000;
const P1_CAP = 800; // phase-1 solutions collected per depth per move-order rotation
const P1_ROTATIONS = 6; // move-order rotations (offsets 0,3,6,9,12,15)
const P2_TRY_MAX = 5000; // phase-2 calls attempted per cube (best candidates first)
const D1_MAX = 12; // no cube needs a longer phase 1 (Kociemba's bound)
const P2_NODE_CAP = 3000000; // nodes one phase-2 call may spend

let nodes = 0; // nodes spent on the current cube
let nodesLimit = 0; // per-cube node budget

function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Depth-limited DFS over phase 1, collecting up to `cap` solutions of length
// at most `bound` (all of them exactly `bound` long once the first depth is
// past). Same-face moves are never repeated, and after two moves on opposite
// faces the first face is not repeated (both shorten to an equivalent sequence).
// `order` is the order moves are tried in; rotating it diversifies which
// solutions are found first, so several rotations together cover the search
// space much better than one lexicographic run.
function searchP1(t0, f0, s0, bound, cap, order) {
  const sols = [];
  const seq = [];
  let aborted = false;
  function rec(t, f, s, g, prevFace, prevPrevFace) {
    if (aborted || sols.length >= cap) return;
    if (++nodes > nodesLimit) { aborted = true; return; }
    const h = h1(t, f, s);
    if (g + h > bound) return;
    if (h === 0) { sols.push(seq.slice()); return; }
    for (const m of order) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevPrevFace >= 0 && face === prevPrevFace && prevFace === OPP[prevPrevFace]) continue;
      seq.push(m);
      rec(TWIST_MOVE[t * 18 + m], FLIP_MOVE[f * 18 + m], SLICE_MOVE[s * 18 + m], g + 1, face, prevFace);
      seq.pop();
      if (aborted || sols.length >= cap) return;
    }
  }
  rec(t0, f0, s0, 0, -1, -1);
  return { sols, aborted };
}

// Optimal phase-2 search (IDA* over increasing bounds), returning the shortest
// phase-2 sequence of length at most `limit`, or null. At every node the
// meet-in-the-middle table is consulted: if the position is within 6 moves of
// solved, the table completes the solution. So the DFS only needs to reach
// depth (bound - 6) — a solution of length L has its table entry point at
// depth L - 6, and any prefix of a shortest solution is pruned, so the DFS
// (with the same pruning) reaches it.
let stCalls = 0, stOk = 0, stAbort = 0, stP2Len = 0;
function searchP2(cp0, ud0, sp0, limit) {
  const startH = h2(cp0, ud0, sp0);
  if (startH > limit) return null;
  stCalls++;
  const v0 = P2_TABLE.get(p2key(cp0, ud0, sp0));
  if (v0 !== undefined) {
    const L = (v0 / 100000000) | 0;
    if (L <= limit) { stOk++; stP2Len += L; return tableInverse(v0); }
  }
  const seq = [];
  let callNodes = 0;
  let aborted = false;
  let capAbort = false;
  function rec(cp, ud, sp, g, bound, maxDepth, prevFace, prevPrevFace) {
    if (aborted) return false;
    if (++nodes > nodesLimit) { aborted = true; return false; }
    if (++callNodes > P2_NODE_CAP) { aborted = true; capAbort = true; return false; }
    const h = h2(cp, ud, sp);
    if (g + h > bound) return false;
    const v = P2_TABLE.get(p2key(cp, ud, sp));
    if (v !== undefined) {
      const L = (v / 100000000) | 0;
      if (g + L <= bound) {
        seq.push(...tableInverse(v));
        return true;
      }
    }
    if (g >= maxDepth) return false;
    for (const m of P2_MOVES) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (prevPrevFace >= 0 && face === prevPrevFace && prevFace === OPP[prevPrevFace]) continue;
      seq.push(m);
      if (rec(CP_MOVE[cp * 18 + m], UD_MOVE[ud * 18 + m], SP_MOVE[sp * 18 + m], g + 1, bound, maxDepth, face, prevFace)) return true;
      seq.pop();
      if (aborted) return false;
    }
    return false;
  }
  for (let b = startH; b <= limit; b++) {
    seq.length = 0;
    const maxDepth = b - 6;
    if (maxDepth < 0) continue; // b <= 6 is covered by the start table check
    if (rec(cp0, ud0, sp0, 0, b, maxDepth, -1, -1)) { stOk++; stP2Len += seq.length; return seq.slice(); }
    if (aborted) { if (capAbort) stAbort++; return null; }
  }
  return null;
}

function solveCube(cube) {
  nodes = 0;
  nodesLimit = NODE_LIMIT_PER_CUBE;
  stCalls = 0; stOk = 0; stAbort = 0; stP2Len = 0;
  const t0 = twistOf(cube.co);
  const f0 = flipOf(cube.eo);
  const s0 = sliceOf(cube.ep);
  const h1min = h1(t0, f0, s0);
  // Collect many phase-1 candidates (depths h1min..12), each with its
  // lower bound len1 + h2. The best total is usually NOT at the minimum
  // phase-1 depth, so all depths are collected and ranked together.
  // Several move-order rotations are used per depth so the candidates are
  // diverse instead of clustered in lexicographic order.
  const cands = [];
  const seen = new Set();
  const baseOrder = [];
  for (let m = 0; m < 18; m++) baseOrder.push(m);
  for (let d1 = h1min; d1 <= D1_MAX; d1++) {
    if (nodes > nodesLimit) break;
    for (let r = 0; r < P1_ROTATIONS; r++) {
      if (nodes > nodesLimit) break;
      const off = (r * 3) % 18;
      const order = baseOrder.slice(off).concat(baseOrder.slice(0, off));
      const { sols, aborted } = searchP1(t0, f0, s0, d1, P1_CAP, order);
      for (const p1 of sols) {
        const key = p1.join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        const g1 = applySeq(cloneCube(cube), p1);
        const cp = cpPermOf(g1.cp);
        const ud = udPermOf(g1.ep);
        const sp = slicePermOf(g1.ep);
        cands.push({ p1, cp, ud, sp, lb: p1.length + h2(cp, ud, sp) });
      }
      if (aborted) break;
    }
  }
  cands.sort((a, b) => a.lb - b.lb);
  let best = null;
  let bestLen = 99;
  let tried = 0;
  for (const c of cands) {
    if (tried >= P2_TRY_MAX) break;
    if (c.lb > bestLen) break; // sorted: no later candidate can improve
    if (nodes > nodesLimit) break;
    const limit = best === null ? 20 : bestLen - c.p1.length - 1;
    const p2 = searchP2(c.cp, c.ud, c.sp, limit);
    tried++;
    if (p2 !== null) {
      const combined = simplify(c.p1.concat(p2));
      if (combined.length < bestLen) { bestLen = combined.length; best = combined; }
    }
  }
  if (best === null) {
    // Last resort: widen the search. Every cube reaches G1 within 12 moves,
    // so this should not be needed, but a missing answer scores 0.
    nodesLimit = NODE_LIMIT_PER_CUBE * 4;
    for (let d1 = h1min; d1 <= D1_MAX; d1++) {
      const { sols } = searchP1(t0, f0, s0, d1, 100, baseOrder);
      for (const p1 of sols) {
        const g1 = applySeq(cloneCube(cube), p1);
        const p2 = searchP2(cpPermOf(g1.cp), udPermOf(g1.ep), slicePermOf(g1.ep), 22);
        if (p2 !== null) return simplify(p1.concat(p2));
      }
      if (nodes > nodesLimit) break;
    }
    return [];
  }
  return best;
}

// ---------------- main ----------------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  let moves = [];
  try {
    const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = cubeFromFacelets(s);
    if (cube !== null) moves = solveCube(cube);
  } catch (e) {
    moves = [];
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map((m) => MOVE_NAME[m]).join(' ') + '\n');
}
