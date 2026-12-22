import { DWARF_ROLES, DWARF_BASE_STATS, DWARF_ROLE_STATS, DWARF_FIRST_NAMES, DWARF_LAST_NAMES, DWARF_STATUS, DIGGER_DIG_SPEED, CLAIM_TIME, BED_BUILD_TIME, EXHAUSTION_PER_WORK_SEC, EXHAUSTION_MAX, RECOVERY_PER_SEC, MORALE_LOSS_NO_BED, PAYDAY_MORALE_LOST, HUNGER_LOSS_PER_SEC, HUNGER_EAT_AT, HUNGER_RESTORE, MUSHROOM_GROW_TIME, MUSHROOM_EAT_TIME, GATE_SIGHT_RANGE, GOBLIN_SPAWN_CHANCE, GOBLIN_MAX_HP, GOBLIN_DAMAGE, GOBLIN_MOVE_SPEED, GOBLIN_ATTACK_RANGE, DWARF_ATTACK_RANGE, HEAL_PER_SEC, BEER_BREW_TIME, BEER_PRICE, BEER_BUFF_SECONDS, BEER_BUFF_MOVE_SPEED, BEER_BUFF_DAMAGE, BEER_BUFF_MAX_HP, TILE_TYPES, RESOURCES, ROOMS } from 'dk/config.js';
import { findPath, isWalkable, distanceMap } from 'dk/pathfinding.js';
import { getTile, dig, claim, claimConnectedRoom, canClaim, freeCapacity, storageRoomFor, storageRoomsFor, findThrone, damageThrone, getRoom } from 'dk/grid.js';

let nextId = 1;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// x/y sind Tile-Koordinaten (Mitte des Tiles = +0.5)
export function createDwarf(role, tileX, tileY, owner = 'player') {
  const dwarf = {
    id: nextId++,
    role,
    name: `${pick(DWARF_FIRST_NAMES)} ${pick(DWARF_LAST_NAMES)}`,
    icon: DWARF_ROLES[role].icon,
    owner,
    x: tileX + 0.5,
    y: tileY + 0.5,
    hp: DWARF_BASE_STATS.maxHp,
    ...DWARF_BASE_STATS,
    status: 'ready',
    exhaustion: 0, // 0..100
    bed: null, // { x, y } eigener Schlafplatz
    paydayDue: false,
    paydayPaid: false,
    bedMissingNotified: false,
    mushroomMissingNotified: false,
    combatNotified: false,
    idleWalkTimer: 8 + Math.random() * 12,
    carrying: null, // { resource, amount }
    carryingPatient: null,
    beerBuff: 0,
    baseMoveSpeed: 0,
    baseDamage: 0,
    baseMaxHp: 0,
    task: null, // { type: 'dig', order, stand, phase: 'moving' | 'digging' }
    path: [],
  };
  Object.assign(dwarf, DWARF_ROLE_STATS[role] ?? {});
  dwarf.hp = dwarf.maxHp;
  dwarf.baseMoveSpeed = dwarf.moveSpeed;
  dwarf.baseDamage = dwarf.damage;
  dwarf.baseMaxHp = dwarf.maxHp;
  return dwarf;
}

let nextGoblinId = 1;

export function createGoblin(tileX, tileY, owner = 'neutral') {
  return {
    id: nextGoblinId++,
    name: owner === 'neutral' ? `Neutrales Wesen ${nextGoblinId - 1}` : `Goblin ${nextGoblinId - 1}`,
    icon: owner === 'neutral' ? '⚪' : '👹',
    owner,
    x: tileX + 0.5,
    y: tileY + 0.5,
    hp: GOBLIN_MAX_HP,
    maxHp: GOBLIN_MAX_HP,
    damage: GOBLIN_DAMAGE,
    moveSpeed: GOBLIN_MOVE_SPEED,
    attackTimer: 0,
    status: 'fighting',
    path: [],
  };
}

export function canDo(dwarf, ability) {
  return DWARF_ROLES[dwarf.role].abilities.includes(ability);
}

export function dwarfTile(dwarf) {
  return { x: Math.floor(dwarf.x), y: Math.floor(dwarf.y) };
}

export function updateDwarf(dwarf, dt) {
  let budget = dwarf.moveSpeed * dt;
  while (budget > 0 && dwarf.path.length) {
    const next = dwarf.path[0];
    const tx = next.x + 0.5;
    const ty = next.y + 0.5;
    const dist = Math.hypot(tx - dwarf.x, ty - dwarf.y);
    if (dist <= budget) {
      dwarf.x = tx;
      dwarf.y = ty;
      budget -= dist;
      dwarf.path.shift();
    } else {
      dwarf.x += ((tx - dwarf.x) / dist) * budget;
      dwarf.y += ((ty - dwarf.y) / dist) * budget;
      budget = 0;
    }
  }
}

// Aufträge: Map von Tile-Key -> { x, y, type, assignee, progress }
// stand: 'adjacent' = Zwerg steht neben dem Ziel, 'self' = Zwerg steht auf dem Ziel
export const ORDER_TYPES = {
  dig: {
    ability: 'dig',
    stand: 'adjacent',
    icon: '⛏️',
    color: '#ffd34d',
    verb: 'abzubauen',
    activity: 'gräbt',
    valid: (tile) => TILE_TYPES[tile.type].kind === 'minable',
    duration: (tile) => TILE_TYPES[tile.type].digTime / DIGGER_DIG_SPEED,
  },
  claim: {
    ability: 'claim',
    stand: 'self',
    icon: '🚩',
    color: '#6fd36f',
    verb: 'zu erobern',
    activity: 'erobert',
    valid: (tile) => canClaim(tile),
    duration: () => CLAIM_TIME,
  },
};

export const orderKey = (grid, x, y) => y * grid.size + x;

// Welcher manuelle Auftrag ist auf diesem Tile möglich? Erobern machen Zwerge nur automatisch.
export function orderTypeFor(tile) {
  if (!tile) return null;
  const kind = TILE_TYPES[tile.type].kind;
  if (kind === 'minable') return 'dig';
  return null;
}

export function orderDuration(grid, order) {
  return ORDER_TYPES[order.type].duration(getTile(grid, order.x, order.y));
}

const newOrder = (x, y, type) => ({ x, y, type, assignee: null, progress: 0 });

// Liefert true, wenn ein Auftrag neu angelegt wurde
export function toggleOrder(grid, orders, x, y) {
  const key = orderKey(grid, x, y);
  const existing = orders.get(key);
  if (existing) {
    if (!existing.auto) orders.delete(key);
    return false;
  }
  const type = orderTypeFor(getTile(grid, x, y));
  if (!type) return false;
  orders.set(key, newOrder(x, y, type));
  return true;
}

