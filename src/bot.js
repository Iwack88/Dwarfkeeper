import { ROOMS, TILE_TYPES } from 'dk/config.js';
import { getTile } from 'dk/grid.js';
import { findPath, distanceMap } from 'dk/pathfinding.js';
import { dwarfTile } from 'dk/creatures.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function createEnemyBot(grid) {
  return {
    owner: 'enemy',
    gold: countEnemyGold(grid),
    diggers: 2,
    porters: 1,
    bedrooms: 0,
    treasuryTiles: 0,
    infirmaryBeds: 0,
    lastAction: 'Aufbau',
    pendingRoom: null,
    roomTargets: [],
    roomProgress: new Map(),
      roomReservations: new Set(),
      goldTargets: new Set(),
      roomDirectionIndex: 0,
      roomAnchor: grid.enemyBase ? { x: grid.enemyBase.x + 4, y: grid.enemyBase.y + 4 } : null,
  };
}

export function countEnemyGold(grid) {
  let gold = 0;
  for (const row of grid.tiles) {
      for (const tile of row) {
        if (tile.owner === 'enemy' && tile.type === 'enemy_throne_hall') gold += tile.stored?.gold ?? 0;
      }
  }
  return gold;
}

function takeEnemyGold(grid, amount) {
  let left = amount;
  for (const row of grid.tiles) {
      for (const tile of row) {
        if (left <= 0) break;
        if (tile.owner !== 'enemy' || tile.type !== 'enemy_throne_hall') continue;
        const take = Math.min(left, tile.stored?.gold ?? 0);
        tile.stored.gold -= take;
        left -= take;
      }
  }
  return left === 0;
}

function addEnemyGold(grid, amount) {
  let left = amount;
  for (const row of grid.tiles) {
      for (const tile of row) {
        if (left <= 0) break;
        if (tile.owner !== 'enemy' || tile.type !== 'enemy_throne_hall') continue;
        const cap = ROOMS.enemy_throne_hall.capacity.gold;
        const put = Math.min(left, cap - (tile.stored?.gold ?? 0));
        tile.stored.gold = (tile.stored.gold ?? 0) + put;
        left -= put;
      }
  }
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

function findEnemyRoomRectangles(grid, bot, amount) {
  const candidates = [];
  for (let y = 1; y < grid.size - amount; y++) {
    for (let x = 1; x < grid.size - amount; x++) {
      if (Math.max(Math.abs(x - grid.enemyBase.x), Math.abs(y - grid.enemyBase.y)) > 16) continue;
      const rect = [
        { x, y }, { x: x + 1, y }, { x, y: y + 1 }, { x: x + 1, y: y + 1 },
      ];
      if (!rect.every((c) => {
        const tile = getTile(grid, c.x, c.y);
        return tile && ['earth', 'rock', 'gold', 'empty'].includes(tile.type);
      })) continue;
      const adjacent = rect.some((c) => DIRS.some(([dx, dy]) => {
        const n = getTile(grid, c.x + dx, c.y + dy);
        return n && (n.owner === bot.owner || n.type === 'enemy_claimed');
      }));
      if (adjacent) candidates.push(rect);
    }
  }
  const directions = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ];
  const direction = directions[bot.roomDirectionIndex % directions.length];
  candidates.sort((a, b) => {
    const ac = a[0];
    const bc = b[0];
    const anchor = bot.roomAnchor ?? { x: grid.enemyBase.x + 4, y: grid.enemyBase.y + 4 };
    const ad = (ac.x - anchor.x) * direction.x + (ac.y - anchor.y) * direction.y;
    const bd = (bc.x - anchor.x) * direction.x + (bc.y - anchor.y) * direction.y;
    if (ad !== bd) return bd - ad;
    return (Math.abs(ac.x - anchor.x) + Math.abs(ac.y - anchor.y)) -
      (Math.abs(bc.x - anchor.x) + Math.abs(bc.y - anchor.y));
  });
  return candidates;
}

export function botBuildRoom(bot, grid, roomType) {
  const room = ROOMS[roomType];
  if (!room || bot.gold < room.costPerTile.gold * 4) return false;
  if (!takeEnemyGold(grid, room.costPerTile.gold * 4)) return false;
  const candidates = findEnemyRoomRectangles(grid, bot, 2);
  if (!candidates.length) return false;
  bot.pendingRoom = roomType;
  bot.roomTargets = candidates[0];
  bot.roomProgress = new Map(bot.roomTargets.map((c) => [`${c.x}/${c.y}`, 'dig']));
  bot.roomReservations = new Set();
  bot.gold -= room.costPerTile.gold * 4;
  bot.roomDirectionIndex = (bot.roomDirectionIndex + 1) % 4;
  bot.lastAction = `${room.name} gebaut`;
  return true;
}

