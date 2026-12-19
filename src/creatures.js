import { DWARF_ROLES, DWARF_BASE_STATS, DWARF_FIRST_NAMES, DWARF_LAST_NAMES, DWARF_STATUS, DIGGER_DIG_SPEED, CLAIM_TIME, TILE_TYPES } from './config.js';
import { findPath, isWalkable, distanceMap } from './pathfinding.js';
import { getTile, dig, claim, canClaim } from './grid.js';

let nextId = 1;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// x/y sind Tile-Koordinaten (Mitte des Tiles = +0.5)
export function createDwarf(role, tileX, tileY) {
  return {
    id: nextId++,
    role,
    name: `${pick(DWARF_FIRST_NAMES)} ${pick(DWARF_LAST_NAMES)}`,
    icon: DWARF_ROLES[role].icon,
    owner: 'player',
    x: tileX + 0.5,
    y: tileY + 0.5,
    hp: DWARF_BASE_STATS.maxHp,
    ...DWARF_BASE_STATS,
    status: 'ready',
    task: null, // { type: 'dig', order, stand, phase: 'moving' | 'digging' }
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

// Zentrale Zuweisung: Für jeden Auftrag bekommt immer der nächstgelegene Zwerg den Zuschlag,
// der alle Kriterien erfüllt (Status bereit, passende Fähigkeit, Ziel erreichbar).
export function assignTasks(dwarfs, ctx) {
  const { grid, orders } = ctx;
  const free = [...orders.values()].filter((o) => !o.assignee);
  const candidates = dwarfs.filter((d) => d.status === 'ready');
  if (!candidates.length) return;
  if (free.length) assignOrders(candidates, free, ctx);
  assignAutoClaims(candidates.filter((d) => d.status === 'ready' && canDo(d, 'claim')), ctx);
}

function startTask(dwarf, order, stand, path) {
  order.assignee = dwarf.id;
  dwarf.task = { type: order.type, order, stand, phase: 'moving' };
  dwarf.path = path;
  dwarf.status = 'working';
}

function isClaimedKind(grid, x, y) {
  const tile = getTile(grid, x, y);
  return !!tile && ['claimed', 'room'].includes(TILE_TYPES[tile.type].kind);
}

// Bereite Zwerge erobern selbstständig das nächste leere Tile, das an ein erobertes grenzt
function assignAutoClaims(ready, ctx) {
  const { grid, orders } = ctx;
  if (!ready.length) return;
  const frontier = [];
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      if (grid.tiles[y][x].type !== 'empty' || orders.has(orderKey(grid, x, y))) continue;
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

function setReady(dwarf) {
  if (dwarf.task?.order && dwarf.task.order.assignee === dwarf.id) dwarf.task.order.assignee = null;
  dwarf.task = null;
  dwarf.status = 'ready';
}

// ctx: { grid, orders, stock }. Zwerge sind nicht steuerbar; Aufgaben kommen von assignTasks.
export function updateDwarfBrain(dwarf, ctx, dt) {
  const { grid, orders, stock } = ctx;
  const task = dwarf.task;
  if (dwarf.status !== 'working' || !task) return;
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
    if (resource) stock[resource] = (stock[resource] ?? 0) + 1;
  } else {
    claim(tile);
  }
  orders.delete(orderKey(grid, order.x, order.y));
  setReady(dwarf);
}

export function describeActivity(dwarf, grid) {
  const status = DWARF_STATUS[dwarf.status].name;
  const task = dwarf.task;
  if (dwarf.status === 'ready') return `${status}: wartet auf Aufgabe`;
  const o = task?.order;
  if (!o) return task ? `${status}: Auftrag beendet` : status;
  const def = ORDER_TYPES[o.type];
  const name = TILE_TYPES[getTile(grid, o.x, o.y).type].name;
  if (task.phase === 'moving') return `${status}: geht zu ${task.stand.x}/${task.stand.y}, um ${name} (${o.x}/${o.y}) ${def.verb}`;
  const pct = Math.floor((o.progress / orderDuration(grid, o)) * 100);
  return `${status}: ${def.activity} ${name} (${o.x}/${o.y}) ${pct}%`;
}
