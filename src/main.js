import { BASE_TILE_PX, MIN_ZOOM, MAX_ZOOM, BASE_SIZE, TILE_TYPES, DWARF_ROLES, DWARF_STATUS, RESOURCE_ICONS, START_GOLD, MORALE_ANGRY_BELOW, PAYDAY_INTERVAL, MUSHROOM_GROW_TIME, BEER_BREW_TIME, BEER_PRICE, GATE_SIGHT_RANGE, PLAYER_WALL_COLOR, ENEMY_WALL_COLOR, FLOOR_LINE_COLOR, ROOMS } from 'dk/config.js';
import { createGrid, getTile, getRoom, listRooms, canDig, getThroneHp } from 'dk/grid.js';
import { buildableRooms, buildableTiles, costFor, buildRoom } from 'dk/building.js';
import { createEnemyBot, botDecide, botBuildRoom, updateEnemyBot, countEnemyGold } from 'dk/bot.js';
import { createDwarf, createGoblin, dwarfTile, updateDwarf, updateDwarfBrain, updateGoblinCombat, setAlarm, assignTasks, startPayday, toggleOrder, setOrdersInRect, describeActivity, orderDuration, ORDER_TYPES } from 'dk/creatures.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const info = document.getElementById('info');

const grid = createGrid();
const cam = { x: 0, y: 0, zoom: 1 };
let selected = null;
let selectedDwarf = null;
let selectedRoomSeed = null; // Tile eines ausgewählten Raums
const LONG_PRESS_MS = 400;
let pressTimer = null;
let areaStart = null;
let areaRect = null;
let alarmMode = false;
let alarmMarker = null;
const orders = new Map();
const items = new Map(); // liegende Ressourcen: Tile-Key -> { x, y, resource, amount, assignee }
const enemies = [];
const stock = { gold: START_GOLD };
let buildType = null; // gewählter Raumtyp im Baumodus
const stockEl = document.getElementById('stock');
const paydayFill = document.getElementById('payday-fill');

const notifications = [];
let nextNotificationId = 1;
const notificationsPanel = document.getElementById('notifications');
const notificationsList = document.getElementById('notifications-list');
const notificationsButton = document.getElementById('btn-notifications');

function notify(text, dwarfId = null) {
  if (text && typeof text === 'object') {
    dwarfId = text.dwarfId ?? dwarfId;
    var enemyId = text.enemyId ?? null;
    text = text.text;
  }
  if (typeof text !== 'string' || !text.trim()) return;
  notifications.unshift({ id: nextNotificationId++, text, dwarfId, enemyId: enemyId ?? null, unseen: true });
  renderNotifications();
}

