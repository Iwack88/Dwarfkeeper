import { DWARF_ROLES, DWARF_BASE_STATS, DWARF_FIRST_NAMES, DWARF_LAST_NAMES } from './config.js';
import { findPath } from './pathfinding.js';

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
    path: [],
  };
}

export function canDo(dwarf, ability) {
  return DWARF_ROLES[dwarf.role].abilities.includes(ability);
}

export function dwarfTile(dwarf) {
  return { x: Math.floor(dwarf.x), y: Math.floor(dwarf.y) };
}

export function moveDwarfTo(grid, dwarf, target) {
  // Von der Tile-Mitte des aktuellen Felds aus planen; laufender Schritt wird beendet
  const start = dwarf.path.length ? dwarf.path[0] : dwarfTile(dwarf);
  const path = findPath(grid, start, target);
  if (!path) return false;
  dwarf.path = dwarf.path.length ? [dwarf.path[0], ...path] : path;
  return true;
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
