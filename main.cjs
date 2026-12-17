const { readdirSync, readFileSync, openSync, writeSync, closeSync } = require('node:fs');

// main.cjs — nested JSON array in, dotted-column CSV out (see README.md).
// Entry is a CommonJS trampoline: main.ts is one require() line, so Node
// skips both ESM loading and type-stripping the program on every run.
//
// Method, and why it changed from r4: r4 scanned the input text itself,
// matching each incoming key against a trie by startsWith and decoding
// escaped keys and strings in JavaScript. The practice input shows what
// that costs: about 42% of its key occurrences are written with \uXXXX
// escapes, and an escaped key never matches by startsWith, so r4 paid a
// slice, an includes scan, a decode that builds the key from segments,
// and a second linear search for every one of those keys, plus a fused
// decode for every escaped string value. r5 hands all of that to the
// native parser: JSON.parse decodes keys and string values once, in
// C++, and the walk below only has to place finished values into
// columns. The kit rules make the parsed form exact for this task:
// every number in the input is already written as JSON.stringify
// writes it, so String(number) reproduces the cell (including 1e+21,
// 1e-7, and -0 becoming 0); inside arrays every value is already in
// JSON.stringify form apart from whitespace and no object inside an
// array has a whole-number key, so JSON.stringify(array) reproduces
// the array cell byte for byte; strings may use any escape, and the
// parser returns the decoded text the CSV cell needs.
//
// Key paths live in a trie keyed by single keys, so a dotted column
// name is built and hashed once per distinct path, not once per row.
// Children are held in a null-prototype object, not a Map: the lookup
// is one property load on an already-interned key string, and a key
// named __proto__ or constructor is an ordinary entry because the
// object has no prototype to collide with. A dotted key and the same
// nested path merge into one column through a name registry checked
// only on a path's first leaf sight. Enumeration order inside a row
// does not matter: cells carry their column index and emit places
// them by sorted position, and the rules promise no row gives two
// values for one column name.
//
// A string cell needs CSV quoting exactly when it holds a comma,
// quote, LF or CR, so one regex scan decides; only a string that
// needs quoting pays a second scan for a quote to double. Cells are
// kept in two flat pre-sized arrays (column index in an Int32Array,
// finished cell text) with per-row start offsets; column indexes are
// rewritten to sorted positions in place before emit. Emit joins a
// reusable row array for dense rows, builds sparse rows from sorted
// positions and cached comma runs, and writes a sparse table into one
// pre-sized comma-filled Buffer at computed byte offsets.
const QRE = /[",\n\r]/;
const FLUSH_AT = 262144;

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const file = readdirSync(inDir)[0];
const text = readFileSync(inDir + '/' + file, 'utf8');
const rowsIn = JSON.parse(text);

const names = [];
const colIdx = Object.create(null);
const cap0 = Math.min(262144, Math.max(1024, text.length >> 3));
let idxArr = new Int32Array(cap0);
const cellArr = new Array(cap0);
const starts = [0];
let nc = 0;
const root = { name: '', prefix: '', idx: -1, kids: Object.create(null) };

// Finished CSV field for one leaf value. Strings arrive decoded, so
// quoting is the only decision left. Numbers and booleans use the
// exact forms the rules state. An array is its JSON.stringify text,
// quoted (with inner quotes doubled) when it holds a quote, quoted
// plain when it only holds a comma, and bare for [] or a single
// number such as [7]. Null is an empty cell that still names its
// column, which the caller records before asking for the cell.
function cellOf(v) {
  const t = typeof v;
  if (t === 'string') {
    if (!QRE.test(v)) return v;
    return v.includes('"') ? '"' + v.replaceAll('"', '""') + '"' : '"' + v + '"';
  }
  if (t === 'number') return String(v);
  if (t === 'boolean') return v ? 'true' : 'false';
  if (v === null) return '';
  // Empty and single-primitive arrays are common enough that a
  // JSON.stringify call per array shows; their text has no comma or
  // quote, so it is the cell as written.
  if (v.length === 0) return '[]';
  if (v.length === 1) {
    const e = v[0];
    const et = typeof e;
    if (et === 'number') return '[' + e + ']';
    if (et === 'boolean') return e ? '[true]' : '[false]';
    if (e === null) return '[null]';
  }
  const s = JSON.stringify(v);
  return s.includes('"')
    ? '"' + s.replaceAll('"', '""') + '"'
    : s.includes(',') ? '"' + s + '"' : s;
}

// Walk one object, recursing into nested plain objects and recording
// every other field as a cell. The trie node for a key is created on
// first sight with its full dotted name already built, so later rows
// pay one property load per key and nothing else. A leaf's column
// index is resolved on the node's first leaf sight through the name
// registry: that is where a dotted key in one row and the same path
// nested in another row land on the same column, and where a key
// that is an object in some rows and a leaf in others gets its
// column only from the leaf rows. An empty object records nothing,
// so a row of empty objects is a line of empty cells.
function walk(obj, node) {
  const kids = node.kids;
  for (const k in obj) {
    let kid = kids[k];
    if (kid === undefined) {
      const name = node.prefix + k;
      kid = { name, prefix: name + '.', idx: -1, kids: Object.create(null) };
      kids[k] = kid;
    }
    const v = obj[k];
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      walk(v, kid);
    } else {
      let idx = kid.idx;
      if (idx < 0) {
        idx = colIdx[kid.name];
        if (idx === undefined) { idx = names.length; colIdx[kid.name] = idx; names.push(kid.name); }
        kid.idx = idx;
      }
      if (nc === idxArr.length) {
        const bigger = new Int32Array(nc * 2);
        bigger.set(idxArr);
        idxArr = bigger;
      }
      idxArr[nc] = idx;
      cellArr[nc] = cellOf(v);
      nc++;
    }
  }
}

