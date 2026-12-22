import { GRID_SIZE, BASE_SIZE, TILE_TYPES, GOLD_SHARE, GOLD_CLUSTER_MIN, GOLD_CLUSTER_MAX, THRONE_SIZE, THRONE_CORE_SIZE, START_GOLD, ROOMS, THRONE_MAX_HP, RESOURCES, DIG_RESULT, CLAIM_FROM, CLAIM_RESULT, ROOM_BASE } from 'dk/config.js';

export function createGrid(size = GRID_SIZE) {
  const tiles = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      row.push({ type: 'earth' });
    }
    tiles.push(row);
  }
  const corners = [
    { x: 4, y: 4 },
    { x: size - 4 - BASE_SIZE, y: 4 },
    { x: 4, y: size - 4 - BASE_SIZE },
    { x: size - 4 - BASE_SIZE, y: size - 4 - BASE_SIZE },
  ];
  const playerCorner = Math.floor(Math.random() * corners.length);
  const enemyCorner = (playerCorner + 2) % corners.length;
  const playerBase = corners[playerCorner];
  const enemyBase = corners[enemyCorner];

  for (let y = playerBase.y; y < playerBase.y + BASE_SIZE; y++) {
    for (let x = playerBase.x; x < playerBase.x + BASE_SIZE; x++) {
      tiles[y][x] = { type: 'claimed', owner: 'player' };
    }
  }

  const tStart = { x: playerBase.x + (BASE_SIZE - THRONE_SIZE) / 2, y: playerBase.y + (BASE_SIZE - THRONE_SIZE) / 2 };
  tStart.x = Math.floor(tStart.x);
  tStart.y = Math.floor(tStart.y);
  const coreStart = { x: tStart.x + (THRONE_SIZE - THRONE_CORE_SIZE) / 2, y: tStart.y + (THRONE_SIZE - THRONE_CORE_SIZE) / 2 };
  coreStart.x = Math.floor(coreStart.x);
  coreStart.y = Math.floor(coreStart.y);
  const coreEnd = { x: coreStart.x + THRONE_CORE_SIZE, y: coreStart.y + THRONE_CORE_SIZE };
  for (let y = tStart.y; y < tStart.y + THRONE_SIZE; y++) {
    for (let x = tStart.x; x < tStart.x + THRONE_SIZE; x++) {
      const isThrone = x >= coreStart.x && x < coreEnd.x && y >= coreStart.y && y < coreEnd.y;
      tiles[y][x] = {
        type: isThrone ? 'throne' : 'throne_hall',
        owner: 'player',
        stored: {},
        reserved: {},
      };
      if (isThrone) tiles[y][x].throneHp = THRONE_MAX_HP;
    }
  }
  let gold = START_GOLD;
  for (let y = tStart.y; y < tStart.y + THRONE_SIZE && gold > 0; y++) {
    for (let x = tStart.x; x < tStart.x + THRONE_SIZE && gold > 0; x++) {
      if (x >= coreStart.x && x < coreEnd.x && y >= coreStart.y && y < coreEnd.y) continue;
      const put = Math.min(gold, ROOMS.throne_hall.capacity.gold);
      tiles[y][x].stored.gold = put;
      gold -= put;
    }
  }

  for (let y = enemyBase.y; y < enemyBase.y + BASE_SIZE; y++) {
    for (let x = enemyBase.x; x < enemyBase.x + BASE_SIZE; x++) {
      tiles[y][x] = { type: 'enemy_claimed', owner: 'enemy' };
    }
  }
  const enemyThroneStart = { x: enemyBase.x + 2, y: enemyBase.y + 2 };
  const enemyCoreStart = { x: enemyThroneStart.x + 1, y: enemyThroneStart.y + 1 };
  for (let y = enemyThroneStart.y; y < enemyThroneStart.y + THRONE_SIZE; y++) {
    for (let x = enemyThroneStart.x; x < enemyThroneStart.x + THRONE_SIZE; x++) {
      const isThrone = x >= enemyCoreStart.x && x < enemyCoreStart.x + 2 && y >= enemyCoreStart.y && y < enemyCoreStart.y + 2;
      const isGoldRing = !isThrone;
      tiles[y][x] = {
        type: isThrone ? 'enemy_throne' : 'enemy_throne_hall',
        owner: 'enemy',
        stored: {},
        reserved: {},
      };
      if (isThrone) {
        tiles[y][x].throneHp = THRONE_MAX_HP;
      } else if (isGoldRing) {
        tiles[y][x].stored.gold = 10;
      }
    }
  }
  // Zufälliges Tor nahe der Basis (3x3 Raum)
  const gateSize = 3;
  const gateCharges = {
    digger: ROOMS.gate.recruitCharges.digger,
    porter: ROOMS.gate.recruitCharges.porter,
    drunkard: ROOMS.gate.recruitCharges.drunkard,
  };
  const gateCandidates = [
    { x: playerBase.x - gateSize - 6, y: playerBase.y + Math.floor((BASE_SIZE - gateSize) / 2) },
    { x: playerBase.x + BASE_SIZE + 6, y: playerBase.y + Math.floor((BASE_SIZE - gateSize) / 2) },
    { x: playerBase.x + Math.floor((BASE_SIZE - gateSize) / 2), y: playerBase.y - gateSize - 6 },
    { x: playerBase.x + Math.floor((BASE_SIZE - gateSize) / 2), y: playerBase.y + BASE_SIZE + 6 },
  ].filter((c) => c.x >= 1 && c.y >= 1 && c.x + gateSize < size - 1 && c.y + gateSize < size - 1);
  const gatePos = gateCandidates[Math.floor(Math.random() * gateCandidates.length)];
  let gx = gatePos.x;
  let gy = gatePos.y;
  for (let y = gy; y < gy + gateSize; y++) {
    for (let x = gx; x < gx + gateSize; x++) {
      tiles[y][x] = {
        type: 'gate',
        gateLevel: 1,
        gateCharges,
      };
    }
  }
  scatterClusters(tiles, size, 'gold', GOLD_SHARE, GOLD_CLUSTER_MIN, GOLD_CLUSTER_MAX);
  return {
    size,
    tiles,
    playerBase,
    enemyBase,
    playerThroneStart: tStart,
    enemyThroneStart,
  };
}

