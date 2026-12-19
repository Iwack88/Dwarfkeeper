import { GRID_SIZE } from './config.js';

export function createGrid(size = GRID_SIZE) {
  const tiles = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      row.push({ type: 'grass' });
    }
    tiles.push(row);
  }
  scatter(tiles, size, 'stone', 0.06);
  scatter(tiles, size, 'tree', 0.1);
  scatter(tiles, size, 'water', 0.04);
  return { size, tiles };
}

function scatter(tiles, size, type, density) {
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (tiles[y][x].type === 'grass' && Math.random() < density) {
        tiles[y][x].type = type;
      }
    }
  }
}

export function inBounds(grid, x, y) {
  return x >= 0 && y >= 0 && x < grid.size && y < grid.size;
}

export function getTile(grid, x, y) {
  return inBounds(grid, x, y) ? grid.tiles[y][x] : null;
}