for (let r = 0; r < rowsIn.length; r++) {
  walk(rowsIn[r], root);
  starts.push(nc);
}

// Column order is JavaScript's default string order (UTF-16 code
// units), which is what names.sort() with no compare function does.
// Rewrite every recorded column index to its sorted position in
// place, so emit never looks a position up per cell.
const sorted = names.slice().sort();
const posOf = new Int32Array(names.length);
for (let p = 0; p < sorted.length; p++) posOf[colIdx[sorted[p]]] = p;
for (let j = 0; j < nc; j++) idxArr[j] = posOf[idxArr[j]];
const ncols = sorted.length;

function quote(s) {
  return s.includes('"')
    ? '"' + s.replaceAll('"', '""') + '"'
    : QRE.test(s) ? '"' + s + '"' : s;
}

const rows = starts.length - 1;
const fd = openSync(outDir + '/' + file.replace(/\.in$/, '.out'), 'w');
// Sparse tables (few cells per row against many columns) emit into one
// pre-sized Buffer pre-filled with commas: each cell is written once at
// its byte offset, so there is no per-row string rope to flatten and no
// UTF-8 re-encode of a mostly-commas string on write. Dense tables keep
// the reusable row-array join, which beats per-cell Buffer writes there.
let bufDone = false;
if (rows > 0 && ncols > 0 && nc * 6 < rows * ncols) {
  const headerCells = sorted.map(quote);
  let total = ncols;
  for (let q = 0; q < ncols; q++) total += Buffer.byteLength(headerCells[q]);
  const cellBytes = new Uint32Array(nc);
  for (let j = 0; j < nc; j++) cellBytes[j] = Buffer.byteLength(cellArr[j]);
  const rowOff = new Uint32Array(rows + 1);
  rowOff[0] = total;
  let maxCnt = 0;
  for (let r = 0; r < rows; r++) {
    const cnt = starts[r + 1] - starts[r];
    if (cnt > maxCnt) maxCnt = cnt;
    let len = ncols;
    for (let j = starts[r]; j < starts[r + 1]; j++) len += cellBytes[j];
    total += len;
    rowOff[r + 1] = total;
  }
  if (total <= 67108864 && maxCnt < 1048576) {
    const out = Buffer.alloc(total);
    out.fill(44); // ','
    let hp = 0;
    for (let q = 0; q < ncols; q++) { hp += out.write(headerCells[q], hp); hp++; }
    out[hp - 1] = 10;
    let packed = new Float64Array(1024);
    for (let r = 0; r < rows; r++) {
      const s0 = starts[r], cnt = starts[r + 1] - s0;
      out[rowOff[r + 1] - 1] = 10;
      if (cnt === 0) continue;
      if (packed.length < cnt) packed = new Float64Array(cnt * 2);
      for (let j = 0; j < cnt; j++) packed[j] = idxArr[s0 + j] * 1048576 + j;
      const sub = packed.subarray(0, cnt);
      sub.sort();
      let p = rowOff[r], prevPos = 0;
      for (let j = 0; j < cnt; j++) {
        const pk = sub[j];
        const pos = (pk / 1048576) | 0;
        p += pos - prevPos;
        prevPos = pos;
        p += out.write(cellArr[s0 + (pk - pos * 1048576)], p);
      }
    }
    writeSync(fd, out);
    bufDone = true;
  }
}
if (!bufDone) {
  const commas = [''];
  for (let g = 1; g <= ncols; g++) commas.push(commas[g - 1] + ',');
  const cells = new Array(ncols).fill('');
  let buf = sorted.map(quote).join(',') + '\n';
  let dirty = false;
  let packed = new Float64Array(1024);
  for (let r = 0; r < rows; r++) {
    const s0 = starts[r], e = starts[r + 1], cnt = e - s0;
    if (cnt * 6 < ncols && cnt < 1048576) {
      if (dirty) {
        const ps = starts[r - 1];
        for (let j = ps; j < s0; j++) cells[idxArr[j]] = '';
        dirty = false;
      }
      if (packed.length < cnt) packed = new Float64Array(cnt * 2);
      for (let j = 0; j < cnt; j++) packed[j] = idxArr[s0 + j] * 1048576 + j;
      const sub = packed.subarray(0, cnt);
      sub.sort();
      let line = '', prev = -1;
      for (let j = 0; j < cnt; j++) {
        const pk = sub[j];
        const pos = (pk / 1048576) | 0;
        line += commas[prev < 0 ? pos : pos - prev] + cellArr[s0 + (pk - pos * 1048576)];
        prev = pos;
      }
      line += commas[prev < 0 ? (ncols > 0 ? ncols - 1 : 0) : ncols - 1 - prev] + '\n';
      buf += line;
    } else {
      if (dirty && cnt < ncols) {
        const ps = starts[r - 1];
        for (let j = ps; j < s0; j++) cells[idxArr[j]] = '';
      }
      dirty = false;
      for (let j = s0; j < e; j++) cells[idxArr[j]] = cellArr[j];
      buf += cells.join(',') + '\n';
      if (cnt < ncols) {
        for (let j = s0; j < e; j++) cells[idxArr[j]] = '';
      } else dirty = true;
    }
    if (buf.length > FLUSH_AT) { writeSync(fd, buf); buf = ''; }
  }
  if (buf) writeSync(fd, buf);
}
closeSync(fd);
