import { ROOMS, TILE_TYPES } from 'dk/config.js';
import { getTile } from 'dk/grid.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function createEnemyBot(grid) {
  return {
    owner: 'enemy',
    gold: 200,
    diggers: 2,
    porters: 1,
    bedrooms: 0,
    treasuryTiles: 0,
    infirmaryBeds: 0,
    lastAction: 'Aufbau',
  };
}

function countBotRooms(grid, bot, roomType) {
  let count = 0;
  for (const row of grid.tiles) {
    for (const tile of row) {
      if (tile.owner === bot.owner && TILE_TYPES[tile.type].room === roomType) count++;
    }
  }
  return count;
}

function findEnemyClaimedClusters(grid, bot, amount) {
  const candidates = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (grid.tiles[y][x].type !== 'enemy_claimed') continue;
      if (Math.max(Math.abs(x - grid.enemyBase.x), Math.abs(y - grid.enemyBase.y)) > 14) continue;
      const cluster = [];
      const seen = new Set();
      const queue = [{ x, y }];
      while (queue.length && cluster.length < amount) {
        const c = queue.shift();
        const key = c.y * grid.size + c.x;
        if (seen.has(key)) continue;
        seen.add(key);
        const tile = getTile(grid, c.x, c.y);
        if (!tile || tile.type !== 'enemy_claimed') continue;
        cluster.push(c);
        for (const [dx, dy] of DIRS) queue.push({ x: c.x + dx, y: c.y + dy });
      }
      if (cluster.length >= amount) candidates.push(cluster.slice(0, amount));
    }
  }
  return candidates;
}

export function botBuildRoom(bot, grid, roomType) {
  const room = ROOMS[roomType];
  if (!room || bot.gold < room.costPerTile.gold * 4) return false;
  const candidates = findEnemyClaimedClusters(grid, bot, 4);
  if (!candidates.length) return false;
  const tiles = candidates[0];
  bot.gold -= room.costPerTile.gold * tiles.length;
  for (const c of tiles) {
    const tile = { type: room.tileType, owner: bot.owner, stored: {}, reserved: {} };
    if (roomType === 'bedroom') {
      tile.bed = null;
      tile.bedReserved = null;
    }
    if (roomType === 'infirmary') {
      tile.patientBed = null;
      tile.patientBedReserved = null;
    }
    if (roomType === 'treasury') {
      tile.stored.gold = 0;
    }
    grid.tiles[c.y][c.x] = tile;
  }
  if (roomType === 'bedroom') bot.bedrooms = countBotRooms(grid, bot, 'bedroom') / 4;
  if (roomType === 'treasury') bot.treasuryTiles = countBotRooms(grid, bot, 'treasury');
  if (roomType === 'infirmary') bot.infirmaryBeds = countBotRooms(grid, bot, 'infirmary') / 4;
  bot.lastAction = `${room.name} gebaut`;
  return true;
}

export function botDecide(bot, grid) {
  const bedCount = countBotRooms(grid, bot, 'bedroom');
  bot.bedrooms = bedCount / 4;
  const treasuryCount = countBotRooms(grid, bot, 'treasury');
  bot.treasuryTiles = treasuryCount;
  const infirmaryCount = countBotRooms(grid, bot, 'infirmary');
  bot.infirmaryBeds = infirmaryCount / 4;

  if (bedCount < 4) return botBuildRoom(bot, grid, 'bedroom') ? 'Schlafraum gebaut' : 'Keine Schlafraum-Fläche';
  if (treasuryCount < 4) return botBuildRoom(bot, grid, 'treasury') ? 'Lager gebaut' : 'Keine Lager-Fläche';
  if (infirmaryCount === 0) return botBuildRoom(bot, grid, 'infirmary') ? 'Lazarett gebaut' : 'Keine Lazarett-Fläche';
  bot.lastAction = 'Wirtschaft stabil';
  return bot.lastAction;
}