function renderNotifications() {
  notificationsList.replaceChildren();
  const unseen = notifications.some((n) => n.unseen);
  notificationsButton.classList.toggle('unseen', unseen);
  for (const notice of notifications) {
    const row = document.createElement('div');
    row.className = `notification${notice.unseen ? ' unseen' : ''}`;
    const text = document.createElement('button');
    text.type = 'button';
    text.className = 'notice-text';
    text.textContent = notice.text;
    text.addEventListener('click', () => {
      notice.unseen = false;
      if (notice.dwarfId != null) {
        const dwarf = dwarfs.find((d) => d.id === notice.dwarfId);
        if (dwarf) focusDwarf(dwarf);
      }
      if (notice.enemyId != null) {
        const enemy = enemies.find((e) => e.id === notice.enemyId);
        if (enemy) {
          cam.zoom = Math.max(cam.zoom, 1);
          cam.x = window.innerWidth / 2 - enemy.x * tilePx();
          cam.y = window.innerHeight / 2 - enemy.y * tilePx();
          clampCamera();
        }
      }
      renderNotifications();
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'notice-delete';
    remove.textContent = '✕';
    remove.addEventListener('click', () => {
      const index = notifications.findIndex((n) => n.id === notice.id);
      if (index >= 0) notifications.splice(index, 1);
      renderNotifications();
    });
    row.append(text, remove);
    notificationsList.append(row);
  }
}

const baseStart = grid.playerBase?.x ?? Math.floor((grid.size - BASE_SIZE) / 2);
const baseY = grid.playerBase?.y ?? Math.floor((grid.size - BASE_SIZE) / 2);
const dwarfs = [
  ...[0, 1, 2].map((i) => createDwarf('digger', baseStart + 3 + i, baseY + 3)),
  createDwarf('porter', baseStart + 3, baseY + 4),
  createDwarf('porter', baseStart + 4, baseY + 4),
];

const botUnits = [
  ...[0, 1, 2].map((i) => createDwarf('digger', grid.enemyBase.x + 3 + i, grid.enemyBase.y + 3, 'enemy')),
  createDwarf('porter', grid.enemyBase.x + 3, grid.enemyBase.y + 4, 'enemy'),
  createDwarf('porter', grid.enemyBase.x + 4, grid.enemyBase.y + 4, 'enemy'),
];

const botState = createEnemyBot(grid);
botState.diggers = 3;
botState.porters = 2;
botState.threat = 'Aufbau';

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
  rebuildVisibleTiles();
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
      if ((grid.tiles[y][x].type === 'gate' || grid.tiles[y][x].type === 'gate_owned') && t >= 12) {
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${Math.max(8, t * 0.5)}px sans-serif`;
        ctx.fillText('🚪', cam.x + (x + 0.5) * t, cam.y + (y + 0.5) * t);
      }
      if (grid.tiles[y][x].type === 'enemy_throne' && t >= 12) {
        ctx.fillStyle = '#fff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `${Math.max(8, t * 0.5)}px sans-serif`;
        ctx.fillText('💀', cam.x + (x + 0.5) * t, cam.y + (y + 0.5) * t);
      }
      const vein = TILE_TYPES[grid.tiles[y][x].type].vein;
      if (vein) drawVeins(cam.x + x * t, cam.y + y * t, t, x, y, vein);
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
  drawClaimed(t, x0, y0, x1, y1);
  drawOrders(t);
  drawRoomOutline(t);
  drawItems(t);
  drawEnemies(t);
  drawBotUnits(t);
  drawDwarfs(t);
  if (areaRect) {
    const r = areaRect;
    if (buildType) {
      ctx.fillStyle = 'rgba(180, 139, 224, 0.45)';
      for (const c of buildableTiles(grid, r)) ctx.fillRect(cam.x + c.x * t, cam.y + c.y * t, t, t);
    }
    ctx.fillStyle = 'rgba(255, 211, 77, 0.25)';
    ctx.fillRect(cam.x + r.x0 * t, cam.y + r.y0 * t, (r.x1 - r.x0 + 1) * t, (r.y1 - r.y0 + 1) * t);
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 2;
    ctx.strokeRect(cam.x + r.x0 * t, cam.y + r.y0 * t, (r.x1 - r.x0 + 1) * t, (r.y1 - r.y0 + 1) * t);
  }
  if (selected) {
    ctx.strokeStyle = '#ffd34d';
    ctx.lineWidth = 3;
    ctx.strokeRect(cam.x + selected.x * t, cam.y + selected.y * t, t, t);
  }
  if (alarmMarker) {
    ctx.strokeStyle = '#ff4b4b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cam.x + (alarmMarker.x + 0.5) * t, cam.y + (alarmMarker.y + 0.5) * t, t * 0.42, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#050507';
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!visibleTiles.has(y * grid.size + x)) {
        ctx.fillRect(cam.x + x * t, cam.y + y * t, t + 0.5, t + 0.5);
      }
    }
  }
}

// Deterministische Adern/Flecken, damit sie beim Neuzeichnen nicht flackern
function drawVeins(px, py, t, x, y, color) {
  let h = (x * 73856093) ^ (y * 19349663);
  const rnd = () => {
    h = (h * 1103515245 + 12345) & 0x7fffffff;
    return h / 0x7fffffff;
  };
  ctx.fillStyle = color;
  const n = t >= 14 ? 6 : 3;
  const size = Math.max(1.5, t * 0.13);
  for (let i = 0; i < n; i++) ctx.fillRect(px + rnd() * (t - size), py + rnd() * (t - size), size, size);
  if (t >= 14) {
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, t * 0.06);
    ctx.beginPath();
    const sx = px + rnd() * t * 0.5;
    const sy = py + rnd() * t * 0.5;
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx + t * 0.4, sy + t * 0.3);
    ctx.stroke();
  }
}

// Goldhaufen im Thronsaal, Größe nach Füllstand
function drawThroneGold(px, py, t, tile) {
  const gold = tile.stored.gold ?? 0;
  if (!gold) return;
  const coins = 1 + Math.floor((gold / ROOMS.throne_hall.capacity.gold) * 8);
  const r = Math.max(2, t * 0.09);
  ctx.fillStyle = '#f0c93a';
  ctx.strokeStyle = '#8a6a00';
  ctx.lineWidth = 1;
  for (let i = 0; i < coins; i++) {
    const cx = px + t * (0.25 + 0.25 * (i % 3));
    const cy = py + t * (0.3 + 0.2 * Math.floor(i / 3));
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}

const isClaimed = (x, y) => {
  const tile = getTile(grid, x, y);
  if (!tile) return false;
  if (TILE_TYPES[tile.type].kind === 'claimed') return true;
  if (tile.type === 'gate_owned') return true;
  return tile.owner === 'enemy'
    ? TILE_TYPES[tile.type].kind === 'room'
    : TILE_TYPES[tile.type].kind === 'room' && TILE_TYPES[tile.type].room !== 'gate';
};

let visibleTiles = new Set();
let devFogEnabled = true;

function rebuildVisibleTiles() {
  visibleTiles = new Set();
  if (!devFogEnabled) {
    for (let y = 0; y < grid.size; y++) {
      for (let x = 0; x < grid.size; x++) visibleTiles.add(y * grid.size + x);
    }
    return;
  }
  const addSight = (cx, cy) => {
    for (let dy = -GATE_SIGHT_RANGE; dy <= GATE_SIGHT_RANGE; dy++) {
      for (let dx = -GATE_SIGHT_RANGE; dx <= GATE_SIGHT_RANGE; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && y >= 0 && x < grid.size && y < grid.size) visibleTiles.add(y * grid.size + x);
      }
    }
  };
  for (const d of dwarfs) addSight(Math.floor(d.x), Math.floor(d.y));
  for (let y = 0; y < grid.size; y++) {
    for (let x = 0; x < grid.size; x++) {
      const tile = grid.tiles[y][x];
      const kind = TILE_TYPES[tile.type].kind;
      if ((kind === 'claimed' && tile.owner !== 'enemy') || tile.type === 'gate_owned' || (kind === 'room' && TILE_TYPES[tile.type].room !== 'gate' && tile.owner !== 'enemy')) addSight(x, y);
    }
  }
}

// Steinboden mit hellerer Steinmauer an allen Seiten, die nicht an ein eroberte Nachbar-Tile grenzen.
// Ecken: außen (zwei Mauern treffen sich) und innen (beide Nachbarn erobert, Diagonale nicht).
function drawClaimed(t, x0, y0, x1, y1) {
  const w = Math.max(2, t * 0.16);
  const wall = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isClaimed(x, y)) continue;
      const px = cam.x + x * t;
      const py = cam.y + y * t;
      ctx.fillStyle = TILE_TYPES[grid.tiles[y][x].type].color;
      ctx.fillRect(px, py, t + 0.5, t + 0.5);
      if (t >= 14) {
        // Steinplatten: Fugen am Tile-Rand und eine Mittelfuge
        ctx.strokeStyle = FLOOR_LINE_COLOR;
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);
        ctx.beginPath();
        ctx.moveTo(px, py + t / 2);
        ctx.lineTo(px + t, py + t / 2);
        ctx.moveTo(px + t / 2, py);
        ctx.lineTo(px + t / 2, py + t / 2);
        ctx.stroke();
      }
      if (grid.tiles[y][x].type === 'throne_hall') {
        drawThroneGold(px, py, t, grid.tiles[y][x]);
      }
      if (grid.tiles[y][x].type === 'enemy_throne_hall') {
        drawThroneGold(px, py, t, grid.tiles[y][x]);
      }
      if (grid.tiles[y][x].type === 'treasury') {
        drawThroneGold(px, py, t, grid.tiles[y][x]);
      }
      if (grid.tiles[y][x].type === 'throne' && t >= 14) {
        ctx.fillStyle = '#ffd34d';
        ctx.beginPath();
        ctx.moveTo(px + t * 0.2, py + t * 0.7);
        ctx.lineTo(px + t * 0.25, py + t * 0.3);
        ctx.lineTo(px + t * 0.4, py + t * 0.48);
        ctx.lineTo(px + t * 0.5, py + t * 0.22);
        ctx.lineTo(px + t * 0.6, py + t * 0.48);
        ctx.lineTo(px + t * 0.75, py + t * 0.3);
        ctx.lineTo(px + t * 0.8, py + t * 0.7);
        ctx.closePath();
        ctx.fill();
        const hp = grid.tiles[y][x].throneHp ?? 100;
        const barWidth = t * 0.8;
        ctx.fillStyle = '#3a1a1a';
        ctx.fillRect(px + t * 0.1, py + t * 0.82, barWidth, Math.max(3, t * 0.08));
        ctx.fillStyle = hp > 30 ? '#4caf50' : '#d64b4b';
        ctx.fillRect(px + t * 0.1, py + t * 0.82, barWidth * Math.max(0, hp) / 100, Math.max(3, t * 0.08));
      }
      if (grid.tiles[y][x].type === 'mushroom_farm' && t >= 14) {
        const mushroom = grid.tiles[y][x];
        if (mushroom.mushroomReady) {
          ctx.font = `${Math.max(8, t * 0.42)}px sans-serif`;
          ctx.fillStyle = '#fff';
          ctx.fillText('🍄', px + t / 2, py + t * 0.58);
        } else {
          const growth = Math.min(1, (mushroom.mushroomGrowth ?? 0) / MUSHROOM_GROW_TIME);
          ctx.fillStyle = 'rgba(180, 106, 179, 0.85)';
          ctx.fillRect(px + t * 0.25, py + t * 0.72, t * 0.5 * growth, Math.max(2, t * 0.08));
        }
      }
      if (grid.tiles[y][x].type === 'brewery' && t >= 14) {
        const barrel = grid.tiles[y][x];
        ctx.font = `${Math.max(8, t * 0.42)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(barrel.beerReady ? '🍺' : barrel.supplied ? '🛢️' : '◻', px + t / 2, py + t / 2);
        if (barrel.supplied && !barrel.beerReady) {
          const progress = Math.min(1, (barrel.brewProgress ?? 0) / BEER_BREW_TIME);
          ctx.fillStyle = '#ffd34d';
          ctx.fillRect(px + t * 0.15, py + t * 0.82, t * 0.7 * progress, Math.max(2, t * 0.07));
        }
      }
      if (grid.tiles[y][x].type === 'tavern' && t >= 14) {
        const table = grid.tiles[y][x];
        ctx.font = `${Math.max(8, t * 0.42)}px sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fff';
        ctx.fillText(table.beer ? '🍻' : '▦', px + t / 2, py + t / 2);
      }
      if (grid.tiles[y][x].bed != null && t >= 14) {
        ctx.fillStyle = '#7a3b3b';
        ctx.fillRect(px + t * 0.18, py + t * 0.3, t * 0.64, t * 0.4);
        ctx.fillStyle = '#e8e0d0';
        ctx.fillRect(px + t * 0.22, py + t * 0.34, t * 0.2, t * 0.32);
      } else if (grid.tiles[y][x].bedReserved != null && t >= 14) {
        ctx.strokeStyle = '#b48be0';
        ctx.strokeRect(px + t * 0.18, py + t * 0.3, t * 0.64, t * 0.4);
      }
      if (grid.tiles[y][x].type === 'infirmary' && t >= 14) {
        ctx.strokeStyle = '#f4b6bc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + t * 0.5, py + t * 0.25);
        ctx.lineTo(px + t * 0.5, py + t * 0.75);
        ctx.moveTo(px + t * 0.25, py + t * 0.5);
        ctx.lineTo(px + t * 0.75, py + t * 0.5);
        ctx.stroke();
        if (grid.tiles[y][x].patientBed != null) {
          ctx.fillStyle = '#e44b4b';
          ctx.fillRect(px + t * 0.22, py + t * 0.18, t * 0.56, t * 0.64);
        }
      }
      const n = isClaimed(x, y - 1);
      const e = isClaimed(x + 1, y);
      const s = isClaimed(x, y + 1);
      const wst = isClaimed(x - 1, y);
      if (!(n && e && s && wst && isClaimed(x - 1, y - 1) && isClaimed(x + 1, y - 1) && isClaimed(x - 1, y + 1) && isClaimed(x + 1, y + 1))) {
        wall.push({ px, py, n, e, s, w: wst, x, y, owner: grid.tiles[y][x].owner ?? 'player' });
      }
    }
  }
  for (const c of wall) {
    const { px, py } = c;
    ctx.fillStyle = c.owner === 'enemy' ? ENEMY_WALL_COLOR : PLAYER_WALL_COLOR;
    if (!c.n) ctx.fillRect(px, py, t, w);
    if (!c.s) ctx.fillRect(px, py + t - w, t, w);
    if (!c.w) ctx.fillRect(px, py, w, t);
    if (!c.e) ctx.fillRect(px + t - w, py, w, t);
    // Innenecken: beide Nachbarn erobert, aber Diagonale nicht
    if (c.n && c.w && !isClaimed(c.x - 1, c.y - 1)) ctx.fillRect(px, py, w, w);
    if (c.n && c.e && !isClaimed(c.x + 1, c.y - 1)) ctx.fillRect(px + t - w, py, w, w);
    if (c.s && c.w && !isClaimed(c.x - 1, c.y + 1)) ctx.fillRect(px, py + t - w, w, w);
    if (c.s && c.e && !isClaimed(c.x + 1, c.y + 1)) ctx.fillRect(px + t - w, py + t - w, w, w);
  }
}

function drawOrders(t) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const o of orders.values()) {
    const px = cam.x + o.x * t;
    const py = cam.y + o.y * t;
    const def = ORDER_TYPES[o.type];
    ctx.strokeStyle = def.color;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(px + 2, py + 2, t - 4, t - 4);
    ctx.setLineDash([]);
    if (t >= 16) {
      ctx.font = `${t * 0.45}px sans-serif`;
      ctx.fillText(def.icon, px + t / 2, py + t / 2);
    }
    if (o.progress > 0) {
      ctx.fillStyle = '#4caf50';
      ctx.fillRect(px + 2, py + t - 6, (t - 4) * Math.min(1, o.progress / orderDuration(grid, o)), 4);
    }
  }
}

function roomParts(room) {
  const parts = Object.keys(room.capacity).map((r) => `${RESOURCE_ICONS[r]} ${room.stored[r]}/${room.capacity[r]}`);
  if (room.slots) parts.push(`🛏️ ${room.slots.used}/${room.slots.total}`);
  if (room.mushrooms) parts.push(`🍄 ${room.mushrooms.ready}/${room.mushrooms.total}`);
  if (room.gate) parts.push(`🚪 Level ${room.gate.level} · Digger ${room.gate.charges} · Träger ${room.gate.porterCharges ?? 0} · Säufer ${room.gate.drunkardCharges ?? 0}`);
  if (room.infirmaryBeds) parts.push(`🏥 ${room.infirmaryBeds.occupied}/${room.infirmaryBeds.total} Betten`);
  if (room.breweryBarrels) parts.push(`🍺 ${room.breweryBarrels.ready}/${room.breweryBarrels.total} Fässer`);
  if (room.tavernTables) parts.push(`🍻 ${room.tavernTables.withBeer}/${room.tavernTables.total} Tische mit Bier`);
  if (room.throne) parts.push(`👑 Thron HP ${room.throne.hp}/${room.throne.maxHp}`);
  return parts;
}

function roomInfo(room) {
  const parts = roomParts(room);
  return `${ROOMS[room.type].name} · ${room.tiles.length} Felder · ${parts.join('  ')}`;
}

// Farbige Linie um alle zusammenhängenden Tiles des ausgewählten Raums
function drawRoomOutline(t) {
  if (!selectedRoomSeed) return;
  const room = getRoom(grid, selectedRoomSeed.x, selectedRoomSeed.y);
  if (!room) {
    selectedRoomSeed = null;
    return;
  }
  const has = (x, y) => room.keys.has(y * grid.size + x);
  ctx.strokeStyle = ROOMS[room.type].color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (const { x, y } of room.tiles) {
    const px = cam.x + x * t;
    const py = cam.y + y * t;
    if (!has(x, y - 1)) { ctx.moveTo(px, py); ctx.lineTo(px + t, py); }
    if (!has(x, y + 1)) { ctx.moveTo(px, py + t); ctx.lineTo(px + t, py + t); }
    if (!has(x - 1, y)) { ctx.moveTo(px, py); ctx.lineTo(px, py + t); }
    if (!has(x + 1, y)) { ctx.moveTo(px + t, py); ctx.lineTo(px + t, py + t); }
  }
  ctx.stroke();
}

function drawItems(t) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.max(8, t * 0.5)}px sans-serif`;
  for (const i of items.values()) ctx.fillText(RESOURCE_ICONS[i.resource], cam.x + (i.x + 0.5) * t, cam.y + (i.y + 0.5) * t);
}

function drawEnemies(t) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const enemy of enemies) {
    const cx = cam.x + enemy.x * t + t * 0.12;
    const cy = cam.y + enemy.y * t - t * 0.12;
    const r = t * 0.34;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = enemy.owner === 'neutral' ? '#bfc5ca' : enemy.owner === 'enemy' ? '#7e2f2f' : '#7e2f2f';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = enemy.owner === 'neutral' ? '#ffffff' : '#e44b4b';
    ctx.stroke();
    ctx.font = `${Math.max(8, r * 1.25)}px sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.fillText(enemy.icon, cx, cy);
    const barWidth = r * 1.6;
    ctx.fillStyle = '#3a1a1a';
    ctx.fillRect(cx - barWidth / 2, cy + r * 0.9, barWidth, Math.max(3, t * 0.08));
    ctx.fillStyle = '#d64b4b';
    ctx.fillRect(cx - barWidth / 2, cy + r * 0.9, barWidth * Math.max(0, enemy.hp / enemy.maxHp), Math.max(3, t * 0.08));
  }
}

function drawBotUnits(t) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const d of botUnits) {
    const cx = cam.x + d.x * t;
    const cy = cam.y + d.y * t;
    const r = t * 0.38;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = DWARF_ROLES[d.role].color;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d65b4b';
    ctx.stroke();
    ctx.font = `${Math.max(8, r * 1.2)}px sans-serif`;
    ctx.fillStyle = '#000';
    ctx.fillText(DWARF_ROLES[d.role].icon, cx, cy);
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
    if (d.carrying) {
      ctx.font = `${Math.max(8, r * 0.9)}px sans-serif`;
      ctx.fillText(RESOURCE_ICONS[d.carrying.resource], cx - r * 0.8, cy + r * 0.8);
    }
    if (t >= 16) {
      ctx.font = `${Math.max(8, r * 0.8)}px sans-serif`;
      if (d.morale < MORALE_ANGRY_BELOW) ctx.fillText('😠', cx - r * 0.8, cy - r * 0.8);
      ctx.fillText(d.status === 'resting' && d.path.length ? '🛏️' : DWARF_STATUS[d.status].icon, cx + r * 0.8, cy - r * 0.8);
    }
  }
}

function dwarfInfo(d) {
  const buff = d.beerBuff > 0 ? ` · Bier-Buff ${Math.ceil(d.beerBuff)}s` : '';
  return `${d.icon} ${d.name} (${DWARF_ROLES[d.role].name}) Lv${d.level} · ${describeActivity(d, grid)}\nHP ${d.hp}/${d.maxHp} · Hunger ${Math.floor(d.hunger)} · Erschöpfung ${Math.floor(d.exhaustion)}% · Moral ${Math.floor(d.morale)}${d.morale < MORALE_ANGRY_BELOW ? ' 😠' : ''} · Gehalt ${d.salary} · Tempo ${d.moveSpeed} · Schaden ${d.damage}${buff}`;
}

function stockText() {
  const parts = Object.entries(stock).map(([k, v]) => `${RESOURCE_ICONS[k]} ${v}`);
  return parts.length ? parts.join('  ') : 'Lager leer';
}

function syncGoldStock() {
  let gold = 0;
  for (const row of grid.tiles) {
    for (const tile of row) {
      const roomType = TILE_TYPES[tile.type].room;
      if (roomType !== 'throne_hall' && roomType !== 'treasury') continue;
      if (tile.type === 'throne') continue;
      gold += tile.stored?.gold ?? 0;
    }
  }
  stock.gold = gold;
}

let last = performance.now();
let assignTimer = 0;
let paydayTimer = PAYDAY_INTERVAL;
let throneDefeatNotified = false;
let botDecisionTimer = 8;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  updateRecruitButton();
  botDecisionTimer -= dt;
  if (botDecisionTimer <= 0) {
    botDecisionTimer = 10;
    const neutralNearby = enemies.some((enemy) => enemy.owner === 'neutral'
      && Math.hypot(enemy.x - (grid.enemyBase.x + 4), enemy.y - (grid.enemyBase.y + 4)) <= 16);
    if (neutralNearby) {
      botState.threat = 'Feindliche Wesen erkannt';
      if (devBotNotifications) notify('Gegnerischer Bot bekämpft neutrale Wesen');
    }
    botState.threat = botDecide(botState, grid);
    if (devBotNotifications) notify(`Gegnerischer Bot: ${botState.threat}`);
    refreshBotState();
  }
  for (const row of grid.tiles) {
    for (const tile of row) {
      if (TILE_TYPES[tile.type].room !== 'mushroom_farm' || tile.mushroomReady) continue;
      tile.mushroomGrowth = (tile.mushroomGrowth ?? 0) + dt;
      if (tile.mushroomGrowth >= MUSHROOM_GROW_TIME) {
        tile.mushroomGrowth = MUSHROOM_GROW_TIME;
        tile.mushroomReady = true;
      }
    }
  }
  assignTimer -= dt;
  paydayTimer -= dt;
  if (paydayTimer <= 0) {
    paydayTimer = PAYDAY_INTERVAL;
    startPayday(dwarfs);
    notify('Zahltag: Die Zwerge gehen zum Thronsaal');
  }
  if (getThroneHp(grid) <= 0 && !throneDefeatNotified) {
    throneDefeatNotified = true;
    notify('Der Thron wurde zerstört. Das Reich ist verloren.');
    info.textContent = 'Niederlage: Der Thron hat 0 HP';
  }
  const paydayProgress = Math.min(1, Math.max(0, 1 - paydayTimer / PAYDAY_INTERVAL));
  paydayFill.style.width = `${paydayProgress * 100}%`;
  if (assignTimer <= 0) {
    assignTimer = 0.5;
    assignTasks(dwarfs, { grid, orders, stock, items, enemies, dwarfs, notify });
  }
  for (let i = dwarfs.length - 1; i >= 0; i--) {
    const d = dwarfs[i];
    updateDwarfBrain(d, { grid, orders, stock, items, enemies, dwarfs, notify }, dt);
    updateDwarf(d, dt);
    if (d.morale <= 0) {
      if (d.task?.order) d.task.order.assignee = null;
      notify(`${d.name} hat keine Moral mehr und verlässt das Reich`, d.id);
      dwarfs.splice(i, 1);
      if (selectedDwarf === d) selectedDwarf = null;
    }
  }
  updateEnemyBot(botState, grid, botUnits, dt);
  for (const botUnit of botUnits) updateDwarf(botUnit, dt);

  for (let i = enemies.length - 1; i >= 0; i--) {
    updateGoblinCombat(enemies[i], dwarfs, { grid, enemies, enemyUnits: enemies, notify }, dt);
    if (enemies[i].hp <= 0) enemies.splice(i, 1);
  }
  if (selectedDwarf) info.textContent = dwarfInfo(selectedDwarf);
  else if (selectedRoomSeed) {
    const room = getRoom(grid, selectedRoomSeed.x, selectedRoomSeed.y);
    if (room) info.textContent = roomInfo(room);
  }
  syncGoldStock();
  stockEl.textContent = stockText();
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
  clearTimeout(pressTimer);
  if (pointers.size === 1 && buildType) {
    // Im Baumodus startet die Auswahl sofort
    const c = screenToTile(e.clientX, e.clientY);
    if (getTile(grid, c.x, c.y)) {
      areaStart = c;
      areaRect = rectOf(c, c);
    }
  } else if (pointers.size === 1) {
    // Langes Drücken auf ein abbaubares Tile startet die Bereichsauswahl
    const { clientX, clientY } = e;
    pressTimer = setTimeout(() => {
      if (pointers.size !== 1 || dragDist >= 8) return;
      const c = screenToTile(clientX, clientY);
      if (!canDig(getTile(grid, c.x, c.y) ?? { type: 'bedrock' })) return;
      areaStart = c;
      areaRect = rectOf(c, c);
      navigator.vibrate?.(20);
    }, LONG_PRESS_MS);
  }
  if (pointers.size === 2) {
    clearTimeout(pressTimer);
    areaStart = null;
    areaRect = null;
    pinchStart = pinchState();
  }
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
    if (dragDist >= 8 && !areaStart) clearTimeout(pressTimer);
    if (areaStart) {
      areaRect = rectOf(areaStart, clampTile(screenToTile(e.clientX, e.clientY)));
    } else {
      cam.x += dx;
      cam.y += dy;
    }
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
  clearTimeout(pressTimer);
  const rect = areaRect;
  areaStart = null;
  areaRect = null;
  if (e.type !== 'pointerup' || !wasSingle) return;
  if (rect) onAreaSelected(rect);
  else if (dragDist < 8) selectAt(e.clientX, e.clientY);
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

function clampTile(c) {
  return { x: Math.min(grid.size - 1, Math.max(0, c.x)), y: Math.min(grid.size - 1, Math.max(0, c.y)) };
}

function rectOf(a, b) {
  return { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
}

// Zentrale Stelle für Bereichsauswahl; später hier weitere Modi (z.B. Bauen) ergänzen
function onAreaSelected(rect) {
  if (buildType) {
    const wanted = buildableTiles(grid, rect).length;
    const { built } = buildRoom(grid, stock, buildType, rect);
    const name = ROOMS[buildType].name;
    if (!wanted) info.textContent = 'Nur auf eroberten Feldern baubar';
    else if (built < wanted) info.textContent = `${name}: ${built}/${wanted} Felder gebaut (zu wenig Rohstoffe)`;
    else info.textContent = `${name}: ${built} Felder gebaut`;
    const msg = info.textContent;
    setBuildType(null);
    info.textContent = msg;
    return;
  }
  selectedRoomSeed = null;
  selectedDwarf = null;
  selected = null;
  const { added, removed } = setOrdersInRect(grid, orders, rect);
  if (added) info.textContent = `${added} Aufträge markiert`;
  else if (removed) info.textContent = `${removed} Markierungen entfernt`;
  else info.textContent = 'Keine passenden Felder im Bereich';
}

function selectAt(sx, sy) {
  const { x, y } = screenToTile(sx, sy);
  const tile = getTile(grid, x, y);
  if (alarmMode) {
    alarmMarker = { x, y };
    setAlarm(dwarfs, grid, alarmMarker);
    alarmMode = false;
    document.getElementById('btn-alarm').classList.remove('active');
    notify(`Alarm gesetzt bei Feld ${x}/${y}`);
    info.textContent = 'Alarm: Kreaturen rücken zum markierten Feld aus';
    return;
  }
  const hit = dwarfs.find((d) => { const dt = dwarfTile(d); return dt.x === x && dt.y === y; });
  if (hit) {
    selectedRoomSeed = null;
    selectedDwarf = hit;
    selected = null;
    info.textContent = dwarfInfo(hit);
    return;
  }
  selectedDwarf = null;
  selectedRoomSeed = getRoom(grid, x, y) ? { x, y } : null;
  selected = tile && !selectedRoomSeed ? { x, y } : null;
  if (selectedRoomSeed) return;
  if (!tile) {
    info.textContent = 'Tippe auf ein Feld';
    return;
  }
  const marked = toggleOrder(grid, orders, x, y);
  const name = TILE_TYPES[tile.type].name;
  info.textContent = `Feld ${x}/${y}: ${name}${marked ? ' – Auftrag markiert' : ''}`;
}

window.addEventListener('resize', () => {
  clampCamera();
  resize();
});

cam.zoom = 1;
cam.x = window.innerWidth / 2 - (baseStart + BASE_SIZE / 2) * tilePx();
cam.y = window.innerHeight / 2 - (baseY + BASE_SIZE / 2) * tilePx();
clampCamera();
resize();
requestAnimationFrame(loop);

// UI: Auswahl-Modus und Kreaturen-Übersicht
const panel = document.getElementById('creatures');
const list = document.getElementById('creatures-list');
let panelTimer = null;

const smalls = new Map();

function renderCreatures() {
  list.replaceChildren();
  smalls.clear();
  for (const [roleId, role] of Object.entries(DWARF_ROLES)) {
    const members = dwarfs.filter((d) => d.role === roleId);
    const title = document.createElement('div');
    title.className = 'cat-title';
    title.textContent = `${role.icon} ${role.name} (${members.length})`;
    list.append(title);
    for (const d of members) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'creature';
      const text = document.createElement('span');
      text.textContent = `${d.icon} ${d.name}`;
      const small = document.createElement('small');
      smalls.set(d, small);
      text.append(small);
      b.append(text);
      b.addEventListener('click', () => focusDwarf(d));
      list.append(b);
    }
  }
}

// Nur Texte aktualisieren, damit Buttons beim Antippen nicht neu aufgebaut werden
function refreshCreatures() {
  for (const [d, el] of smalls) {
    el.textContent = `${DWARF_STATUS[d.status].icon} ${describeActivity(d, grid)} · HP ${d.hp}/${d.maxHp}`;
  }
}

function closeCreatures() {
  panel.hidden = true;
  clearInterval(panelTimer);
}

function focusDwarf(d) {
  selectedRoomSeed = null;
  selectedDwarf = d;
  selected = null;
  cam.zoom = Math.max(cam.zoom, 1);
  cam.x = window.innerWidth / 2 - d.x * tilePx();
  cam.y = window.innerHeight / 2 - d.y * tilePx();
  clampCamera();
  closeCreatures();
  notificationsPanel.hidden = true;
}

document.getElementById('btn-creatures').addEventListener('click', () => {
  closeRooms();
  renderCreatures();
  refreshCreatures();
  panel.hidden = false;
  panelTimer = setInterval(refreshCreatures, 500);
});
document.getElementById('creatures-close').addEventListener('click', closeCreatures);

// Räume-Übersicht: nach Raumtyp gruppiert, Auswahl springt zum Raum
const roomsPanel = document.getElementById('rooms');
const roomsList = document.getElementById('rooms-list');
let roomsTimer = null;
const roomTexts = new Map(); // Seed-Tile-Key -> { el, seed }
const roomRecruitButtons = new Map();

function roomSummary(room) {
  const parts = roomParts(room);
  return `${room.tiles.length} Felder · ${parts.join('  ')}`;
}

function withdrawTreasureGold(amount) {
  let left = amount;
  let availableGold = 0;
  for (const row of grid.tiles) {
    for (const tile of row) {
      if (!['throne_hall', 'treasury'].includes(TILE_TYPES[tile.type].room)) continue;
      if (tile.type === 'throne') continue;
      availableGold += Math.max(0, (tile.stored?.gold ?? 0) - (tile.reserved?.gold ?? 0));
    }
  }
  if (availableGold < amount) return false;
  for (const row of grid.tiles) {
    for (const tile of row) {
      if (left <= 0) break;
      if (!['throne_hall', 'treasury'].includes(TILE_TYPES[tile.type].room)) continue;
      if (tile.type === 'throne') continue;
      const available = (tile.stored?.gold ?? 0) - (tile.reserved?.gold ?? 0);
      if (available <= 0) continue;
      const take = Math.min(available, left);
      tile.stored.gold -= take;
      left -= take;
    }
  }
  if (left > 0) return false;
  stock.gold = Math.max(0, (stock.gold ?? 0) - amount);
  return true;
}

const recruitPanel = document.getElementById('recruit');
const recruitList = document.getElementById('recruit-list');
const recruitButton = document.getElementById('btn-recruit');
let recruitRoomSeed = null;

function findOwnedGate() {
  return listRooms(grid).find((room) => room.type === 'gate' && room.gate?.owned);
}

function updateRecruitButton() {
  const ownedGate = findOwnedGate();
  recruitButton.hidden = !ownedGate;
  if (ownedGate) recruitButton.title = `${ownedGate.gate.charges} Digger, ${ownedGate.gate.porterCharges ?? 0} Träger, ${ownedGate.gate.drunkardCharges ?? 0} Säufer verfügbar`;
}

function openRecruitWindow(seed) {
  recruitRoomSeed = seed;
  recruitList.replaceChildren();
  const room = getRoom(grid, seed.x, seed.y);
  if (!room?.gate?.owned) {
    recruitPanel.hidden = true;
    notify('Das Tor muss zuerst erobert werden');
    return;
  }
  for (const role of ['digger', 'porter', 'drunkard']) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'creature';
    const name = role === 'digger' ? 'Digger' : role === 'porter' ? 'Träger' : 'Säufer';
    const breweryExists = listRooms(grid).some((r) => r.type === 'brewery');
    const charges = role === 'digger'
      ? room.gate.charges
      : role === 'porter'
        ? (room.gate.porterCharges ?? 0)
        : (room.gate.drunkardCharges ?? 0);
    button.textContent = `${name} anwerben · 50 Gold · ${charges} übrig`;
    button.disabled = charges <= 0 || (role === 'drunkard' && !breweryExists);
    button.addEventListener('click', () => {
    const current = getRoom(grid, recruitRoomSeed.x, recruitRoomSeed.y);
    recruitUnit(current, role);
    if (current?.gate?.charges !== undefined) {
      const next = getRoom(grid, recruitRoomSeed.x, recruitRoomSeed.y);
      const nextCharges = role === 'digger'
        ? next?.gate?.charges
        : role === 'porter'
          ? next?.gate?.porterCharges
          : next?.gate?.drunkardCharges;
      button.textContent = `${name} anwerben · 50 Gold · ${nextCharges ?? 0} übrig`;
      const currentBreweryExists = listRooms(grid).some((r) => r.type === 'brewery');
      button.disabled = (nextCharges ?? 0) <= 0 || (role === 'drunkard' && !currentBreweryExists);
    }
    });
    recruitList.append(button);
  }
  recruitPanel.hidden = false;
  closeRooms();
  closeCreatures();
}

function recruitUnit(room, role) {
  const cost = ROOMS.gate.recruitCost.gold;
  if (!room.gate?.owned) {
    info.textContent = 'Das Tor muss zuerst erobert werden';
    return;
  }
  if (role === 'drunkard' && !listRooms(grid).some((r) => r.type === 'brewery')) {
    info.textContent = 'Für Säufer wird zuerst eine Brauerei benötigt';
    return;
  }
  const charges = role === 'digger'
    ? room.gate.charges
    : role === 'porter'
      ? (room.gate.porterCharges ?? 0)
      : (room.gate.drunkardCharges ?? 0);
  if (charges <= 0) {
    info.textContent = 'Dieses Tor hat keine Aufladungen für diese Einheit mehr';
    return;
  }
  if (!withdrawTreasureGold(cost)) {
    notify(`Anwerbung fehlgeschlagen: nicht genug Gold (${cost} benötigt)`);
    return;
  }
  for (const c of room.tiles) {
    const tile = grid.tiles[c.y][c.x];
    if (tile.gateCharges) {
      tile.gateCharges[role] = Math.max(0, (tile.gateCharges[role] ?? 0) - 1);
      break;
    }
  }
  const seed = room.tiles[Math.floor(room.tiles.length / 2)];
  dwarfs.push(createDwarf(role, seed.x, seed.y));
  const name = role === 'digger' ? 'Digger' : role === 'porter' ? 'Träger' : 'Säufer';
  notify(`Ein neuer ${name} wurde angeworben (${cost} Gold)`);
  updateRecruitButton();
  refreshRooms();
  closeRooms();
}

function renderRooms() {
  roomsList.replaceChildren();
  roomTexts.clear();
  roomRecruitButtons.clear();
  const rooms = listRooms(grid);
  for (const [type, def] of Object.entries(ROOMS)) {
    if (type === 'enemy_throne_hall') continue;
    const members = rooms.filter((r) => r.type === type);
    const title = document.createElement('div');
    title.className = 'cat-title';
    title.textContent = `🏛️ ${def.name} (${members.length})`;
    roomsList.append(title);
    for (const room of members) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'creature';
      const text = document.createElement('span');
      text.textContent = `${def.name} bei ${room.seed.x}/${room.seed.y}`;
      const small = document.createElement('small');
      text.append(small);
      b.append(text);
      b.addEventListener('click', () => focusRoom(room.seed));
      roomsList.append(b);
      roomTexts.set(room.seed.y * grid.size + room.seed.x, { el: small, seed: room.seed });
      if (room.type === 'gate') {
        const recruit = document.createElement('button');
        recruit.type = 'button';
        recruit.className = 'creature';
        recruit.textContent = room.gate?.owned
          ? `Rekrutieren · ${room.gate.charges} Digger · ${room.gate.porterCharges ?? 0} Träger · ${room.gate.drunkardCharges ?? 0} Säufer`
          : 'Tor nicht erobert';
        recruit.disabled = !room.gate?.owned;
        recruit.addEventListener('click', () => openRecruitWindow(room.seed));
        roomsList.append(recruit);
        roomRecruitButtons.set(room.seed.y * grid.size + room.seed.x, recruit);
      }
    }
  }
}

function refreshRooms() {
  for (const { el, seed } of roomTexts.values()) {
    const room = getRoom(grid, seed.x, seed.y);
    if (room) el.textContent = roomSummary(room);
  }
  for (const [key, button] of roomRecruitButtons) {
    const y = Math.floor(key / grid.size);
    const x = key % grid.size;
    const room = getRoom(grid, x, y);
    button.textContent = room?.gate?.owned
      ? `Rekrutieren · ${room.gate.charges} Digger · ${room.gate.porterCharges ?? 0} Träger · ${room.gate.drunkardCharges ?? 0} Säufer`
      : 'Tor nicht erobert';
    button.disabled = !room?.gate?.owned;
  }
}

function closeRooms() {
  roomsPanel.hidden = true;
  clearInterval(roomsTimer);
}

function focusRoom(seed) {
  const room = getRoom(grid, seed.x, seed.y);
  if (!room) return;
  selectedDwarf = null;
  selected = null;
  selectedRoomSeed = seed;
  const cx = room.tiles.reduce((a, c) => a + c.x + 0.5, 0) / room.tiles.length;
  const cy = room.tiles.reduce((a, c) => a + c.y + 0.5, 0) / room.tiles.length;
  cam.zoom = Math.max(cam.zoom, 1);
  cam.x = window.innerWidth / 2 - cx * tilePx();
  cam.y = window.innerHeight / 2 - cy * tilePx();
  clampCamera();
  closeRooms();
}

document.getElementById('btn-rooms').addEventListener('click', () => {
  closeCreatures();
  renderRooms();
  refreshRooms();
  roomsPanel.hidden = false;
  roomsTimer = setInterval(refreshRooms, 500);
});
document.getElementById('rooms-close').addEventListener('click', closeRooms);

// Baumenü
const buildMenu = document.getElementById('build-menu');
const buildBtn = document.getElementById('btn-build');

function costText(roomType) {
  return Object.entries(ROOMS[roomType].costPerTile).map(([r, n]) => `${RESOURCE_ICONS[r]} ${n}`).join(' ');
}

function setBuildType(type) {
  buildType = type;
  buildBtn.classList.toggle('active', !!type);
  buildMenu.hidden = true;
  if (type) info.textContent = `${ROOMS[type].name}: Felder ziehen (${costText(type)} pro Feld). Zwei Finger verschieben die Karte.`;
}

function renderBuildMenu() {
  buildMenu.replaceChildren();
  for (const [type, room] of buildableRooms()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = `${room.icon} ${room.name} · ${costText(type)} pro Feld`;
    b.addEventListener('click', () => setBuildType(type));
    buildMenu.append(b);
  }
}

buildBtn.addEventListener('click', () => {
  if (buildType) {
    setBuildType(null);
    info.textContent = 'Baumodus beendet';
    return;
  }
  closeCreatures();
  closeRooms();
  renderBuildMenu();
  buildMenu.hidden = !buildMenu.hidden;
});

notificationsButton.addEventListener('click', () => {
  closeCreatures();
  closeRooms();
  buildMenu.hidden = true;
  for (const notice of notifications) notice.unseen = false;
  renderNotifications();
  notificationsPanel.hidden = false;
});

document.getElementById('notifications-close').addEventListener('click', () => {
  notificationsPanel.hidden = true;
});

document.getElementById('recruit-close').addEventListener('click', () => {
  recruitPanel.hidden = true;
});

const devMenu = document.getElementById('dev-menu');
const devBotState = document.getElementById('dev-bot-state');
let devBotNotifications = false;

function refreshBotState() {
  botState.gold = countEnemyGold(grid);
  devBotState.textContent =
    `Gegner-Dungeon\nGold: ${botState.gold}\nDigger: ${botState.diggers}\nTräger: ${botState.porters}\nSchlafraum-Tiles: ${botState.bedrooms * 4}\nLager-Tiles: ${botState.treasuryTiles}\nLazarett-Betten: ${botState.infirmaryBeds}\nBedrohung: ${botState.threat}`;
}

document.getElementById('btn-dev').addEventListener('click', () => {
  closeCreatures();
  closeRooms();
  recruitPanel.hidden = true;
  refreshBotState();
  devMenu.hidden = false;
});

document.getElementById('dev-close').addEventListener('click', () => {
  devMenu.hidden = true;
});

document.getElementById('dev-fog').addEventListener('change', (event) => {
  devFogEnabled = event.target.checked;
  notify(devFogEnabled ? 'Fog of War aktiviert' : 'Fog of War für Test ausgeschaltet');
});

document.getElementById('dev-bot-notifications').addEventListener('change', (event) => {
  devBotNotifications = event.target.checked;
  notify(devBotNotifications ? 'Bot-Nachrichten aktiviert' : 'Bot-Nachrichten deaktiviert');
});

document.getElementById('dev-spawn-goblin').addEventListener('click', () => {
  const throne = grid.enemyThroneStart;
  const goblin = createGoblin(throne.x + 2, throne.y + 2, 'enemy');
  enemies.push(goblin);
  botState.threat = 'Goblins verstärkt';
  refreshBotState();
  notify('Dev: Goblin am gegnerischen Thron gespawnt');
});

document.getElementById('dev-build-sleep').addEventListener('click', () => {
  botBuildRoom(botState, grid, 'bedroom');
  botState.threat = botState.bedrooms > 0 ? 'Schlafraum gesichert' : 'Aufbau';
  refreshBotState();
  if (devBotNotifications) notify('Dev: Gegnerischer Bot baut einen Schlafraum');
});

document.getElementById('dev-build-lager').addEventListener('click', () => {
  botBuildRoom(botState, grid, 'treasury');
  botState.threat = botState.treasuryTiles > 0 ? 'Lager erweitert' : 'Keine Lager-Fläche';
  refreshBotState();
  if (devBotNotifications) notify('Dev: Gegnerischer Bot baut Lager-Tiles');
});

document.getElementById('btn-alarm').addEventListener('click', () => {
  alarmMode = !alarmMode;
  document.getElementById('btn-alarm').classList.toggle('active', alarmMode);
  info.textContent = alarmMode ? 'Alarm: Tippe auf das Sammelfeld' : 'Alarm beendet';
});

recruitButton.addEventListener('click', () => {
  const gate = findOwnedGate();
  if (!gate) {
    recruitButton.hidden = true;
    return;
  }
  openRecruitWindow(gate.seed);
});