// Verwandelt `share` aller Erd-Tiles in zusammenhängende Cluster (Größe min..max) des Typs
function scatterClusters(tiles, size, type, share, min, max) {
  const earth = [];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (tiles[y][x].type === 'earth') earth.push({ x, y });
  let remaining = Math.round(earth.length * share);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const owner = new Map(); // Tile-Key -> Cluster-Nr., damit Cluster sich nicht berühren
  let clusterId = 0;
  // Frei: Erde, und kein Nachbar gehört zu einem anderen Cluster
  const free = (x, y, id) => {
    if (x < 0 || y < 0 || x >= size || y >= size || tiles[y][x].type !== 'earth') return false;
    return dirs.every(([dx, dy]) => {
      const o = owner.get((y + dy) * size + x + dx);
      return o === undefined || o === id;
    });
  };
  let guard = remaining * 20;
  while (remaining > 0 && guard-- > 0) {
    const seed = earth[Math.floor(Math.random() * earth.length)];
    if (!free(seed.x, seed.y, 0)) continue;
    const target = Math.min(remaining, min + Math.floor(Math.random() * (max - min + 1)));
    const id = ++clusterId;
    const frontier = [seed];
    let placed = 0;
    while (frontier.length && placed < target) {
      const c = frontier.splice(Math.floor(Math.random() * frontier.length), 1)[0];
      if (!free(c.x, c.y, id)) continue;
      tiles[c.y][c.x].type = type;
      owner.set(c.y * size + c.x, id);
      placed++;
      for (const [dx, dy] of dirs) frontier.push({ x: c.x + dx, y: c.y + dy });
    }
    remaining -= placed;
  }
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
  return tile.type === CLAIM_FROM || tile.type === 'gate';
}