// Markiert alle möglichen Tiles im Rechteck; sind schon alle markiert, werden die Markierungen entfernt
export function setOrdersInRect(grid, orders, rect) {
  const targets = [];
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      const type = orderTypeFor(getTile(grid, x, y));
      if (type) targets.push({ x, y, type });
    }
  }
  if (!targets.length) return { added: 0, removed: 0 };
  const missing = targets.filter((c) => !orders.has(orderKey(grid, c.x, c.y)));
  if (missing.length) {
    for (const c of missing) orders.set(orderKey(grid, c.x, c.y), newOrder(c.x, c.y, c.type));
    return { added: missing.length, removed: 0 };
  }
  for (const c of targets) orders.delete(orderKey(grid, c.x, c.y));
  return { added: 0, removed: targets.length };
}

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function standTiles(grid, order) {
  if (ORDER_TYPES[order.type].stand === 'self') return [{ x: order.x, y: order.y }];
  return NEIGHBORS.map(([dx, dy]) => ({ x: order.x + dx, y: order.y + dy })).filter((c) => isWalkable(grid, c.x, c.y));
}

function assignIdleWalks(ready, ctx) {
  const { grid } = ctx;
  if (!ready.length) return;
  for (const dwarf of ready) {
    if (dwarf.status !== 'ready' || dwarf.path.length) continue;
    dwarf.idleWalkTimer = (dwarf.idleWalkTimer ?? 8) - 0.5;
    if (dwarf.idleWalkTimer > 0) continue;
    const origins = [];
    for (let y = 0; y < grid.size; y++) {
      for (let x = 0; x < grid.size; x++) {
        const type = TILE_TYPES[grid.tiles[y][x].type];
        if (type.kind === 'claimed' || type.kind === 'room') {
          if (Math.max(Math.abs(x - dwarfTile(dwarf).x), Math.abs(y - dwarfTile(dwarf).y)) <= 8) {
            origins.push({ x, y });
          }
        }
      }
    }
    const target = origins[Math.floor(Math.random() * origins.length)];
    if (!target) {
      dwarf.idleWalkTimer = 8;
      continue;
    }
    const path = findPath(grid, dwarfTile(dwarf), target);
    if (!path || !path.length) {
      dwarf.idleWalkTimer = 8;
      continue;
    }
    dwarf.task = { type: 'idle' };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

// Zentrale Zuweisung: Für jeden Auftrag bekommt immer der nächstgelegene Zwerg den Zuschlag,
// der alle Kriterien erfüllt (Status bereit, passende Fähigkeit, Ziel erreichbar).
export function assignTasks(dwarfs, ctx) {
  const { grid, orders } = ctx;
  const free = [...orders.values()].filter((o) => !o.assignee);
  const candidates = dwarfs.filter((d) => d.status === 'ready' && !(needsRest(d) && d.bed));
  if (!candidates.length) return;
  assignInfirmaryRescues(dwarfs, candidates, ctx);
  assignMushroomSupplies(candidates.filter((d) => d.status === 'ready' && canDo(d, 'haul')), ctx);
  assignBeerDeliveries(candidates.filter((d) => d.status === 'ready' && canDo(d, 'haul')), ctx);
  assignTavernDrinks(dwarfs, ctx);
  assignBrewers(dwarfs, ctx);
  assignPaydays(candidates, ctx);
  assignEating(candidates.filter((d) => d.status === 'ready' && d.hunger <= HUNGER_EAT_AT), ctx);
  if (free.length) assignOrders(candidates, free, ctx);
  assignHauls(candidates.filter((d) => d.status === 'ready' && canDo(d, 'haul')), ctx);
  assignBeds(candidates.filter((d) => d.status === 'ready' && !d.bed), ctx);
  assignAutoClaims(candidates.filter((d) => d.status === 'ready' && canDo(d, 'claim')), ctx);
  assignIdleWalks(candidates.filter((d) => d.status === 'ready'), ctx);
}

function assignInfirmaryRescues(dwarfs, ready, ctx) {
  const { grid } = ctx;
  if (!ready.length) return;
  const patients = dwarfs.filter((d) => d.status === 'unconscious' && !d.carriedBy);
  if (!patients.length) return;
  const beds = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (TILE_TYPES[grid.tiles[y][x].type].room !== 'infirmary') continue;
    }
  }
  const seenRooms = new Set();
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (TILE_TYPES[grid.tiles[y][x].type].room !== 'infirmary') continue;
      const room = getRoom(grid, x, y);
      if (!room || room.tiles.length < 4) continue;
      const roomKey = [...room.keys].sort((a, b) => a - b)[0];
      if (seenRooms.has(roomKey)) continue;
      seenRooms.add(roomKey);
      const bedCount = Math.floor(room.tiles.length / 4);
      for (let i = 0; i < bedCount; i++) {
        const bedTile = room.tiles[i * 4];
        const tile = grid.tiles[bedTile.y][bedTile.x];
        if (tile.patientBedReserved || tile.patientBed) continue;
        beds.push({ x: bedTile.x, y: bedTile.y, room });
      }
    }
  }
  if (!beds.length) return;
  const carriers = ready.filter((d) => d.status === 'ready' && canDo(d, 'carry'));
  const pairs = [];
  for (const dwarf of carriers) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const patient of patients) {
      const d = dist[Math.floor(patient.y) * grid.size + Math.floor(patient.x)];
      if (d >= 0) pairs.push({ dwarf, patient, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, patient } of pairs) {
    if (dwarf.status !== 'ready' || patient.status !== 'unconscious' || patient.carriedBy) continue;
    const bed = beds.find((b) => !grid.tiles[b.y][b.x].patientBedReserved);
    if (!bed) break;
    const path = findPath(grid, dwarfTile(dwarf), dwarfTile(patient));
    if (!path) continue;
    const tile = grid.tiles[bed.y][bed.x];
    tile.patientBedReserved = dwarf.id;
    patient.carriedBy = dwarf.id;
    dwarf.carryingPatient = patient.id;
    dwarf.task = { type: 'rescue', patientId: patient.id, target: bed, phase: 'toPatient' };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

export function startPayday(dwarfs) {
  for (const dwarf of dwarfs) dwarf.paydayDue = true;
}

function assignEating(ready, ctx) {
  const { grid } = ctx;
  if (!ready.length) return;
  const ripe = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (TILE_TYPES[tile.type].room === 'mushroom_farm' && tile.mushroomReady) ripe.push({ x, y });
    }
  }
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const target of ripe) {
      const d = dist[target.y * grid.size + target.x];
      if (d >= 0) pairs.push({ dwarf, target, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, target } of pairs) {
    if (dwarf.status !== 'ready' || dwarf.hunger > HUNGER_EAT_AT) continue;
    const tile = grid.tiles[target.y][target.x];
    if (!tile.mushroomReady || tile.mushroomReserved) continue;
    const path = findPath(grid, dwarfTile(dwarf), target);
    if (!path) continue;
    tile.mushroomReserved = dwarf.id;
    dwarf.task = { type: 'eat', target, progress: 0 };
    dwarf.path = path;
    dwarf.status = 'working';
  }
  for (const dwarf of ready) {
    if (dwarf.status !== 'ready' || dwarf.hunger > HUNGER_EAT_AT) continue;
    if (!dwarf.mushroomMissingNotified) {
      dwarf.mushroomMissingNotified = true;
      ctx.notify?.({ text: `${dwarf.name} hat keinen gewachsenen Pilz zum Essen`, dwarfId: dwarf.id });
    }
  }
}

