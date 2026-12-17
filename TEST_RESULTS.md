# Test results

## Correctness

- Kit public examples through `node main.ts`: 5/5 byte-identical to
  `examples/reference/*.out` (ex1-brief, ex2-edges, ex3-empty,
  ex4-no-columns, p1-practice).
- Byte-identical to r4 on 104/104 further inputs: 9 synthetic
  workloads shaped like the kit RULES hidden-test descriptions (log,
  sparse wide, arrays, deep nesting indented, numbers, escape-heavy
  text, API-like records indented, long values, mixed shapes with
  `\uXXXX`-escaped keys and strings outside arrays), 80 seeded random
  inputs (random nesting, arrays holding objects and arrays,
  dotted/comma/quote/non-ASCII/emoji/`__proto__`/`constructor`/
  `toString` keys, prefix keys a/ab/abc, integer-like keys 1/2/10,
  strings with comma/quote/LF/CR/tab/backslash/control characters,
  numbers including 1e+21, 1e-7, 1e100 and -0, compact, 2-space
  indented, escape-heavy and raw UTF-8 forms, leading/trailing
  whitespace), and 15 hand cases (`[]`, `[{}]`, all-empty-object
  rows, dotted-key/nested merge, `__proto__` as leaf and as nested
  object, flat arrays holding `]` inside strings, whitespace inside
  an array, `\u0022\u002c\u000a` and a surrogate pair, a key that is
  an object in one row and a number or array in another, a
  500-character string, a 300-number array).

## Local timing (internal iteration only)

Amplified in-process timing on this shared/throttled machine: each
block requires the program 20 times with the module cache busted
(compile plus run each time, the same shape as the grader's
amplified runs), blocks alternate between r4 and r5, 7 blocks each,
minimum and median per-run time reported as the r5/r4 ratio. These
numbers compare r5 against r4 on the same machine at the same time;
they are not a board gap, a rank prediction, or a candidate claim.
The board cutoff is rank 3 at 63100 cpu_us (server data,
2026-12-17 ~10:45Z) and r5 has no board number, so r5 is unproven
against it until a server run times it.

| workload | r5/r4 min | r5/r4 median |
|---|---|---|
| practice example (0.8 MB, escape-heavy keys) | 0.82 | 0.78 |
| log (5000 rows) | 0.76 | 0.85 |
| sparse wide | 0.89 | 0.87 |
| arrays | 1.28 | 1.14 |
| deep nesting (indented) | 0.77 | 0.61 |
| numbers | 0.50 | 0.50 |
| escape-heavy text | 0.36 | 0.41 |
| API-like records (indented) | 0.49 | 0.50 |
| long values | 1.70 | 1.29 |
| mixed shapes (escaped) | 0.56 | 0.55 |

Summed minimum per-run time over the practice example plus the 9
workloads in the first full pass: r5 took 0.70x of r4's time. The
arrays row above is after a fast path for empty and
single-primitive arrays (a `JSON.stringify` call per small array
measured about 8x the literal text); before it, arrays measured
1.73x min. Two workloads regress and the reason is structural:
where a cell is a large array, r4 copies the array's own input text
while r5 pays `JSON.stringify` to rebuild it, and long values
combine long arrays with long strings the parser copies. Those two
regressions are small in absolute local time next to the gains on
escape-heavy, numeric, and record-shaped inputs, which is why the
method stands; a board run is what proves or kills it against
63100 cpu_us.

Microbenchmarks behind the choices (same machine, minimum of
batches): walk with null-prototype children vs `Map` children
faster on practice, text, and log inputs; one regex quoting scan vs
`includes` checks about even on long strings and one scan instead
of up to four; `JSON.stringify` vs scan-plus-`join` for number
arrays 0.63x, so arrays keep `JSON.stringify` apart from the
empty/single-primitive literal path. A byte-span pipeline (Buffer
input, raw-key hash cache, span cells copied into the output
Buffer) was measured at the component level before choosing: raw
key hash plus verify 3.7-4.3 ms against 4.9 ms for r4's
slice/decode/lookup over the practice keys, and span copy about
even with string write at emit, so it promised less than the
native-parser change and carried a full rewrite's exactness risk.
