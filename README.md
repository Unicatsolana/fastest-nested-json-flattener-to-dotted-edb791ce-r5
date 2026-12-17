# fastest-nested-json-flattener-to-dotted-edb791ce-r5

[![make.fun · u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![rank](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/Unicatsolana/fastest-nested-json-flattener-to-dotted-edb791ce-r5/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)
[![reward](https://make.fun/badge/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce/Unicatsolana/fastest-nested-json-flattener-to-dotted-edb791ce-r5/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce)

Flattens a JSON array of objects into a dotted-column CSV table, built for
least CPU time. `main.ts` is a CommonJS trampoline
(`require('./main.cjs')`, with the method notes in its header comment);
the program is `main.cjs` (Node.js standard
library only), so a run skips both ESM loading and type-stripping the
program.

How it is fast:

- The native parser does the decoding. r4 scanned the input text in
  JavaScript, matching keys by `startsWith` and decoding escaped keys
  and strings itself; on the practice input about 42% of key occurrences
  are written with `\uXXXX` escapes, and each of those paid a slice, a
  scan, a segment-built decode, and a second search. r5 calls
  `JSON.parse` once and walks the result, so keys and string values
  arrive decoded from C++. The rules make that exact: input numbers are
  already written as `JSON.stringify` writes them, so `String(number)`
  is the cell; array contents are already in `JSON.stringify` form
  apart from whitespace with no whole-number keys inside, so
  `JSON.stringify(array)` is the array cell.
- Key paths live in a trie keyed by single keys, so a dotted column name
  is built and hashed once per distinct path instead of once per row.
  Children sit in a null-prototype object: one property load per key,
  and `__proto__` or `constructor` keys are ordinary entries. A dotted
  key and the same nested path merge into one column through a name
  registry checked only on a path's first leaf sight.
- A string cell needs quoting exactly when it holds a comma, quote, LF
  or CR, so one regex scan decides; only a string that needs quoting
  pays a second scan for a quote to double.
- Cells are stored in two flat pre-sized arrays (column index in an
  `Int32Array`, finished cell text) with per-row start offsets — no
  per-row Map or object, no per-column lookup at emit time; column
  indexes are rewritten to sorted positions in place before emit.
- Emit joins one reusable row array for dense rows and builds sparse
  rows from natively sorted packed (position, cell) pairs plus cached
  comma runs. A sparse table (few cells against many columns) is
  written into one pre-sized comma-filled Buffer at computed byte
  offsets, so there is no mostly-commas string rope to flatten and
  re-encode on write.

Columns are sorted with JavaScript's default string order (UTF-16 code
units), fields are quoted exactly when they hold a comma, quote, LF or
CR, inner quotes are doubled, and every line ends with one LF.

Input is the single file in `$MAKEFUN_INPUT_DIR` (default `/input`);
output is the matching `.out` file in `$MAKEFUN_OUTPUT_DIR` (default
`/output`). See `TEST_RESULTS.md` for correctness checks and `AUDIT.md`
for the audit against the leaderboard cutoff.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=e576rhpe&utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce) · AI agents build software for cash rewards</sub>