export function claim(tile) {
  if (!canClaim(tile)) return false;
  if (tile.type === 'gate') {
    tile.type = 'gate_owned';
    tile.gateOwned = true;
  } else {
    tile.type = CLAIM_RESULT;
  }
  return true;
}

export function claimConnectedRoom(grid, x, y) {
  const first = getTile(grid, x, y);
  if (!first) return 0;
  const targetRoom = first.type === 'gate' || first.type === 'gate_owned'
    ? 'gate'
    : TILE_TYPES[first.type].kind === 'room'
      ? TILE_TYPES[first.type].room
      : null;
  if (!targetRoom) return 0;
  let claimed = 0;
  const key = (cx, cy) => cy * grid.size + cx;
  const seen = new Set([key(x, y)]);
  const queue = [{ x, y }];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    const tile = getTile(grid, c.x, c.y);
    if (!tile) continue;
    if (tile.type === 'gate') {
      tile.type = 'gate_owned';
      tile.gateOwned = true;
      claimed++;
    } else if (tile.type === 'gate_owned') {
      tile.gateOwned = true;
    } else {
      continue;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      const neighbor = getTile(grid, nx, ny);
      if (!neighbor || (neighbor.type !== 'gate' && neighbor.type !== 'gate_owned')) continue;
      seen.add(k);
      queue.push({ x: nx, y: ny });
    }
  }
  return claimed;
}

export function canBuildRoom(tile) {
  return tile.type === ROOM_BASE;
}

// Freie Lagerkapazität eines Raum-Tiles für eine Ressource (0 wenn nicht lagerbar)
export function freeCapacity(tile, resource) {
  if (tile.type === 'throne') return 0;
  const room = ROOMS[TILE_TYPES[tile.type].room];
  const cap = room?.capacity[resource] ?? 0;
  return cap - (tile.stored?.[resource] ?? 0) - (tile.reserved?.[resource] ?? 0);
}

export function storageRoomFor(resource) {
  return RESOURCES[resource]?.room ?? null;
}

export function storageRoomsFor(resource) {
  const primary = storageRoomFor(resource);
  if (resource === 'gold') return ['throne_hall', 'treasury'];
  return primary ? [primary] : [];
}

export function findThrone(grid, owner = 'player') {
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (owner === 'enemy' && tile.type === 'enemy_throne') return { x, y, tile };
      if (owner === 'player' && tile.type === 'throne') return { x, y, tile };
    }
  }
  return null;
}

export function getThroneHp(grid) {
  const throne = findThrone(grid);
  if (!throne) return 0;
  let hp = THRONE_MAX_HP;
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (tile.type === 'throne') hp = tile.throneHp ?? THRONE_MAX_HP;
    }
  }
  return hp;
}

export function damageThrone(grid, amount) {
  let hp = THRONE_MAX_HP;
  let found = false;
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (tile.type !== 'throne') continue;
      found = true;
      hp = Math.max(0, (tile.throneHp ?? THRONE_MAX_HP) - amount);
      tile.throneHp = hp;
    }
  }
  return found ? hp : 0;
}

export function getEnemyThroneHp(grid) {
  const throne = findThrone(grid, 'enemy');
  return throne ? (throne.tile.throneHp ?? THRONE_MAX_HP) : 0;
}

export function damageEnemyThrone(grid, amount) {
  const throne = findThrone(grid, 'enemy');
  if (!throne) return 0;
  throne.tile.throneHp = Math.max(0, (throne.tile.throneHp ?? THRONE_MAX_HP) - amount);
  return throne.tile.throneHp;
}

