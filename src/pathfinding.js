import { TILE_TYPES, WALKABLE_KINDS } from 'dk/config.js';
import { inBounds } from 'dk/grid.js';

export function isWalkable(grid, x, y) {
  return inBounds(grid, x, y) && WALKABLE_KINDS.includes(TILE_TYPES[grid.tiles[y][x].type].kind);
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// A* auf 4er-Nachbarschaft. Liefert Liste von Tiles (ohne Startfeld) oder null.
export function findPath(grid, from, to) {
  if (!isWalkable(grid, to.x, to.y)) return null;
  if (from.x === to.x && from.y === to.y) return [];
  const n = grid.size;
  const key = (x, y) => y * n + x;
  const g = new Map([[key(from.x, from.y), 0]]);
  const parent = new Map();
  const open = [{ x: from.x, y: from.y, f: 0 }];
  const closed = new Set();
  const h = (x, y) => Math.abs(x - to.x) + Math.abs(y - to.y);

  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const cur = open.splice(bi, 1)[0];
    const ck = key(cur.x, cur.y);
    if (closed.has(ck)) continue;
    closed.add(ck);
    if (cur.x === to.x && cur.y === to.y) {
      const path = [];
      let k = ck;
      while (k !== key(from.x, from.y)) {
        path.push({ x: k % n, y: Math.floor(k / n) });
        k = parent.get(k);
      }
      return path.reverse();
    }
    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isWalkable(grid, nx, ny)) continue;
      const nk = key(nx, ny);
      if (closed.has(nk)) continue;
      const ng = g.get(ck) + 1;
      if (ng < (g.get(nk) ?? Infinity)) {
        g.set(nk, ng);
        parent.set(nk, ck);
        open.push({ x: nx, y: ny, f: ng + h(nx, ny) });
      }
    }
  }
  return null;
}

// BFS-Distanzen (in Schritten) von from zu allen erreichbaren Tiles; -1 = nicht erreichbar
export function distanceMap(grid, from) {
  const n = grid.size;
  const dist = new Int32Array(n * n).fill(-1);
  const queue = [from.y * n + from.x];
  dist[queue[0]] = 0;
  for (let i = 0; i < queue.length; i++) {
    const k = queue[i];
    const x = k % n;
    const y = Math.floor(k / n);
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!isWalkable(grid, nx, ny) || dist[ny * n + nx] !== -1) continue;
      dist[ny * n + nx] = dist[k] + 1;
      queue.push(ny * n + nx);
    }
  }
  return dist;
}