function assignPaydays(ready, ctx) {
  const { grid } = ctx;
  const due = ready.filter((d) => d.paydayDue);
  if (!due.length) return;
  const pairs = [];
  for (const dwarf of due) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (let y = 0; y < grid.size; y++) {
      for (let x = 0; x < grid.size; x++) {
        const tile = grid.tiles[y][x];
        const roomType = TILE_TYPES[tile.type].room;
        if (roomType !== 'throne_hall' && roomType !== 'treasury') continue;
        if (tile.type === 'throne') continue;
        const available = (tile.stored?.gold ?? 0) - (tile.reserved?.gold ?? 0);
        if (available < dwarf.salary) continue;
        const d = dist[y * grid.size + x];
        if (d >= 0) pairs.push({ dwarf, x, y, d });
      }
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  const usedByTile = new Map();
  for (const { dwarf, x, y } of pairs) {
    if (!dwarf.paydayDue || dwarf.status !== 'ready') continue;
    const tile = grid.tiles[y][x];
    const key = y * grid.size + x;
    const reserved = usedByTile.get(key) ?? tile.reserved?.gold ?? 0;
    const available = (tile.stored?.gold ?? 0) - reserved;
    if (available < dwarf.salary) continue;
    tile.reserved ??= {};
    tile.reserved.gold = reserved + dwarf.salary;
    usedByTile.set(key, tile.reserved.gold);
    const path = findPath(grid, dwarfTile(dwarf), { x, y });
    if (!path) {
      tile.reserved.gold = Math.max(0, tile.reserved.gold - dwarf.salary);
      usedByTile.set(key, tile.reserved.gold);
      continue;
    }
    dwarf.paydayDue = false;
    dwarf.paydayPaid = false;
    dwarf.task = { type: 'payday', target: { x, y }, salary: dwarf.salary };
    dwarf.path = path;
    dwarf.status = 'working';
  }
  for (const dwarf of due) {
    if (!dwarf.paydayDue || dwarf.status !== 'ready') continue;
    dwarf.paydayDue = false;
    dwarf.morale = Math.max(0, dwarf.morale - PAYDAY_MORALE_LOST);
    ctx.notify?.({
      text: `${dwarf.name} ist unglücklich: kein Gehalt erhalten (${dwarf.salary} Gold)`,
      dwarfId: dwarf.id,
    });
  }
}

function breweryBarrels(grid) {
  const seenRooms = new Set();
  const barrels = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (TILE_TYPES[grid.tiles[y][x].type].room !== 'brewery') continue;
      const room = getRoom(grid, x, y);
      if (!room) continue;
      const roomKey = [...room.keys].sort((a, b) => a - b)[0];
      if (seenRooms.has(roomKey)) continue;
      seenRooms.add(roomKey);
      const count = Math.floor(room.tiles.length / 4);
      for (let i = 0; i < count; i++) {
        const anchor = room.tiles[i * 4];
        barrels.push(anchor);
      }
    }
  }
  return barrels;
}

function tavernTables(grid) {
  const seenRooms = new Set();
  const tables = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (TILE_TYPES[grid.tiles[y][x].type].room !== 'tavern') continue;
      const room = getRoom(grid, x, y);
      if (!room) continue;
      const roomKey = [...room.keys].sort((a, b) => a - b)[0];
      if (seenRooms.has(roomKey)) continue;
      seenRooms.add(roomKey);
      const count = Math.floor(room.tiles.length / 4);
      for (let i = 0; i < count; i++) {
        const anchor = room.tiles[i * 4];
        tables.push(anchor);
      }
    }
  }
  return tables;
}

