"use strict";

const AROUND = 2, SHOWN = 300, MOST = 4_000_000;

function lines(before, after) {
  const cut = (t) => { const l = t.split("\n"); if (l[l.length - 1] === "") l.pop(); return l; };
  const a = cut(before), b = cut(after), out = [];
  let top = 0, end = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top += 1;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const x = a.slice(top, a.length - end), y = b.slice(top, b.length - end);
  for (let i = 0; i < top; i++) out.push([" ", i + 1, a[i]]);
  if (x.length * y.length > MOST) { x.forEach((l, i) => out.push(["-", top + i + 1, l])); y.forEach((l, i) => out.push(["+", top + i + 1, l])); } else {
    const w = y.length + 1, best = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i * w + j] = x[i] === y[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) { out.push([" ", top + j + 1, x[i]]); i += 1; j += 1; } else if (i < x.length && (j >= y.length || best[(i + 1) * w + j] >= best[i * w + j + 1])) { out.push(["-", top + i + 1, x[i]]); i += 1; } else { out.push(["+", top + j + 1, y[j]]); j += 1; }
    }
  }
  for (let k = b.length - end; k < b.length; k++) out.push([" ", k + 1, b[k]]);
  return out;
}

function change(before, after) {
  const all = lines(before, after), near = new Set();
  let plus = 0, minus = 0;
  all.forEach((l, i) => { if (l[0] === " ") return; if (l[0] === "+") plus += 1; else minus += 1; for (let k = Math.max(0, i - AROUND); k <= Math.min(all.length - 1, i + AROUND); k++) near.add(k); });
  const rows = [];
  let last = -1;
  for (const i of [...near].sort((p, q) => p - q)) {
    if (i !== last + 1) {
      let k = i - 1;
      while (k > last && !(all[k][0] !== "-" && /^[A-Za-z_$@#<]/.test(all[k][2]))) k -= 1;
      rows.push(["~", "", k > last ? all[k][2].trim().slice(0, 120) : "…"]);
    }
    rows.push([all[i][0], all[i][1], all[i][2].slice(0, 400)]);
    last = i;
  }
  const over = rows.length - SHOWN;
  return { plus, minus, rows: over > 0 ? [...rows.slice(0, SHOWN), ["~", "", `${over} more line${over > 1 ? "s" : ""}: open it side by side to see them all`]] : rows };
}

module.exports = { lines, change };