export function botDecide(bot, grid) {
  bot.gold = countEnemyGold(grid);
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

function findAdjacentWalkable(grid, from, target) {
  for (const [dx, dy] of DIRS) {
    const c = { x: target.x + dx, y: target.y + dy };
    const tile = getTile(grid, c.x, c.y);
    if (!tile) continue;
    if (['empty', 'enemy_claimed'].includes(tile.type) || TILE_TYPES[tile.type].kind === 'room') {
      const path = findPath(grid, from, c);
      if (path) return c;
    }
  }
  return null;
}

export function updateEnemyBot(bot, grid, units, dt) {
  bot.gold = countEnemyGold(grid);
  if (!bot.pendingRoom && bot.gold < 40) {
    const diggers = units.filter((d) => d.role === 'digger' && d.status === 'ready');
    for (const dwarf of diggers) {
      let best = null;
      let bestDistance = Infinity;
      for (let y = 0; y < grid.size; y++) {
        for (let x = 0; x < grid.size; x++) {
          const tile = getTile(grid, x, y);
          if (!tile || tile.type !== 'gold') continue;
          const key = `${x}/${y}`;
          if (bot.goldTargets.has(key)) continue;
          const distance = Math.hypot(x - grid.enemyBase.x, y - grid.enemyBase.y);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = { x, y };
          }
        }
      }
      if (!best) break;
      const stand = findAdjacentWalkable(grid, dwarfTile(dwarf), best);
      if (!stand) continue;
      const path = findPath(grid, dwarfTile(dwarf), stand);
      if (!path) continue;
      bot.goldTargets.add(`${best.x}/${best.y}`);
      dwarf.task = { type: 'botGold', target: best, progress: 0 };
      dwarf.path = path;
      dwarf.status = 'working';
      dwarf.owner = 'enemy';
    }
  }

  if (bot.pendingRoom && bot.roomTargets.length) {
    const diggers = units.filter((d) => d.role === 'digger' && d.status === 'ready');
    for (const dwarf of diggers) {
      const target = bot.roomTargets.find((c) => {
        const key = `${c.x}/${c.y}`;
        if (bot.roomProgress.get(`${c.x}/${c.y}`) === 'done') return false;
        if (bot.roomReservations.has(key)) return false;
        const tile = getTile(grid, c.x, c.y);
        if (!tile) return false;
        if (tile.type === 'enemy_claimed') return false;
        if (tile.type === 'empty') return !!findPath(grid, dwarfTile(dwarf), c);
        return !!findAdjacentWalkable(grid, dwarfTile(dwarf), c);
      });
      if (!target) break;
      const tile = getTile(grid, target.x, target.y);
      if (!tile) continue;
      let path;
      if (tile.type === 'enemy_claimed') {
        bot.roomProgress.set(`${target.x}/${target.y}`, 'done');
        continue;
      }
      if (tile.type === 'empty') {
        path = findPath(grid, dwarfTile(dwarf), target);
      } else {
        const stand = findAdjacentWalkable(grid, dwarfTile(dwarf), target);
        if (!stand) continue;
        path = findPath(grid, dwarfTile(dwarf), stand);
      }
      if (!path) continue;
      bot.roomReservations.add(`${target.x}/${target.y}`);
      dwarf.task = { type: 'botRoom', target, phase: 'moving', progress: 0 };
      dwarf.path = path;
      dwarf.status = 'working';
      dwarf.owner = 'enemy';
    }
  }

  for (const dwarf of units) {
    const task = dwarf.task;
    if (!task || task.type !== 'botGold') continue;
    if (dwarf.path.length) continue;
    task.progress += dt;
    if (task.progress < 7.5) continue;
    const tile = getTile(grid, task.target.x, task.target.y);
    if (tile?.type === 'gold') {
      grid.tiles[task.target.y][task.target.x] = { type: 'empty', owner: 'enemy', stored: {}, reserved: {} };
      addEnemyGold(grid, 10);
    }
    bot.goldTargets.delete(`${task.target.x}/${task.target.y}`);
    dwarf.task = null;
    dwarf.status = 'ready';
  }

  for (const dwarf of units) {
    const task = dwarf.task;
    if (!task || task.type !== 'botRoom') continue;
    if (task.phase === 'claiming') continue;
    if (dwarf.path.length) continue;
    const tile = getTile(grid, task.target.x, task.target.y);
    if (!tile) continue;
    if (tile.type === 'enemy_claimed') {
      bot.roomProgress.set(`${task.target.x}/${task.target.y}`, 'done');
      bot.roomReservations.delete(`${task.target.x}/${task.target.y}`);
      bot.roomReservations.delete(`${task.target.x}/${task.target.y}`);
      dwarf.task = null;
      dwarf.status = 'ready';
      continue;
    }
    if (tile.type !== 'empty') {
      task.progress += dt;
      if (task.progress < (TILE_TYPES[tile.type].digTime ?? 5) / 2) continue;
      grid.tiles[task.target.y][task.target.x] = { type: 'empty', owner: 'enemy', stored: {}, reserved: {} };
    }
    const path = findPath(grid, dwarfTile(dwarf), task.target);
    if (path) {
      dwarf.path = path;
      task.phase = 'claiming';
      task.progress = 0;
      return;
    }
  }

  for (const dwarf of units) {
    const task = dwarf.task;
    if (!task || task.type !== 'botRoom' || task.phase !== 'claiming') continue;
    if (dwarf.path.length) continue;
    task.progress += dt;
    if (task.progress < 5) continue;
    const tile = getTile(grid, task.target.x, task.target.y);
    if (tile?.type === 'empty') {
      grid.tiles[task.target.y][task.target.x] = {
        type: 'enemy_claimed',
        owner: 'enemy',
        stored: {},
        reserved: {},
      };
    }
    bot.roomProgress.set(`${task.target.x}/${task.target.y}`, 'done');
    dwarf.task = null;
    dwarf.status = 'ready';
  }

  if (bot.pendingRoom && [...bot.roomProgress.values()].every((phase) => phase === 'done')) {
    const room = ROOMS[bot.pendingRoom];
    for (const c of bot.roomTargets) {
      grid.tiles[c.y][c.x] = {
        type: room.tileType,
        owner: 'enemy',
        stored: {},
        reserved: {},
      };
      if (bot.pendingRoom === 'bedroom') {
        grid.tiles[c.y][c.x].bed = null;
        grid.tiles[c.y][c.x].bedReserved = null;
      }
    }
    bot.pendingRoom = null;
    bot.roomTargets = [];
    bot.roomProgress = new Map();
  }
}
