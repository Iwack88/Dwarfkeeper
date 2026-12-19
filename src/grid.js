import { GRID_SIZE, BASE_SIZE } from './config.js';

export function createGrid(size = GRID_SIZE) {
  const tiles = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      row.push({ type: 'earth' });
    }
    tiles.push(row);
  }
  const start = Math.floor((size - BASE_SIZE) / 2);
  for (let y = start; y < start + BASE_SIZE; y++) {
    for (let x = start; x < start + BASE_SIZE; x++) {
      tiles[y][x].type = 'floor';
    }
  }
  return { size, tiles };
}

export function inBounds(grid, x, y) {
  return x >= 0 && y >= 0 && x < grid.size && y < grid.size;
}

export function getTile(grid, x, y) {
  return inBounds(grid, x, y) ? grid.tiles[y][x] : null;
}
