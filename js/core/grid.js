export function emptyGrid(rows, cols, fill = null) {
  return Array.from({ length: rows }, () => Array(cols).fill(fill));
}

export function cloneGrid(g) {
  return g.map((row) => row.slice());
}

function around(deltas, r, c, rows, cols) {
  const out = [];
  for (const [dr, dc] of deltas) {
    const nr = r + dr, nc = c + dc;
    if (nr >= 0 && nr < rows && nc >= 0 && nc < cols) out.push([nr, nc]);
  }
  return out;
}

export function neighbors8(r, c, rows, cols) {
  return around([[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]], r, c, rows, cols);
}

export function neighbors4(r, c, rows, cols) {
  return around([[-1, 0], [0, -1], [0, 1], [1, 0]], r, c, rows, cols);
}
