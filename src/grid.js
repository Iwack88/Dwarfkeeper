import { GRID_SIZE, BASE_SIZE, TILE_TYPES, DIG_RESULT, CLAIM_FROM, CLAIM_RESULT, ROOM_BASE } from './config.js';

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
      tiles[y][x].type = 'claimed';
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

export function kindOf(tile) {
  return TILE_TYPES[tile.type].kind;
}

export function canDig(tile) {
  return kindOf(tile) === 'minable';
}

// Liefert die erzeugte Ressource (oder null); das Tile wird leer
export function dig(tile) {
  if (!canDig(tile)) return null;
  const resource = TILE_TYPES[tile.type].resource ?? null;
  tile.type = DIG_RESULT;
  return resource;
}

export function canClaim(tile) {
  return tile.type === CLAIM_FROM;
}

export function claim(tile) {
  if (!canClaim(tile)) return false;
  tile.type = CLAIM_RESULT;
  return true;
}

export function canBuildRoom(tile) {
  return tile.type === ROOM_BASE;
}
