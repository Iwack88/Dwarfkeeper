import { ROOMS } from 'dk/config.js';
import { getTile } from 'dk/grid.js';

export function buildableRooms() {
  return Object.entries(ROOMS).filter(([, r]) => r.buildable);
}

// Gebaut werden kann nur auf eroberten Tiles (Typ 'claimed')
export function buildableTiles(grid, rect) {
  const out = [];
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      const tile = getTile(grid, x, y);
      if (tile && tile.type === 'claimed') out.push({ x, y });
    }
  }
  return out;
}

export function costFor(roomType, tileCount) {
  const cost = {};
  for (const [res, per] of Object.entries(ROOMS[roomType].costPerTile)) cost[res] = per * tileCount;
  return cost;
}

function canAfford(stock, cost) {
  return Object.entries(cost).every(([res, n]) => (stock[res] ?? 0) >= n);
}

// Nimmt die Ressourcen aus den Lagerräumen und dem Gesamtlager
function spend(grid, stock, cost) {
  for (const [res, n] of Object.entries(cost)) {
    let left = n;
    for (const row of grid.tiles) {
      for (const tile of row) {
        if (!left) break;
        const have = tile.stored?.[res] ?? 0;
        if (!have) continue;
        const take = Math.min(have, left);
        tile.stored[res] -= take;
        left -= take;
      }
    }
    stock[res] -= n;
  }
}

// Baut so viele Tiles, wie bezahlbar sind. Liefert { built, wanted }.
export function buildRoom(grid, stock, roomType, rect) {
  const tiles = buildableTiles(grid, rect);
  let n = tiles.length;
  const minimum = ROOMS[roomType].minTiles ?? 0;
  if (n > 0 && n < minimum) return { built: 0, wanted: tiles.length };
  while (n > 0 && !canAfford(stock, costFor(roomType, n))) n--;
  if (n === 0) return { built: 0, wanted: tiles.length };
  spend(grid, stock, costFor(roomType, n));
  for (const c of tiles.slice(0, n)) {
    const tile = grid.tiles[c.y][c.x];
    tile.type = ROOMS[roomType].tileType;
    if (Object.keys(ROOMS[roomType].capacity).length) {
      tile.stored = {};
      tile.reserved = {};
    }
    if (ROOMS[roomType].mushroomSlotsPerTile) {
      tile.mushroomGrowth = 0;
      tile.mushroomReady = false;
      tile.mushroomReserved = null;
    }
    if (ROOMS[roomType].infirmaryTilesPerBed) {
      tile.patientBed = null;
      tile.patientBedReserved = null;
    }
    if (ROOMS[roomType].breweryTilesPerBarrel) {
      tile.supplied = false;
      tile.brewProgress = 0;
      tile.beerReady = false;
      tile.barrelReserved = null;
    }
    if (ROOMS[roomType].tavernTilesPerTable) {
      tile.beer = false;
      tile.tableReserved = null;
    }
    tile.bed = null;
    tile.bedReserved = null;
  }
  return { built: n, wanted: tiles.length };
}
