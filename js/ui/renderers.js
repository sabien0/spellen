// Per-game board drawing. A renderer builds the static board (cells, block/region lines,
// Kakuro sum cells) in a CSS grid and returns the cell elements; paintBoard updates the
// dynamic state (values, pencil marks, selection, check marks, hint) on those same elements,
// so running animations on a cell are not interrupted by a repaint.

// Thick inner lines: Sudoku around 3x3 blocks, Suguru between regions.
export function edgeClasses(puzzle, r, c) {
  const { game, rows, cols, regions } = puzzle;
  const out = [];
  if (game === 'sudoku') {
    const box = Math.round(Math.sqrt(cols));
    if (c % box === box - 1 && c < cols - 1) out.push('edge-r');
    if (r % box === box - 1 && r < rows - 1) out.push('edge-b');
  } else if (game === 'suguru' && regions) {
    if (c < cols - 1 && regions[r][c] !== regions[r][c + 1]) out.push('edge-r');
    if (r < rows - 1 && regions[r][c] !== regions[r + 1][c]) out.push('edge-b');
  }
  return out;
}

// Pencil marks in a 3x3 grid: mark d sits in slot d (1 top-left .. 9 bottom-right).
export function pencilHtml(marks) {
  if (!marks || marks.size === 0) return '';
  let slots = '';
  for (let d = 1; d <= 9; d++) slots += `<span>${marks.has(d) ? d : ''}</span>`;
  return `<span class="pm">${slots}</span>`;
}

export function cellHtml(value, marks) {
  return value !== null ? `<span class="v">${value}</span>` : pencilHtml(marks);
}

function buildGrid({ el, puzzle }, decorate) {
  const { rows, cols, blocked } = puzzle;
  el.textContent = '';
  el.style.setProperty('--cols', cols);
  el.style.setProperty('--rows', rows);
  el.style.aspectRatio = `${cols} / ${rows}`;
  const cells = [];
  for (let r = 0; r < rows; r++) {
    const row = [];
    for (let c = 0; c < cols; c++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.r = r;
      cell.dataset.c = c;
      if (c === cols - 1) cell.classList.add('end-c');
      if (r === rows - 1) cell.classList.add('end-r');
      if (blocked && blocked[r][c]) cell.classList.add('block');
      cell.classList.add(...edgeClasses(puzzle, r, c));
      if (decorate) decorate(cell, r, c);
      el.append(cell);
      row.push(cell);
    }
    cells.push(row);
  }
  return cells;
}

// Kakuro sum cells: diagonal line, down-sum bottom-left, across-sum top-right.
function kakuroClues(ctx) {
  const cells = buildGrid(ctx);
  for (const { r, c, down, across } of ctx.puzzle.clues || []) {
    const cell = cells[r][c];
    cell.classList.add('clue');
    if (down) cell.insertAdjacentHTML('beforeend', `<span class="sum sum-down">${down}</span>`);
    if (across) cell.insertAdjacentHTML('beforeend', `<span class="sum sum-across">${across}</span>`);
    const parts = [down && `omlaag ${down}`, across && `opzij ${across}`].filter(Boolean);
    cell.setAttribute('aria-label', `som ${parts.join(', ')}`);
  }
  return cells;
}

// renderers[gameId]({ el, puzzle }) -> cells[r][c]
export const renderers = {
  sudoku: (ctx) => buildGrid(ctx),
  binair: (ctx) => buildGrid(ctx),
  suguru: (ctx) => buildGrid(ctx),
  kakuro: kakuroClues,
};

const painted = new WeakMap(); // cell -> last content html
const sameCell = (a, r, c) => !!a && a[0] === r && a[1] === c;

export function paintBoard(cells, session) {
  const { puzzle, board, pencil, selected, checkMarks, hint } = session;
  const selValue = selected ? board[selected[0]][selected[1]] : null;
  // Binair would light up half the board; the soft same-value marking is for digit puzzles.
  const showSame = puzzle.game !== 'binair' && selValue !== null;
  const hintCell = hint && hint.stage >= 1 && hint.step ? hint.step.cell : null;
  for (let r = 0; r < puzzle.rows; r++) {
    for (let c = 0; c < puzzle.cols; c++) {
      const el = cells[r][c];
      if (puzzle.blocked && puzzle.blocked[r][c]) continue;
      const v = board[r][c];
      const editable = session.isEditable(r, c);
      const isSel = sameCell(selected, r, c);
      const cl = el.classList;
      cl.toggle('given', !editable);
      cl.toggle('filled', editable && v !== null);
      cl.toggle('selected', isSel);
      cl.toggle('same', showSame && !isSel && v === selValue);
      cl.toggle('wrong', checkMarks.has(`${r},${c}`));
      cl.toggle('hint', sameCell(hintCell, r, c));
      const html = cellHtml(v, pencil[r][c]);
      if (painted.get(el) !== html) {
        el.innerHTML = html;
        painted.set(el, html);
      }
    }
  }
}
