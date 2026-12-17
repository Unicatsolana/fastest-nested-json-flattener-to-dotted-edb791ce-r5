# Audit vs board cutoff (server data only)

Bounty: `u-bryanphan-fastest-nested-json-flattener-to-dotted-edb791ce`,
deadline 2026-12-19T04:00Z, paid places 3, free entry.

Board (server, 2026-12-17 ~10:45Z, cpu_us, lower wins):

| rank | cpu_us |
|---|---|
| 1 | 50000 |
| 3 (cutoff) | 63100 |
| 4 | 67100 |

Our entries so far have no board cpu number to set against that
cutoff: r2 is not_timed on the board, and r3 and r4 were still queued
for the 2026-12-18 reset when this was written, so every one of them
is unproven against 63100. This r5 has no board number either. No
local timing in TEST_RESULTS.md is a gap to the cutoff, a rank
prediction, or a candidate claim; local numbers there only compare
r5 against r4 on the same machine to decide whether the method
change is worth a board run.

Diagnosis behind the change. r4 scans the input text in JavaScript:
keys match a trie by `startsWith`, escaped keys fall through to
slice, scan, decode from segments, and a second search, and escaped
string values go through a fused JavaScript decode. The practice
input (0.8 MB, 1008 rows, 912 columns, 10941 cells) has 21876 key
occurrences and about 42% of them are written with `\uXXXX` escapes,
so the fall-through path is not an edge case, it is close to half
the key work. The kit rules also state that some hidden tests use
many escapes in their strings. A CPU profile of r4 on the practice
input put the scanner function, garbage collection from the slices
and decoded strings it allocates, the escaped-string decoder, and
UTF-8 writing at the top of the program's own time.

What r5 changes, aimed at the 63100 cpu_us cutoff: the front end is
replaced, the emit half is kept. `JSON.parse` decodes keys and
string values natively, and a walk over the parsed rows places
finished values into columns through the same dotted-path trie,
with children in null-prototype objects instead of `startsWith`
lists or Maps. Exactness rests on forms the rules guarantee: input
numbers are already written as `JSON.stringify` writes them, so
`String(number)` reproduces the cell (1e+21, 1e-7, -0 as 0); inside
arrays every value is already in `JSON.stringify` form apart from
whitespace and no object inside an array has a whole-number key, so
`JSON.stringify(array)` reproduces the array cell; a dotted key and
the same nested path still merge through the name registry, and
`__proto__`/`constructor` keys are ordinary entries in
null-prototype objects. String quoting is one regex scan for comma,
quote, LF or CR, with a second scan only when quoting is needed.
Cell storage, sorted-position rewrite, sparse comma-filled Buffer
emit, and dense row-array join are r4's, unchanged.

Caps from the kit RULES: repo at most 1 MiB (this repo is far
under), input at most 4 MiB, nesting at most 32, Node.js 22 standard
library only, `main.ts` at repo root, one input file in /input,
output to /output. Deterministic: same input bytes give same output
bytes (no randomness, no time; column order is the default string
sort, and cell placement is by column position, not by the order
keys happen to enumerate in a row).