function assignBeerDeliveries(ready, ctx) {
  const { grid } = ctx;
  if (!ready.length) return;
  const beerBarrels = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (TILE_TYPES[tile.type].room === 'brewery' && tile.beerReady) beerBarrels.push({ x, y });
    }
  }
  const tables = tavernTables(grid).filter((table) => {
    const tile = grid.tiles[table.y][table.x];
    return !tile.beer && !tile.tableReserved;
  });
  if (!beerBarrels.length || !tables.length) return;
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const barrel of beerBarrels) {
      for (const table of tables) {
        const d = dist[barrel.y * grid.size + barrel.x];
        if (d >= 0) pairs.push({ dwarf, barrel, table, d });
      }
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, barrel, table } of pairs) {
    if (dwarf.status !== 'ready' || !canDo(dwarf, 'haul')) continue;
    const barrelTile = grid.tiles[barrel.y][barrel.x];
    const tableTile = grid.tiles[table.y][table.x];
    if (!barrelTile.beerReady || tableTile.beer || tableTile.tableReserved) continue;
    const path = findPath(grid, dwarfTile(dwarf), barrel);
    if (!path) continue;
    tableTile.tableReserved = dwarf.id;
    dwarf.task = { type: 'beerDelivery', barrel, table, phase: 'toBarrel' };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

function assignTavernDrinks(dwarfs, ctx) {
  const { grid } = ctx;
  const ready = dwarfs.filter((d) => d.status === 'ready' && (d.beerBuff ?? 0) <= 0);
  if (!ready.length) return;
  const tables = tavernTables(grid).filter((table) => grid.tiles[table.y][table.x].beer);
  if (!tables.length) return;
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const table of tables) {
      const tile = grid.tiles[table.y][table.x];
      if (tile.tableReserved) continue;
      const d = dist[table.y * grid.size + table.x];
      if (d >= 0) pairs.push({ dwarf, table, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, table } of pairs) {
    if (dwarf.status !== 'ready' || (dwarf.beerBuff ?? 0) > 0) continue;
    const tile = grid.tiles[table.y][table.x];
    if (!tile.beer || tile.tableReserved) continue;
    const path = findPath(grid, dwarfTile(dwarf), table);
    if (!path) continue;
    tile.tableReserved = dwarf.id;
    dwarf.task = { type: 'drink', table, drinkProgress: 0 };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

function assignMushroomSupplies(ready, ctx) {
  const { grid } = ctx;
  if (!ready.length) return;
  const mushrooms = [];
  const barrels = breweryBarrels(grid).filter((barrel) => {
    const tile = grid.tiles[barrel.y][barrel.x];
    return !tile.supplied && !tile.barrelReserved && !tile.beerReady;
  });
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (TILE_TYPES[tile.type].room === 'mushroom_farm' && tile.mushroomReady) mushrooms.push({ x, y });
    }
  }
  if (!mushrooms.length || !barrels.length) return;
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const mushroom of mushrooms) {
      for (const barrel of barrels) {
        const d = dist[mushroom.y * grid.size + mushroom.x];
        if (d >= 0) pairs.push({ dwarf, mushroom, barrel, d });
      }
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, mushroom, barrel } of pairs) {
    if (dwarf.status !== 'ready') continue;
    const mushroomTile = grid.tiles[mushroom.y][mushroom.x];
    const barrelTile = grid.tiles[barrel.y][barrel.x];
    if (!mushroomTile.mushroomReady || barrelTile.supplied || barrelTile.barrelReserved) continue;
    const path = findPath(grid, dwarfTile(dwarf), mushroom);
    if (!path) continue;
    barrelTile.barrelReserved = dwarf.id;
    dwarf.task = { type: 'mushroomSupply', mushroom, barrel, phase: 'toMushroom' };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

function assignBrewers(dwarfs, ctx) {
  const { grid } = ctx;
  const ready = dwarfs.filter((d) => d.role === 'drunkard' && d.status === 'ready');
  if (!ready.length) return;
  const barrels = breweryBarrels(grid).filter((barrel) => {
    const tile = grid.tiles[barrel.y][barrel.x];
    return tile.supplied && !tile.beerReady && !tile.barrelReserved;
  });
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const barrel of barrels) {
      const d = dist[barrel.y * grid.size + barrel.x];
      if (d >= 0) pairs.push({ dwarf, barrel, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, barrel } of pairs) {
    if (dwarf.status !== 'ready') continue;
    const tile = grid.tiles[barrel.y][barrel.x];
    if (!tile.supplied || tile.beerReady || tile.barrelReserved) continue;
    const path = findPath(grid, dwarfTile(dwarf), barrel);
    if (!path) continue;
    tile.barrelReserved = dwarf.id;
    dwarf.task = { type: 'brew', barrel, progress: 0 };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

// Findet das nächste Raum-Tile mit freier Kapazität (BFS-Distanz ab from)
function findStorageTile(grid, from, resource) {
  const rooms = storageRoomsFor(resource);
  if (!rooms.length) return null;
  const dist = distanceMap(grid, from);
  let best = null;
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      const roomType = TILE_TYPES[tile.type].room;
      if (!rooms.includes(roomType) || freeCapacity(tile, resource) < 1) continue;
      const d = dist[y * grid.size + x];
      if (d >= 0 && (!best || d < best.d)) best = { x, y, d };
    }
  }
  return best;
}

// Bereite Zwerge holen liegende Ressourcen und bringen sie ins Lager (nächster Zwerg pro Item)
function assignHauls(ready, ctx) {
  const { grid, items } = ctx;
  if (!ready.length || !items) return;
  const free = [...items.values()].filter((i) => !i.assignee);
  if (!free.length) return;
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const item of free) {
      const d = dist[item.y * grid.size + item.x];
      if (d >= 0) pairs.push({ dwarf, item, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, item } of pairs) {
    if (item.assignee || dwarf.status !== 'ready') continue;
    const target = findStorageTile(grid, { x: item.x, y: item.y }, item.resource);
    if (!target) {
      if (item.resource === 'gold' && !item.storageFullNotified) {
        item.storageFullNotified = true;
        ctx.notify?.({ text: 'Keine freie Lagerfläche für Gold im Thronsaal oder in der Schatzkammer' });
      }
      continue;
    }
    item.storageFullNotified = false;
    const path = findPath(grid, dwarfTile(dwarf), { x: item.x, y: item.y });
    if (!path) continue;
    const tile = getTile(grid, target.x, target.y);
    tile.reserved[item.resource] = (tile.reserved[item.resource] ?? 0) + item.amount;
    item.assignee = dwarf.id;
    dwarf.task = { type: 'haul', item, target, phase: 'toItem' };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

// Zwerge ohne Bett bauen sich auf dem nächsten freien Schlafraum-Tile ihr Bett
function assignBeds(ready, ctx) {
  const { grid } = ctx;
  if (!ready.length) return;
  const free = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      if (TILE_TYPES[tile.type].room === 'bedroom' && tile.bed == null && tile.bedReserved == null) free.push({ x, y });
    }
  }
  if (!free.length) {
    for (const dwarf of ready) {
      if (dwarf.bedMissingNotified) continue;
      dwarf.bedMissingNotified = true;
      ctx.notify?.({
        text: `${dwarf.name} findet kein freies Bett`,
        dwarfId: dwarf.id,
      });
    }
    return;
  }
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const c of free) {
      const d = dist[c.y * grid.size + c.x];
      if (d >= 0) pairs.push({ dwarf, c, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, c } of pairs) {
    const tile = grid.tiles[c.y][c.x];
    if (dwarf.status !== 'ready' || tile.bedReserved != null) continue;
    const path = findPath(grid, dwarfTile(dwarf), c);
    if (!path) continue;
    tile.bedReserved = dwarf.id;
    dwarf.task = { type: 'bed', target: c, phase: 'moving', progress: 0 };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

function startTask(dwarf, order, stand, path) {
  order.assignee = dwarf.id;
  dwarf.task = { type: order.type, order, stand, phase: 'moving' };
  dwarf.path = path;
  dwarf.status = 'working';
}

function isClaimedKind(grid, x, y) {
  const tile = getTile(grid, x, y);
  if (!tile) return false;
  if (tile.owner === 'enemy') return false;
  if (TILE_TYPES[tile.type].kind === 'room') return tile.owner !== 'enemy';
  return TILE_TYPES[tile.type].kind === 'claimed';
}

function isAutoClaimable(tile) {
  return tile?.type === 'empty' || tile?.type === 'gate';
}

// Bereite Zwerge erobern selbstständig das nächste leere Tile, das an ein erobertes grenzt
function assignAutoClaims(ready, ctx) {
  const { grid, orders } = ctx;
  if (!ready.length) return;
  const frontier = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (!isAutoClaimable(grid.tiles[y][x]) || orders.has(orderKey(grid, x, y))) continue;
      if (NEIGHBORS.some(([dx, dy]) => isClaimedKind(grid, x + dx, y + dy))) frontier.push({ x, y });
    }
  }
  if (!frontier.length) return;
  const pairs = [];
  for (const dwarf of ready) {
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const c of frontier) {
      const d = dist[c.y * grid.size + c.x];
      if (d >= 0) pairs.push({ dwarf, c, d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, c } of pairs) {
    const key = orderKey(grid, c.x, c.y);
    if (dwarf.status !== 'ready' || orders.has(key)) continue;
    const path = findPath(grid, dwarfTile(dwarf), c);
    if (!path) continue;
    const order = { ...newOrder(c.x, c.y, 'claim'), auto: true };
    orders.set(key, order);
    startTask(dwarf, order, c, path);
  }
}

function assignOrders(candidates, free, ctx) {
  const { grid } = ctx;

  const pairs = [];
  for (const dwarf of candidates) {
    const mine = free.filter((o) => canDo(dwarf, ORDER_TYPES[o.type].ability));
    if (!mine.length) continue;
    const dist = distanceMap(grid, dwarfTile(dwarf));
    for (const order of mine) {
      let best = null;
      for (const stand of standTiles(grid, order)) {
        const d = dist[stand.y * grid.size + stand.x];
        if (d >= 0 && (!best || d < best.d)) best = { stand, d };
      }
      if (best) pairs.push({ dwarf, order, stand: best.stand, d: best.d });
    }
  }
  pairs.sort((a, b) => a.d - b.d);
  for (const { dwarf, order, stand } of pairs) {
    if (order.assignee || dwarf.status !== 'ready') continue;
    const path = findPath(grid, dwarfTile(dwarf), stand);
    if (!path) continue;
    startTask(dwarf, order, stand, path);
  }
}

function updateBed(dwarf, task, grid, dt) {
  const tile = getTile(grid, task.target.x, task.target.y);
  if (TILE_TYPES[tile.type].room !== 'bedroom') {
    dwarf.path = [];
    setReady(dwarf);
    return;
  }
  if (dwarf.path.length) return;
  task.progress += dt;
  tile.brewProgress = task.progress;
  if (task.progress < BED_BUILD_TIME) return;
  tile.bed = dwarf.id;
  tile.bedReserved = null;
  dwarf.bed = { x: task.target.x, y: task.target.y };
  dwarf.bedMissingNotified = false;
  setReady(dwarf);
}

function updateHaul(dwarf, task, ctx) {
  const { grid, items, stock } = ctx;
  if (dwarf.path.length) return;
  const { item, target } = task;
  if (task.phase === 'toItem') {
    items.delete(orderKey(grid, item.x, item.y));
    dwarf.carrying = { resource: item.resource, amount: item.amount };
    const path = findPath(grid, dwarfTile(dwarf), target);
    if (!path) {
      // Ziel nicht mehr erreichbar: Ressource wieder ablegen
      const tile = getTile(grid, target.x, target.y);
      tile.reserved[item.resource] -= item.amount;
      item.assignee = null;
      items.set(orderKey(grid, item.x, item.y), item);
      dwarf.carrying = null;
      setReady(dwarf);
      return;
    }
    dwarf.path = path;
    task.phase = 'toStore';
    return;
  }
  const tile = getTile(grid, target.x, target.y);
  tile.reserved[item.resource] -= item.amount;
  tile.stored[item.resource] = (tile.stored[item.resource] ?? 0) + item.amount;
  stock[item.resource] = (stock[item.resource] ?? 0) + item.amount;
  dwarf.carrying = null;
  setReady(dwarf);
}

function setReady(dwarf) {
  if (dwarf.task?.order && dwarf.task.order.assignee === dwarf.id) dwarf.task.order.assignee = null;
  dwarf.task = null;
  dwarf.status = 'ready';
  dwarf.combatNotified = false;
  dwarf.idleWalkTimer = 8 + Math.random() * 12;
}

function saveInterruptedTask(dwarf) {
  if (dwarf.task?.type === 'fight' || dwarf.task?.type === 'alarm') return;
  if (!dwarf.interruptedTask) {
    dwarf.interruptedTask = dwarf.task ? { ...dwarf.task } : null;
    dwarf.interruptedPath = dwarf.path ? [...dwarf.path] : [];
  }
}

function restoreInterruptedTask(dwarf) {
  if (!dwarf.interruptedTask) {
    setReady(dwarf);
    return;
  }
  dwarf.task = dwarf.interruptedTask;
  dwarf.path = dwarf.interruptedPath ? [...dwarf.interruptedPath] : [];
  dwarf.interruptedTask = null;
  dwarf.interruptedPath = [];
  dwarf.status = dwarf.task ? 'working' : 'ready';
  dwarf.combatNotified = false;
}

export const needsRest = (dwarf) => dwarf.exhaustion >= EXHAUSTION_MAX;

// Erschöpfte Zwerge mit Bett gehen schlafen, sobald sie bereit sind
function tryStartRest(dwarf, grid) {
  if (dwarf.status !== 'ready' || !needsRest(dwarf) || !dwarf.bed) return;
  const path = findPath(grid, dwarfTile(dwarf), dwarf.bed);
  if (!path) return;
  dwarf.task = { type: 'rest' };
  dwarf.path = path;
  dwarf.status = 'resting';
}

function updateRescue(dwarf, task, ctx, dt) {
  const patient = ctx.dwarfs?.find((d) => d.id === task.patientId);
  if (!patient || patient.status !== 'unconscious') {
    const oldTile = task.target ? getTile(ctx.grid, task.target.x, task.target.y) : null;
    if (oldTile) oldTile.patientBedReserved = null;
    dwarf.carryingPatient = null;
    setReady(dwarf);
    return;
  }
  if (task.phase === 'toPatient') {
    if (dwarf.path.length) {
      patient.x = dwarf.x;
      patient.y = dwarf.y;
      return;
    }
    const path = findPath(ctx.grid, dwarfTile(dwarf), task.target);
    if (!path) {
      patient.carriedBy = null;
      dwarf.carryingPatient = null;
      const oldTile = getTile(ctx.grid, task.target.x, task.target.y);
      if (oldTile) oldTile.patientBedReserved = null;
      setReady(dwarf);
      return;
    }
    dwarf.path = path;
    task.phase = 'toBed';
    return;
  }
  if (dwarf.path.length) {
    patient.x = dwarf.x;
    patient.y = dwarf.y;
    return;
  }
  const tile = getTile(ctx.grid, task.target.x, task.target.y);
  patient.status = 'healing';
  patient.carriedBy = null;
  patient.infirmaryBed = { x: task.target.x, y: task.target.y };
  patient.x = task.target.x + 0.5;
  patient.y = task.target.y + 0.5;
  if (tile) {
    tile.patientBedReserved = null;
    tile.patientBed = patient.id;
  }
  dwarf.carryingPatient = null;
  ctx.notify?.({ text: `${patient.name} wurde ins Lazarett gebracht`, dwarfId: patient.id });
  setReady(dwarf);
}

function updateBeerDelivery(dwarf, task, ctx) {
  if (dwarf.path.length) return;
  if (task.phase === 'toBarrel') {
    const barrelTile = getTile(ctx.grid, task.barrel.x, task.barrel.y);
    if (!barrelTile?.beerReady) {
      const tableTile = getTile(ctx.grid, task.table.x, task.table.y);
      if (tableTile) tableTile.tableReserved = null;
      setReady(dwarf);
      return;
    }
    barrelTile.beerReady = false;
    const path = findPath(ctx.grid, dwarfTile(dwarf), task.table);
    if (!path) {
      barrelTile.beerReady = true;
      const tableTile = getTile(ctx.grid, task.table.x, task.table.y);
      if (tableTile) tableTile.tableReserved = null;
      setReady(dwarf);
      return;
    }
    dwarf.path = path;
    task.phase = 'toTable';
    return;
  }
  const tableTile = getTile(ctx.grid, task.table.x, task.table.y);
  if (tableTile) {
    tableTile.beer = true;
    tableTile.tableReserved = null;
  }
  setReady(dwarf);
}

function updateDrink(dwarf, task, ctx, dt) {
  if (dwarf.path.length) return;
  dwarf.status = 'drinking';
  const tableTile = getTile(ctx.grid, task.table.x, task.table.y);
  if (!tableTile?.beer) {
    if (tableTile) tableTile.tableReserved = null;
    setReady(dwarf);
    return;
  }
  task.drinkProgress += dt;
  if (task.drinkProgress < 3) return;
  tableTile.beer = false;
  tableTile.tableReserved = null;
  let paid = false;
  for (let y = 0; y < ctx.grid.size && !paid; y++) {
    for (let x = 0; x < ctx.grid.size && !paid; x++) {
      const tile = getTile(ctx.grid, x, y);
      if (TILE_TYPES[tile.type].room !== 'throne_hall' && TILE_TYPES[tile.type].room !== 'treasury') continue;
      if (tile.type === 'throne') continue;
      const cap = ROOMS[TILE_TYPES[tile.type].room].capacity.gold;
      const used = (tile.stored?.gold ?? 0) + (tile.reserved?.gold ?? 0);
      if (used >= cap) continue;
      tile.stored.gold = (tile.stored.gold ?? 0) + BEER_PRICE;
      paid = true;
    }
  }
  applyBeerBuff(dwarf);
  setReady(dwarf);
  ctx.notify?.({ text: `${dwarf.name} hat Bier getrunken und erhält einen Buff`, dwarfId: dwarf.id });
}

function applyBeerBuff(dwarf) {
  dwarf.beerBuff = BEER_BUFF_SECONDS;
  dwarf.moveSpeed = dwarf.baseMoveSpeed + BEER_BUFF_MOVE_SPEED;
  dwarf.damage = dwarf.baseDamage + BEER_BUFF_DAMAGE;
  dwarf.maxHp = dwarf.baseMaxHp + BEER_BUFF_MAX_HP;
  dwarf.hp = Math.min(dwarf.maxHp, dwarf.hp + BEER_BUFF_MAX_HP);
}

function updateBeerBuff(dwarf, dt) {
  if (!dwarf.beerBuff) return;
  dwarf.beerBuff = Math.max(0, dwarf.beerBuff - dt);
  if (dwarf.beerBuff > 0) return;
  dwarf.moveSpeed = dwarf.baseMoveSpeed;
  dwarf.damage = dwarf.baseDamage;
  dwarf.maxHp = dwarf.baseMaxHp;
  dwarf.hp = Math.min(dwarf.hp, dwarf.baseMaxHp);
}

function updateMushroomSupply(dwarf, task, ctx) {
  if (dwarf.path.length) return;
  if (task.phase === 'toMushroom') {
    const mushroomTile = getTile(ctx.grid, task.mushroom.x, task.mushroom.y);
    if (!mushroomTile || !mushroomTile.mushroomReady) {
      const barrelTile = getTile(ctx.grid, task.barrel.x, task.barrel.y);
      if (barrelTile) barrelTile.barrelReserved = null;
      setReady(dwarf);
      return;
    }
    mushroomTile.mushroomReady = false;
    mushroomTile.mushroomGrowth = 0;
    dwarf.carrying = { resource: 'mushroom', amount: 1 };
    const path = findPath(ctx.grid, dwarfTile(dwarf), task.barrel);
    if (!path) {
      mushroomTile.mushroomReady = true;
      const barrelTile = getTile(ctx.grid, task.barrel.x, task.barrel.y);
      if (barrelTile) barrelTile.barrelReserved = null;
      dwarf.carrying = null;
      setReady(dwarf);
      return;
    }
    dwarf.path = path;
    task.phase = 'toBarrel';
    return;
  }
  const barrelTile = getTile(ctx.grid, task.barrel.x, task.barrel.y);
  if (barrelTile) {
    barrelTile.supplied = true;
    barrelTile.barrelReserved = null;
  }
  dwarf.carrying = null;
  setReady(dwarf);
}

function updateBrew(dwarf, task, grid, dt) {
  if (dwarf.path.length) return;
  const tile = getTile(grid, task.barrel.x, task.barrel.y);
  if (!tile || !tile.supplied || tile.beerReady) {
    if (tile) tile.barrelReserved = null;
    setReady(dwarf);
    return;
  }
  task.progress += dt;
  if (task.progress < BEER_BREW_TIME) return;
  tile.supplied = false;
  tile.brewProgress = BEER_BREW_TIME;
  tile.beerReady = true;
  tile.barrelReserved = null;
  setReady(dwarf);
}

function updateRest(dwarf, dt) {
  if (dwarf.path.length) return;
  dwarf.exhaustion = Math.max(0, dwarf.exhaustion - RECOVERY_PER_SEC * dt);
  if (dwarf.exhaustion <= 0) setReady(dwarf);
}

export function updateDwarfCombat(dwarf, enemies, ctx, dt) {
  if (dwarf.hp <= 0) {
    dwarf.status = 'unconscious';
    dwarf.path = [];
    return;
  }
  if (dwarf.status === 'resting' || dwarf.status === 'eating' || dwarf.status === 'unconscious') return;

  const task = dwarf.task;
  const enemiesAlive = enemies.filter((enemy) => enemy.hp > 0);
  let target = null;
  if (task?.type === 'fight') target = enemiesAlive.find((enemy) => enemy.id === task.enemyId);
  if (!target && enemiesAlive.length) {
    target = enemiesAlive
      .filter((enemy) => Math.hypot(enemy.x - dwarf.x, enemy.y - dwarf.y) <= GATE_SIGHT_RANGE)
      .sort((a, b) => Math.hypot(a.x - dwarf.x, a.y - dwarf.y) - Math.hypot(b.x - dwarf.x, b.y - dwarf.y))[0];
  }
  if (task?.type === 'alarm') target = target ?? null;

  if (target) {
    dwarf.status = 'fighting';
    saveInterruptedTask(dwarf);
    dwarf.task = { type: 'fight', enemyId: target.id };
    if (!dwarf.combatNotified) {
      dwarf.combatNotified = true;
      ctx.notify?.({ text: `${dwarf.name} kämpft gegen einen Goblin`, dwarfId: dwarf.id });
    }
    const distance = Math.hypot(target.x - dwarf.x, target.y - dwarf.y);
    if (distance <= DWARF_ATTACK_RANGE) {
      dwarf.path = [];
      dwarf.attackTimer = (dwarf.attackTimer ?? 0) - dt;
      if (dwarf.attackTimer <= 0) {
        target.hp -= dwarf.damage;
        dwarf.attackTimer = 1;
        if (target.hp <= 0) restoreInterruptedTask(dwarf);
      }
      return;
    }
    const path = findPath(ctx.grid, dwarfTile(dwarf), dwarfTile(target));
    if (path) dwarf.path = path;
    return;
  }

  if (task?.type === 'alarm') {
    const targetTile = task.target;
    const distance = Math.hypot(targetTile.x + 0.5 - dwarf.x, targetTile.y + 0.5 - dwarf.y);
    if (distance <= 0.6) {
      dwarf.path = [];
      if (dwarf.interruptedAlarm) {
        dwarf.interruptedAlarm = false;
        restoreInterruptedTask(dwarf);
      } else {
        dwarf.status = 'ready';
        dwarf.task = null;
      }
    } else if (!dwarf.path.length) {
      const path = findPath(ctx.grid, dwarfTile(dwarf), targetTile);
      if (path) dwarf.path = path;
    }
  } else if (dwarf.status === 'fighting') {
    restoreInterruptedTask(dwarf);
  }
}

export function updateGoblinCombat(goblin, dwarfs, ctx, dt) {
  if (goblin.hp <= 0) return;
  goblin.attackTimer = Math.max(0, goblin.attackTimer - dt);
  const enemyUnits = ctx.enemyUnits ?? [];
  const targets = goblin.owner === 'neutral'
    ? [...dwarfs, ...enemyUnits.filter((unit) => unit.owner === 'enemy' && unit !== goblin)]
    : goblin.owner === 'enemy'
      ? [...dwarfs, ...enemyUnits.filter((unit) => unit.owner === 'neutral' && unit !== goblin)]
      : [...dwarfs];
  let target = targets
    .sort((a, b) => Math.hypot(a.x - goblin.x, a.y - goblin.y) - Math.hypot(b.x - goblin.x, b.y - goblin.y))[0];

  if (target && Math.hypot(target.x - goblin.x, target.y - goblin.y) <= GOBLIN_ATTACK_RANGE) {
    if (goblin.attackTimer <= 0) {
      target.hp -= goblin.damage;
      goblin.attackTimer = 1.2;
      if (target.hp <= 0) {
        target.hp = 0;
        target.status = 'unconscious';
        target.path = [];
        target.task = null;
      }
    }
    return;
  }

  const throne = findThrone(ctx.grid);
  if (throne) {
    const distanceToThrone = Math.hypot(throne.x + 0.5 - goblin.x, throne.y + 0.5 - goblin.y);
    if (distanceToThrone <= GOBLIN_ATTACK_RANGE) {
      if (goblin.attackTimer <= 0) {
        damageThrone(ctx.grid, goblin.damage);
        goblin.attackTimer = 1.2;
        if (!goblin.throneNotified) {
          goblin.throneNotified = true;
          ctx.notify?.({ text: 'Ein Goblin greift den Thron an' });
        }
      }
      return;
    }
  }

  let destination = throne ? { x: throne.x, y: throne.y } : null;
  if (target && Math.hypot(target.x - goblin.x, target.y - goblin.y) <= GATE_SIGHT_RANGE) destination = dwarfTile(target);
  if (!destination) return;
  const path = findPath(ctx.grid, dwarfTile(goblin), destination);
  if (!path) return;
  goblin.path = path;
  let budget = goblin.moveSpeed * dt;
  while (budget > 0 && goblin.path.length) {
    const next = goblin.path[0];
    const tx = next.x + 0.5;
    const ty = next.y + 0.5;
    const dist = Math.hypot(tx - goblin.x, ty - goblin.y);
    if (dist <= budget) {
      goblin.x = tx;
      goblin.y = ty;
      budget -= dist;
      goblin.path.shift();
    } else {
      goblin.x += ((tx - goblin.x) / dist) * budget;
      goblin.y += ((ty - goblin.y) / dist) * budget;
      budget = 0;
    }
  }
}

function updateEating(dwarf, task, grid, dt) {
  const tile = getTile(grid, task.target.x, task.target.y);
  if (!tile || TILE_TYPES[tile.type].room !== 'mushroom_farm') {
    if (tile) tile.mushroomReserved = null;
    setReady(dwarf);
    return;
  }
  if (dwarf.path.length) return;
  task.progress += dt;
  if (task.progress < MUSHROOM_EAT_TIME) return;
  if (tile.mushroomReady) {
    tile.mushroomReady = false;
    tile.mushroomGrowth = 0;
  }
  tile.mushroomReserved = null;
  dwarf.hunger = Math.min(100, dwarf.hunger + HUNGER_RESTORE);
  dwarf.mushroomMissingNotified = false;
  setReady(dwarf);
}

function updatePayday(dwarf, task, ctx) {
  if (dwarf.path.length) return;
  const tile = getTile(ctx.grid, task.target.x, task.target.y);
  const available = (tile?.stored?.gold ?? 0) - (tile?.reserved?.gold ?? 0) + task.salary;
  if (!tile || available < task.salary) {
    dwarf.morale = Math.max(0, dwarf.morale - PAYDAY_MORALE_LOST);
    ctx.notify?.({
      text: `${dwarf.name} ist unglücklich: kein Gehalt erhalten (${task.salary} Gold)`,
      dwarfId: dwarf.id,
    });
    setReady(dwarf);
    return;
  }
  tile.reserved.gold = Math.max(0, tile.reserved.gold - task.salary);
  tile.stored.gold = Math.max(0, tile.stored.gold - task.salary);
  if (ctx.stock) ctx.stock.gold = Math.max(0, (ctx.stock.gold ?? 0) - task.salary);
  dwarf.paydayPaid = true;
  setReady(dwarf);
}

export function setAlarm(dwarfs, grid, target) {
  for (const dwarf of dwarfs) {
    if (dwarf.status === 'resting' || dwarf.status === 'eating' || dwarf.status === 'unconscious') continue;
    const path = findPath(grid, dwarfTile(dwarf), target);
    if (!path) continue;
    saveInterruptedTask(dwarf);
    dwarf.interruptedAlarm = true;
    dwarf.task = { type: 'alarm', target };
    dwarf.path = path;
    dwarf.status = 'working';
  }
}

// ctx: { grid, orders, stock }. Zwerge sind nicht steuerbar; Aufgaben kommen von assignTasks.
export function updateDwarfBrain(dwarf, ctx, dt) {
  const { grid, orders, stock, items } = ctx;
  const task = dwarf.task;
  updateBeerBuff(dwarf, dt);
  if (task?.type === 'idle') {
    if (!dwarf.path.length) setReady(dwarf);
    return;
  }
  if (dwarf.status === 'healing') {
    dwarf.hp = Math.min(dwarf.maxHp, dwarf.hp + HEAL_PER_SEC * dt);
    if (dwarf.hp >= dwarf.maxHp) {
      if (dwarf.infirmaryBed) {
        const tile = getTile(grid, dwarf.infirmaryBed.x, dwarf.infirmaryBed.y);
        if (tile?.patientBed === dwarf.id) tile.patientBed = null;
      }
      dwarf.infirmaryBed = null;
      dwarf.status = 'ready';
      ctx.notify?.({ text: `${dwarf.name} ist geheilt und wieder einsatzbereit`, dwarfId: dwarf.id });
    }
    return;
  }
  if (task?.type === 'rescue') {
    updateRescue(dwarf, task, ctx, dt);
    return;
  }
  if (task?.type === 'mushroomSupply') {
    updateMushroomSupply(dwarf, task, ctx);
    return;
  }
  if (task?.type === 'beerDelivery') {
    updateBeerDelivery(dwarf, task, ctx);
    return;
  }
  if (task?.type === 'drink') {
    updateDrink(dwarf, task, ctx, dt);
    return;
  }
  if (task?.type === 'brew') {
    updateBrew(dwarf, task, grid, dt);
    return;
  }
  if (ctx.enemies) updateDwarfCombat(dwarf, ctx.enemies, ctx, dt);
  if (dwarf.status === 'fighting' || dwarf.status === 'unconscious') {
    if (dwarf.status === 'unconscious') dwarf.path = [];
    return;
  }
  if (task?.type === 'alarm') return;
  dwarf.hunger = Math.max(0, dwarf.hunger - HUNGER_LOSS_PER_SEC * dt);
  if (dwarf.hunger <= 0) dwarf.morale = Math.max(0, dwarf.morale - MORALE_LOSS_NO_BED * dt);
  if (!dwarf.bed && needsRest(dwarf)) {
    dwarf.morale = Math.max(0, dwarf.morale - MORALE_LOSS_NO_BED * dt);
  }
  if (dwarf.status === 'ready') tryStartRest(dwarf, grid);
  if (dwarf.status === 'resting') {
    updateRest(dwarf, dt);
    return;
  }
  if (dwarf.status !== 'working' || !task) return;
  dwarf.exhaustion = Math.min(EXHAUSTION_MAX, dwarf.exhaustion + EXHAUSTION_PER_WORK_SEC * dt);
  if (task.type === 'eat') {
    updateEating(dwarf, task, grid, dt);
    return;
  }
  if (task.type === 'payday') {
    updatePayday(dwarf, task, ctx);
    return;
  }
  if (task.type === 'haul') {
    updateHaul(dwarf, task, ctx);
    return;
  }
  if (task.type === 'bed') {
    updateBed(dwarf, task, grid, dt);
    return;
  }
  if (!task.order) {
    if (!dwarf.path.length) setReady(dwarf);
    return;
  }
  const { order } = task;
  const tile = getTile(grid, order.x, order.y);
  const stillOrdered = orders.get(orderKey(grid, order.x, order.y)) === order;
  if (!stillOrdered || !tile || !ORDER_TYPES[order.type].valid(tile)) {
    // Auftrag abgebrochen: aktuellen Schritt beenden, dann wieder bereit
    dwarf.path = dwarf.path.slice(0, 1);
    order.assignee = null;
    task.order = null;
    if (!dwarf.path.length) setReady(dwarf);
    return;
  }
  if (task.phase === 'moving' && !dwarf.path.length) task.phase = 'working';
  if (task.phase !== 'working') return;
  order.progress += dt;
  if (order.progress < orderDuration(grid, order)) return;
  if (order.type === 'dig') {
    const resource = dig(tile);
    if (Math.random() < GOBLIN_SPAWN_CHANCE && ctx.enemies) {
      const goblin = createGoblin(order.x, order.y, 'neutral');
      ctx.enemies.push(goblin);
      ctx.notify?.({ text: `Goblin unter Feld ${order.x}/${order.y} entdeckt`, enemyId: goblin.id });
    }
    if (resource && storageRoomFor(resource)) {
      // Lagerbare Ressourcen bleiben auf dem Boden liegen, bis ein Zwerg sie wegträgt
      items.set(orderKey(grid, order.x, order.y), { x: order.x, y: order.y, resource, amount: RESOURCES[resource].yield ?? 1, assignee: null });
    } else if (resource) {
      stock[resource] = (stock[resource] ?? 0) + (RESOURCES[resource].yield ?? 1);
    }
  } else {
    claim(tile);
    if (order.type === 'claim' && tile.type === 'gate_owned') {
      claimConnectedRoom(grid, order.x, order.y);
    }
  }
  orders.delete(orderKey(grid, order.x, order.y));
  setReady(dwarf);
}

export function describeActivity(dwarf, grid) {
  const status = DWARF_STATUS[dwarf.status].name;
  const task = dwarf.task;
  if ((dwarf.beerBuff ?? 0) > 0) {
    const buffLeft = Math.ceil(dwarf.beerBuff);
    if (buffLeft > 0) return `${status}: Bier-Buff ${buffLeft}s`;
  }
  if (task?.type === 'beerDelivery') return `${status}: bringt Bier zur Taverne`;
  if (task?.type === 'drink') return dwarf.path.length
    ? `${status}: geht zur Taverne`
    : `${status}: trinkt Bier`;
  if (task?.type === 'mushroomSupply') return `${status}: bringt Pilz zur Brauerei`;
  if (task?.type === 'brew') return dwarf.path.length
    ? `${status}: geht zum Braufass`
    : `${status}: braut Bier (${Math.floor((task.progress / BEER_BREW_TIME) * 100)}%)`;
  if (task?.type === 'idle') return `${status}: wandert in eigenem Gebiet`;
  if (dwarf.status === 'healing') return `${status}: heilt (${Math.floor(dwarf.hp)}/${dwarf.maxHp} HP)`;
  if (dwarf.status === 'unconscious') return `${status}: wartet auf Transport ins Lazarett`;
  if (task?.type === 'rescue') return dwarf.path.length
    ? `${status}: bringt einen Verletzten ins Lazarett`
    : `${status}: lagert einen Verletzten ins Lazarett`;
  if (task?.type === 'fight') return `${status}: kämpft gegen einen Goblin`;
  if (task?.type === 'alarm') return dwarf.path.length
    ? `${status}: rückt zum Alarmfeld aus`
    : `${status}: hält Alarmposition`;
  if (dwarf.status === 'ready') return `${status}: wartet auf Aufgabe`;
  if (dwarf.status === 'resting') {
    return dwarf.path.length ? `${status}: geht zu seinem Bett` : `${status}: schläft im Bett (${Math.floor(dwarf.exhaustion)}% erschöpft)`;
  }
  if (task?.type === 'eat') {
    return dwarf.path.length
      ? `${status}: geht zur Pilzfarm`
      : `${status}: isst einen Pilz (${Math.floor((task.progress / MUSHROOM_EAT_TIME) * 100)}%)`;
  }
  if (task?.type === 'payday') {
    return dwarf.path.length
      ? `${status}: geht zum Thronsaal für ${task.salary} Gold`
      : `${status}: holt sein Gehalt`;
  }
  if (task?.type === 'bed') {
    return dwarf.path.length
      ? `${status}: geht zu ${task.target.x}/${task.target.y}, um sein Bett zu bauen`
      : `${status}: baut sein Bett (${Math.floor((task.progress / BED_BUILD_TIME) * 100)}%)`;
  }
  if (task?.type === 'haul') {
    const name = RESOURCES[task.item.resource].name;
    return task.phase === 'toItem'
      ? `${status}: holt ${name} bei ${task.item.x}/${task.item.y} ab`
      : `${status}: bringt ${name} in die Lagerung`;
  }
  const o = task?.order;
  if (!o) return task ? `${status}: Auftrag beendet` : status;
  const def = ORDER_TYPES[o.type];
  const name = TILE_TYPES[getTile(grid, o.x, o.y).type].name;
  if (task.phase === 'moving') return `${status}: geht zu ${task.stand.x}/${task.stand.y}, um ${name} (${o.x}/${o.y}) ${def.verb}`;
  const pct = Math.floor((o.progress / orderDuration(grid, o)) * 100);
  return `${status}: ${def.activity} ${name} (${o.x}/${o.y}) ${pct}%`;
}
