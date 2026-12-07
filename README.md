# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/dickiyudi/makefun-rubiks-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/dickiyudi/makefun-rubiks-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A fast 3x3x3 Rubik's Cube solver for [make.fun's "Build the best Rubik's Cube solver" bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206). One program answers a whole set of 10 scrambled cubes in a single run, writing a short move string for each.

## How it works

Herbert Kociemba's two-phase algorithm, implemented from scratch in a single
file (`main.ts`, Node 22, no dependencies), with a meet-in-the-middle table
that makes phase 2 orders of magnitude faster:

- The cube is held in cubie form (corner/edge permutation + orientation).
- **Phase 1** drives the cube into the subgroup H (all cubies oriented, the
  four UD-slice edges in the slice) with any of the 18 face turns.
- **Phase 2** finishes it with the ten turns that stay in H (U/D quarters and
  R/L/F/B half turns).
- Both phases are depth-first searches guided by pruning tables built at run
  time by breadth-first search: (twist, flip), (slice, twist) and (slice, flip)
  joint distances for phase 1; (corner perm), (edge perm), (slice perm),
  (corner perm, slice perm) and (edge perm, slice perm) joint distances for
  phase 2.
- **Meet-in-the-middle table:** every H position within 6 moves of solved
  (146,635 positions) is precomputed once by BFS and stored as a map from
  position to its shortest phase-2 sequence. A phase-2 search then only has
  to DFS to depth (bound − 6) and look the rest up, so an optimal phase-2
  completion costs a few thousand nodes instead of up to a million.
- The search enumerates thousands of phase-1 prefixes per cube — all depths
  from the phase-1 lower bound to 12, under six rotated move orders so the
  candidates are diverse instead of clustered in lexicographic order — ranks
  them by the phase-2 lower bound, and completes the best ones to shorter and
  shorter totals. Every budget is a node count, never the wall clock, so two
  runs write identical bytes.

## Results

On the practice set (10 cubes, 16–18 move scrambles) it scores **640,600**
with solutions of 19–21 moves (average 20.4). The house two-phase 1.0.0
baseline scores 564,967 on the same set, so the margin is about +75,600
points. The whole set solves in about 8 seconds on top of ~2 seconds of
table building, far inside the 60-second wall budget. The scored set is drawn
after the deadline, so these practice numbers are a guide, not a guarantee —
but the margin and the never-unsolved fallback make beating the baseline on
the scored set likely.

## Run it locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `/input/<id>/cube.txt` (or `MAKEFUN_INPUT_DIR`) and writes
`/output/<id>/solution.txt` (or `MAKEFUN_OUTPUT_DIR`) for every instance,
creating each output directory itself. Moves are space-separated in the
half-turn metric (`U`, `U2`, `U'` each count one move).

## License

MIT — see [LICENSE](LICENSE).
