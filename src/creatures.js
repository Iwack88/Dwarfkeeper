import { DWARF_ROLES, DWARF_BASE_STATS, DWARF_FIRST_NAMES, DWARF_LAST_NAMES, DWARF_STATUS, DIGGER_DIG_SPEED, TILE_TYPES } from './config.js';
import { findPath, isWalkable } from './pathfinding.js';
import { getTile, dig } from './grid.js';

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
    thinkTimer: 0,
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

// Abbau-Aufträge: Map von Tile-Key -> { x, y, assignee, progress }
export const orderKey = (grid, x, y) => y * grid.size + x;

export function toggleDigOrder(grid, orders, x, y) {
  const tile = getTile(grid, x, y);
  const key = orderKey(grid, x, y);
  if (orders.has(key)) {
    orders.delete(key);
    return false;
  }
  if (!tile || TILE_TYPES[tile.type].kind !== 'minable') return false;
  orders.set(key, { x, y, assignee: null, progress: 0 });
  return true;
}

// Markiert alle abbaubaren Tiles im Rechteck; sind schon alle markiert, werden die Markierungen entfernt
export function setDigOrdersInRect(grid, orders, rect) {
  const minable = [];
  for (let y = rect.y0; y <= rect.y1; y++) {
    for (let x = rect.x0; x <= rect.x1; x++) {
      const tile = getTile(grid, x, y);
      if (tile && TILE_TYPES[tile.type].kind === 'minable') minable.push({ x, y });
    }
  }
  if (!minable.length) return { added: 0, removed: 0 };
  const missing = minable.filter((c) => !orders.has(orderKey(grid, c.x, c.y)));
  if (missing.length) {
    for (const c of missing) orders.set(orderKey(grid, c.x, c.y), { x: c.x, y: c.y, assignee: null, progress: 0 });
    return { added: missing.length, removed: 0 };
  }
  for (const c of minable) orders.delete(orderKey(grid, c.x, c.y));
  return { added: 0, removed: minable.length };
}

const NEIGHBORS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

function findDigAssignment(grid, dwarf, orders) {
  const start = dwarfTile(dwarf);
  let best = null;
  for (const order of orders.values()) {
    if (order.assignee) continue;
    for (const [dx, dy] of NEIGHBORS) {
      const stand = { x: order.x + dx, y: order.y + dy };
      if (!isWalkable(grid, stand.x, stand.y)) continue;
      const path = findPath(grid, start, stand);
      if (path && (!best || path.length < best.path.length)) best = { order, stand, path };
    }
  }
  return best;
}

function setReady(dwarf) {
  if (dwarf.task?.order && dwarf.task.order.assignee === dwarf.id) dwarf.task.order.assignee = null;
  dwarf.task = null;
  dwarf.status = 'ready';
}

// ctx: { grid, orders, stock }. Zwerge sind nicht steuerbar, sie wählen Aufgaben selbst.
export function updateDwarfBrain(dwarf, ctx, dt) {
  const { grid, orders, stock } = ctx;
  if (dwarf.status === 'ready') {
    dwarf.thinkTimer -= dt;
    if (dwarf.thinkTimer > 0 || !canDo(dwarf, 'dig')) return;
    dwarf.thinkTimer = 0.5;
    const job = findDigAssignment(grid, dwarf, orders);
    if (!job) return;
    job.order.assignee = dwarf.id;
    dwarf.task = { type: 'dig', order: job.order, stand: job.stand, phase: 'moving' };
    dwarf.path = job.path;
    dwarf.status = 'working';
    return;
  }
  const task = dwarf.task;
  if (dwarf.status !== 'working' || task?.type !== 'dig') return;
  if (!task.order) {
    if (!dwarf.path.length) setReady(dwarf);
    return;
  }
  const { order } = task;
  const tile = getTile(grid, order.x, order.y);
  const stillOrdered = orders.get(orderKey(grid, order.x, order.y)) === order;
  if (!stillOrdered || !tile || TILE_TYPES[tile.type].kind !== 'minable') {
    // Auftrag abgebrochen: aktuellen Schritt beenden, dann wieder bereit
    dwarf.path = dwarf.path.slice(0, 1);
    order.assignee = null;
    task.order = null;
    if (!dwarf.path.length) setReady(dwarf);
    return;
  }
  if (task.phase === 'moving' && !dwarf.path.length) task.phase = 'digging';
  if (task.phase === 'digging') {
    order.progress += dt * DIGGER_DIG_SPEED;
    if (order.progress >= TILE_TYPES[tile.type].digTime) {
      const resource = dig(tile);
      if (resource) stock[resource] = (stock[resource] ?? 0) + 1;
      orders.delete(orderKey(grid, order.x, order.y));
      setReady(dwarf);
    }
  }
}

export function describeActivity(dwarf, grid) {
  const status = DWARF_STATUS[dwarf.status].name;
  const task = dwarf.task;
  if (dwarf.status === 'ready') return `${status}: wartet auf Aufgabe`;
  if (task?.type === 'dig') {
    const o = task.order;
    if (!o) return `${status}: Auftrag beendet`;
    const name = TILE_TYPES[getTile(grid, o.x, o.y).type].name;
    if (task.phase === 'moving') return `${status}: geht zu ${task.stand.x}/${task.stand.y}, um ${name} (${o.x}/${o.y}) abzubauen`;
    const pct = Math.floor((o.progress / TILE_TYPES[getTile(grid, o.x, o.y).type].digTime) * 100);
    return `${status}: gräbt ${name} (${o.x}/${o.y}) ${pct}%`;
  }
  return status;
}
