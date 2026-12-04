// Small text-diff helpers: line hunks, word alignment and edit distance.

const MAX_CELLS = 4_000_000;

/** Longest-common-subsequence alignment of two arrays. Returns ops [{ op: '=', '-', '+', v }]. */
export function lcsOps(a, b) {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const ops = [];
  for (let i = 0; i < start; i++) ops.push({ op: '=', v: a[i] });
  const ma = a.slice(start, endA);
  const mb = b.slice(start, endB);
  if (ma.length * mb.length > MAX_CELLS) {
    for (const v of ma) ops.push({ op: '-', v });
    for (const v of mb) ops.push({ op: '+', v });
  } else if (ma.length && mb.length) {
    const n = ma.length;
    const m = mb.length;
    const w = m + 1;
    const dp = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = ma[i] === mb[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (ma[i] === mb[j]) {
        ops.push({ op: '=', v: ma[i] });
        i++;
        j++;
      } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) {
        ops.push({ op: '-', v: ma[i++] });
      } else {
        ops.push({ op: '+', v: mb[j++] });
      }
    }
    while (i < n) ops.push({ op: '-', v: ma[i++] });
    while (j < m) ops.push({ op: '+', v: mb[j++] });
  } else {
    for (const v of ma) ops.push({ op: '-', v });
    for (const v of mb) ops.push({ op: '+', v });
  }
  for (let i = endA; i < a.length; i++) ops.push({ op: '=', v: a[i] });
  return ops;
}

/**
 * Line diff. Returns hunks [{ aStart, aLines, bStart, bLines }] with 0-based starts.
 */
export function diffLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const ops = lcsOps(a, b);
  const hunks = [];
  let ia = 0;
  let ib = 0;
  let cur = null;
  for (const o of ops) {
    if (o.op === '=') {
      if (cur) {
        hunks.push(cur);
        cur = null;
      }
      ia++;
      ib++;
      continue;
    }
    if (!cur) cur = { aStart: ia, aLines: [], bStart: ib, bLines: [] };
    if (o.op === '-') {
      cur.aLines.push(o.v);
      ia++;
    } else {
      cur.bLines.push(o.v);
      ib++;
    }
  }
  if (cur) hunks.push(cur);
  return hunks;
}

export function wordsOf(text) {
  return String(text).split(/\s+/).filter(Boolean);
}

/** Levenshtein distance, giving up (returning cap) once it is known to be >= cap. */
export function levenshtein(a, b, cap = Infinity) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) >= cap) return cap;
  const m = b.length;
  let prev = new Array(m + 1);
  let cur = new Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin >= cap) return cap;
    [prev, cur] = [cur, prev];
  }
  return Math.min(prev[m], cap);
}