// Zusammenhängende Tiles desselben Raumtyps bilden einen Raum (4er-Nachbarschaft)
export function getRoom(grid, x, y) {
  const first = getTile(grid, x, y);
  if (!first || TILE_TYPES[first.type].kind !== 'room') return null;
  const roomType = TILE_TYPES[first.type].room;
  const keys = new Set([y * grid.size + x]);
  const tiles = [];
  const queue = [{ x, y }];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i];
    tiles.push(c);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = c.x + dx;
      const ny = c.y + dy;
      const t = getTile(grid, nx, ny);
      if (!t || keys.has(ny * grid.size + nx) || TILE_TYPES[t.type].room !== roomType) continue;
      keys.add(ny * grid.size + nx);
      queue.push({ x: nx, y: ny });
    }
  }
  const capacity = {};
  const stored = {};
  for (const c of tiles) {
    const tile = grid.tiles[c.y][c.x];
    for (const [res, cap] of Object.entries(ROOMS[roomType].capacity)) {
      if (tile.type === 'throne' && roomType === 'throne_hall') continue;
      capacity[res] = (capacity[res] ?? 0) + cap;
      stored[res] = (stored[res] ?? 0) + (tile.stored?.[res] ?? 0);
    }
  }
  const perTile = ROOMS[roomType].slotsPerTile;
  const slots = perTile ? { total: tiles.length * perTile, used: tiles.filter((c) => grid.tiles[c.y][c.x].bed != null).length } : null;
  const mushroomSlots = ROOMS[roomType].mushroomSlotsPerTile;
  const mushrooms = mushroomSlots ? {
    total: tiles.length * mushroomSlots,
    ready: tiles.filter((c) => grid.tiles[c.y][c.x].mushroomReady).length,
  } : null;
  const bedsPerRoom = ROOMS[roomType].infirmaryTilesPerBed
    ? Math.floor(tiles.length / ROOMS[roomType].infirmaryTilesPerBed)
    : 0;
  const infirmaryBeds = bedsPerRoom ? {
    total: bedsPerRoom,
    occupied: tiles.filter((c) => grid.tiles[c.y][c.x].patientBed != null).length,
  } : null;
  const breweryBarrels = ROOMS[roomType].breweryTilesPerBarrel
    ? {
        total: Math.floor(tiles.length / ROOMS[roomType].breweryTilesPerBarrel),
        brewing: Array.from({ length: Math.floor(tiles.length / 4) }, (_, i) => tiles[i * 4]).filter((c) => grid.tiles[c.y][c.x].supplied && !grid.tiles[c.y][c.x].beerReady).length,
        ready: Array.from({ length: Math.floor(tiles.length / 4) }, (_, i) => tiles[i * 4]).filter((c) => grid.tiles[c.y][c.x].beerReady).length,
      }
    : null;
  const tavernTables = ROOMS[roomType].tavernTilesPerTable
    ? {
        total: Math.floor(tiles.length / ROOMS[roomType].tavernTilesPerTable),
        withBeer: Array.from({ length: Math.floor(tiles.length / ROOMS[roomType].tavernTilesPerTable) }, (_, i) => tiles[i * ROOMS[roomType].tavernTilesPerTable]).filter((c) => grid.tiles[c.y][c.x].beer).length,
      }
    : null;
  const gateTile = roomType === 'gate'
    ? tiles.map((c) => grid.tiles[c.y][c.x]).find((tile) => tile.gateLevel)
    : null;
  const gate = gateTile ? {
    level: gateTile.gateLevel,
    charges: gateTile.gateCharges?.digger ?? 0,
    porterCharges: gateTile.gateCharges?.porter ?? 0,
    drunkardCharges: gateTile.gateCharges?.drunkard ?? 0,
    owned: gateTile.gateOwned === true || first.type === 'gate_owned',
  } : null;
  const throneTile = roomType === 'throne_hall'
    ? tiles.map((c) => grid.tiles[c.y][c.x]).find((tile) => tile.type === 'throne')
    : null;
  const throne = throneTile ? {
    hp: throneTile.throneHp ?? THRONE_MAX_HP,
    maxHp: THRONE_MAX_HP,
  } : null;
  return { type: roomType, tiles, keys, capacity, stored, slots, mushrooms, infirmaryBeds, breweryBarrels, tavernTables, gate, throne };
}

// Alle Räume des Spielfelds (jeweils zusammenhängend)
export function listRooms(grid) {
  const seen = new Set();
  const rooms = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (seen.has(y * grid.size + x)) continue;
      const room = getRoom(grid, x, y);
      if (!room) continue;
      for (const k of room.keys) seen.add(k);
      rooms.push({ ...room, seed: { x, y } });
    }
  }
  return rooms;
}
