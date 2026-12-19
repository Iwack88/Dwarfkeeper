import { BASE_TILE_PX, MIN_ZOOM, MAX_ZOOM, BASE_SIZE, TILE_TYPES, DWARF_ROLES } from './config.js';
import { createGrid, getTile } from './grid.js';
import { createDwarf, dwarfTile, moveDwarfTo, updateDwarf } from './creatures.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const info = document.getElementById('info');

const grid = createGrid();
const cam = { x: 0, y: 0, zoom: 1 };
let selected = null;
let selectedDwarf = null;

const baseStart = Math.floor((grid.size - BASE_SIZE) / 2);
const dwarfs = [0, 1, 2].map((i) => createDwarf('digger', baseStart + 3 + i, baseStart + 3));

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  draw();
}

function tilePx() {
  return BASE_TILE_PX * cam.zoom;
}

function clampCamera() {
  const world = grid.size * tilePx();
  const margin = 40;
  cam.x = Math.min(margin, Math.max(window.innerWidth - world - margin, cam.x));
  cam.y = Math.min(margin, Math.max(window.innerHeight - world - margin, cam.y));
  if (world + 2 * margin < window.innerWidth) cam.x = (window.innerWidth - world) / 2;
  if (world + 2 * margin < window.innerHeight) cam.y = (window.innerHeight - world) / 2;
}

function screenToTile(sx, sy) {
  const t = tilePx();
  return { x: Math.floor((sx - cam.x) / t), y: Math.floor((sy - cam.y) / t) };
}

function draw() {
  const t = tilePx();
  ctx.fillStyle = '#1b1b1f';
  ctx.fillRect(0, 0, window.innerWidth, window.innerHeight);
  const x0 = Math.max(0, Math.floor(-cam.x / t));
  const y0 = Math.max(0, Math.floor(-cam.y / t));
  const x1 = Math.min(grid.size - 1, Math.floor((window.innerWidth - cam.x) / t));
  const y1 = Math.min(grid.size - 1, Math.floor((window.innerHeight - cam.y) / t));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      ctx.fillStyle = TILE_TYPES[grid.tiles[y][x].type].color;
      ctx.fillRect(cam.x + x * t, cam.y + y * t, t + 0.5, t + 0.5);
    }
  }
  if (t >= 12) {
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= x1 + 1; x++) {
      ctx.moveTo(cam.x + x * t, cam.y + y0 * t);
      ctx.lineTo(cam.x + x * t, cam.y + (y1 + 1) * t);
    }
    for (let y = y0; y <= y1 + 1; y++) {
      ctx.moveTo(cam.x + x0 * t, cam.y + y * t);
      ctx.lineTo(cam.x + (x1 + 1) * t, cam.y + y * t);
    }
    ctx.stroke();
  }
  drawDwarfs(t);
  if (selected) {
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 3;
    ctx.strokeRect(cam.x + selected.x * t, cam.y + selected.y * t, t, t);
  }
}

function drawDwarfs(t) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const d of dwarfs) {
    const cx = cam.x + d.x * t;
    const cy = cam.y + d.y * t;
    const r = t * 0.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = DWARF_ROLES[d.role].color;
    ctx.fill();
    ctx.lineWidth = d === selectedDwarf ? 3 : 1.5;
    ctx.strokeStyle = d === selectedDwarf ? '#ffffff' : '#000000';
    ctx.stroke();
    ctx.font = `${Math.max(8, r * 1.2)}px sans-serif`;
    ctx.fillStyle = '#000';
    ctx.fillText(d.icon, cx, cy + 1);
  }
}

function dwarfInfo(d) {
  return `${d.icon} ${d.name} (${DWARF_ROLES[d.role].name}) Lv${d.level} · HP ${d.hp}/${d.maxHp} · Hunger ${d.hunger} · Schlaf ${d.sleep} · Moral ${d.morale} · Gehalt ${d.salary} · Tempo ${d.moveSpeed} · Schaden ${d.damage}`;
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const d of dwarfs) updateDwarf(d, dt);
  draw();
  requestAnimationFrame(loop);
}

// Touch / Maus über Pointer Events: 1 Finger = ziehen/tippen, 2 Finger = Pinch-Zoom
const pointers = new Map();
let dragDist = 0;
let pinchStart = null;

canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  dragDist = 0;
  if (pointers.size === 2) pinchStart = pinchState();
});

canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x;
  const dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pointers.size === 1) {
    dragDist += Math.abs(dx) + Math.abs(dy);
    cam.x += dx;
    cam.y += dy;
  } else if (pointers.size === 2 && pinchStart) {
    const s = pinchState();
    const newZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinchStart.zoom * (s.dist / pinchStart.dist)));
    // Welt-Punkt unter dem Pinch-Mittelpunkt bleibt fixiert
    cam.x = s.cx - pinchStart.wx * BASE_TILE_PX * newZoom;
    cam.y = s.cy - pinchStart.wy * BASE_TILE_PX * newZoom;
    cam.zoom = newZoom;
    dragDist = 999;
  }
  clampCamera();
  draw();
});

function endPointer(e) {
  const wasSingle = pointers.size === 1;
  pointers.delete(e.pointerId);
  pinchStart = null;
  if (e.type === 'pointerup' && wasSingle && dragDist < 8) selectAt(e.clientX, e.clientY);
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const old = tilePx();
  const wx = (e.clientX - cam.x) / old;
  const wy = (e.clientY - cam.y) / old;
  cam.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, cam.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
  cam.x = e.clientX - wx * tilePx();
  cam.y = e.clientY - wy * tilePx();
  clampCamera();
  draw();
}, { passive: false });

function pinchState() {
  const [a, b] = [...pointers.values()];
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  const t = tilePx();
  return {
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    cx,
    cy,
    zoom: cam.zoom,
    wx: (cx - cam.x) / t,
    wy: (cy - cam.y) / t,
  };
}

function selectAt(sx, sy) {
  const { x, y } = screenToTile(sx, sy);
  const tile = getTile(grid, x, y);
  const hit = dwarfs.find((d) => { const dt = dwarfTile(d); return dt.x === x && dt.y === y; });
  if (hit) {
    selectedDwarf = hit;
    selected = null;
    info.textContent = dwarfInfo(hit);
    return;
  }
  if (selectedDwarf && tile && moveDwarfTo(grid, selectedDwarf, { x, y })) {
    selected = { x, y };
    info.textContent = dwarfInfo(selectedDwarf);
    return;
  }
  selectedDwarf = null;
  selected = tile ? { x, y } : null;
  info.textContent = tile ? `Feld ${x}/${y}: ${TILE_TYPES[tile.type].name}` : 'Tippe auf ein Feld';
}

window.addEventListener('resize', () => {
  clampCamera();
  resize();
});

cam.zoom = 1;
cam.x = window.innerWidth / 2 - (baseStart + BASE_SIZE / 2) * tilePx();
cam.y = window.innerHeight / 2 - (baseStart + BASE_SIZE / 2) * tilePx();
clampCamera();
resize();
requestAnimationFrame(loop);
