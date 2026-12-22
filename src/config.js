export const GRID_SIZE = 60;
export const BASE_SIZE = 8;
export const BASE_TILE_PX = 32;
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 3;

// Tile-Kategorien (kind):
//  minable  - abbaubar (digTime in Sekunden), wird danach zu 'empty'
//  empty    - leer, entsteht durch Abbau; kann erobert werden
//  blocked  - gesperrt, weder abbaubar noch erobertbar
//  claimed  - vom Spieler erobert; hier können Räume entstehen
//  room     - Raum auf einem eroberten Tile (noch nicht umgesetzt)
export const TILE_KINDS = ['minable', 'empty', 'blocked', 'claimed', 'room', 'neutral'];
export const DIG_RESULT = 'empty';
export const CLAIM_FROM = 'empty';
export const CLAIM_RESULT = 'claimed';
export const ROOM_BASE = 'claimed';

// resource = liefert beim Abbau diese Ressource; special = Sonder-Tile
export const TILE_TYPES = {
  earth: { name: 'Erde', color: '#6b4a2f', kind: 'minable', digTime: 5 },
  rock: { name: 'Fels', color: '#7a7a80', kind: 'minable', digTime: 15 },
  gold: { name: 'Gold', color: '#6b4a2f', vein: '#f0c93a', kind: 'minable', digTime: 7.5, resource: 'gold' },
  coal: { name: 'Kohle', color: '#2a2a2e', kind: 'minable', digTime: 25, resource: 'coal' },
  iron: { name: 'Eisen', color: '#a9654a', kind: 'minable', digTime: 30, resource: 'iron' },
  mithril: { name: 'Mithril', color: '#5cc8d8', kind: 'minable', digTime: 60, resource: 'mithril' },
  diamond: { name: 'Diamant', color: '#bff3ff', kind: 'minable', digTime: 210, resource: 'diamond' },
  empty: { name: 'Leer', color: '#3a2d22', kind: 'empty' },
  claimed: { name: 'Erobert (Steinboden)', color: '#4f5360', kind: 'claimed' },
  enemy_claimed: { name: 'Feindlicher Steinboden', color: '#5f4545', kind: 'claimed' },
  treasury: { name: 'Schatzkammer', color: '#8a6d45', kind: 'room', room: 'treasury' },
  throne_hall: { name: 'Thronsaal', color: '#6b5a35', kind: 'room', room: 'throne_hall' },
  throne: { name: 'Thron', color: '#ffd34d', kind: 'room', room: 'throne_hall' },
  enemy_throne_hall: { name: 'Feindlicher Thronsaal', color: '#6f3030', kind: 'room', room: 'enemy_throne_hall' },
  enemy_throne: { name: 'Feindlicher Thron', color: '#d65b4b', kind: 'room', room: 'enemy_throne_hall' },
  bedroom: { name: 'Schlafraum', color: '#5a4a6b', kind: 'room', room: 'bedroom' },
  mushroom_farm: { name: 'Pilzfarm', color: '#6f4c69', kind: 'room', room: 'mushroom_farm' },
  brewery: { name: 'Brauerei', color: '#9a6b3d', kind: 'room', room: 'brewery' },
  infirmary: { name: 'Lazarett', color: '#c96a70', kind: 'room', room: 'infirmary' },
  tavern: { name: 'Taverne', color: '#8a4e42', kind: 'room', room: 'tavern' },
  gate: { name: 'Tor', color: '#8a6d45', kind: 'neutral' },
  gate_owned: { name: 'Erobertes Tor', color: '#8a6d45', kind: 'room', room: 'gate' },
  bedrock: { name: 'Bedrock', color: '#15151a', kind: 'blocked' },
  water: { name: 'Wasser', color: '#2f5f9e', kind: 'blocked', special: true },
  lava: { name: 'Lava', color: '#e2491b', kind: 'blocked', special: true },
};

export const RESOURCES = {
  gold: { name: 'Gold', room: 'throne_hall', yield: 10 }, // yield: Menge pro abgebautem Tile; room: Raum, in dem die Ressource gelagert wird; ohne room geht sie direkt ins Lager
  mushroom: { name: 'Pilz' },
  coal: { name: 'Kohle' },
  iron: { name: 'Eisen' },
  mithril: { name: 'Mithril' },
  diamond: { name: 'Diamant' },
};

// Begehbar sind alle Tiles, die nicht abbaubar oder gesperrt sind
export const WALKABLE_KINDS = ['empty', 'claimed', 'room', 'neutral'];

// Rollen sind datengetrieben; abilities legt fest, wer was darf (z.B. nur Digger können graben)
export const DWARF_ROLES = {
  digger: { name: 'Digger', icon: '⛏️', color: '#c98a3a', abilities: ['dig', 'claim'] },
  porter: { name: 'Träger', icon: '📦', color: '#8ab56a', abilities: ['haul', 'carry'] },
  drunkard: { name: 'Säufer', icon: '🍺', color: '#a84d42', abilities: ['fight', 'brew'] },
};

export const DWARF_BASE_STATS = {
  maxHp: 100,
  hunger: 100, // 100 = satt
  sleep: 100, // 100 = ausgeruht
  morale: 100,
  salary: 10, // Gehalt pro Tag
  level: 1,
  moveSpeed: 2, // Tiles pro Sekunde
  damage: 5,
};

export const DWARF_ROLE_STATS = {
  drunkard: { maxHp: 120, salary: 15, moveSpeed: 2, damage: 7 },
};

// Sondereigenschaft Digger: Grabgeschwindigkeit als Multiplikator auf die digTime
export const DIGGER_DIG_SPEED = 1;

export const DWARF_FIRST_NAMES = ['Thorin', 'Balin', 'Dwalin', 'Gimra', 'Brokk', 'Hilda', 'Durgan', 'Orin', 'Helga', 'Borin', 'Thrain', 'Magni', 'Dagna', 'Skarn', 'Gundra', 'Rurik'];
export const DWARF_LAST_NAMES = ['Eisenfaust', 'Steinbeißer', 'Goldbart', 'Felsbrecher', 'Tiefenfels', 'Kohlenbrand', 'Erzhammer', 'Schattenstollen', 'Bierbauch', 'Donnerschlag'];

// Status eines Zwergs; id -> Anzeige
export const DWARF_STATUS = {
  ready: { name: 'Bereit', icon: '🟢' },
  working: { name: 'Arbeitet', icon: '⚒️' },
  resting: { name: 'Ruht', icon: '💤' },
  eating: { name: 'Isst', icon: '🍺' },
  drinking: { name: 'Trinkt', icon: '🍻' },
  fighting: { name: 'Kämpft', icon: '⚔️' },
  unconscious: { name: 'Bewusstlos', icon: '💫' },
  healing: { name: 'Heilt', icon: '🏥' },
  captured: { name: 'Gefangen', icon: '⛓️' },
};

export const RESOURCE_ICONS = { gold: '🪙', mushroom: '🍄', coal: '⚫', iron: '🔩', mithril: '💠', diamond: '💎' };

// Dauer des Eroberns eines leeren Tiles in Sekunden
export const CLAIM_TIME = 5;
export const WALL_COLOR = '#b4b4bc';
export const PLAYER_WALL_COLOR = '#6f8cff';
export const ENEMY_WALL_COLOR = '#b84a4a';
export const FLOOR_LINE_COLOR = 'rgba(0, 0, 0, 0.3)';

// Goldadern: Anteil der Erd-Tiles (ohne Basis) und Cluster-Größe
export const GOLD_SHARE = 0.2;
export const GOLD_CLUSTER_MIN = 3;
export const GOLD_CLUSTER_MAX = 15;

// Räume: Kapazität pro Tile und Ressource
export const ROOMS = {
  throne_hall: { name: 'Thronsaal', icon: '👑', color: '#ffd34d', capacity: { gold: 10 }, buildable: false, tileType: 'throne_hall', costPerTile: {}, minTiles: 1 }, // Startgebäude: Lager und Hauptgebäude
  enemy_throne_hall: { name: 'Feindlicher Thronsaal', icon: '💀', color: '#d65b4b', capacity: { gold: 10 }, buildable: false, tileType: 'enemy_throne_hall', costPerTile: {}, minTiles: 1 },
  treasury: { name: 'Schatzkammer', icon: '🪙', color: '#b8945f', capacity: { gold: 10 }, buildable: true, tileType: 'treasury', costPerTile: { gold: 5 }, minTiles: 1 },
  // buildable: im Baumenü wählbar; costPerTile: Kosten pro Tile; slotsPerTile: Schlafplätze pro Tile
  // minTiles: Mindestanzahl Tiles, damit der Raum funktioniert (Thronsaal/Schlafraum: keine)
  bedroom: { name: 'Schlafraum', icon: '🛏️', color: '#b48be0', capacity: {}, slotsPerTile: 1, buildable: true, tileType: 'bedroom', costPerTile: { gold: 5 }, minTiles: 1 },
  mushroom_farm: { name: 'Pilzfarm', icon: '🍄', color: '#b06ab3', capacity: {}, mushroomSlotsPerTile: 1, buildable: true, tileType: 'mushroom_farm', costPerTile: { gold: 5 }, minTiles: 1 },
  gate: { name: 'Tor', icon: '🚪', color: '#b8945f', capacity: {}, buildable: false, tileType: 'gate', level: 1, recruitCost: { gold: 50 }, recruitCharges: { digger: 5, porter: 5, drunkard: 5 } },
  infirmary: { name: 'Lazarett', icon: '🏥', color: '#c96a70', capacity: {}, buildable: true, tileType: 'infirmary', costPerTile: { gold: 5 }, minTiles: 4, infirmaryTilesPerBed: 4 },
  brewery: { name: 'Brauerei', icon: '🍺', color: '#9a6b3d', capacity: {}, buildable: true, tileType: 'brewery', costPerTile: { gold: 10 }, minTiles: 4, breweryTilesPerBarrel: 4 },
  tavern: { name: 'Taverne', icon: '🍻', color: '#b85f4f', capacity: {}, buildable: true, tileType: 'tavern', costPerTile: { gold: 10 }, minTiles: 4, tavernTilesPerTable: 4 },
};
export const THRONE_SIZE = 4;
export const THRONE_CORE_SIZE = 2;
export const THRONE_MAX_HP = 100;

export const START_GOLD = 500;
export const BED_BUILD_TIME = 3; // Sekunden, bis ein Zwerg sein Bett gebaut hat

export const EXHAUSTION_PER_WORK_SEC = 0.2; // Erschöpfung pro Sekunde Arbeit (5x langsamer)
export const EXHAUSTION_MAX = 100;
export const RECOVERY_PER_SEC = 2; // Erholung pro Sekunde im Bett

export const MORALE_LOSS_NO_BED = 0.2; // Moral pro Sekunde bei unerfülltem Schlaf-/Hungerbedarf (5x langsamer)
export const MORALE_ANGRY_BELOW = 30; // darunter zeigt der Zwerg ein wütendes Icon
export const MORALE_MAX = 100;

export const PAYDAY_INTERVAL = 300; // alle 5 Minuten
export const PAYDAY_MORALE_LOST = 10; // Moralverlust pro nicht ausgezahltem Gehalt
export const HUNGER_LOSS_PER_SEC = 1 / 150; // Hunger fällt in ca. 250 Minuten auf 0 (5x langsamer)
export const HUNGER_EAT_AT = 30;
export const HUNGER_RESTORE = 60;
export const MUSHROOM_GROW_TIME = 60;
export const MUSHROOM_EAT_TIME = 3;
export const GATE_SIGHT_RANGE = 4;
export const GOBLIN_SPAWN_CHANCE = 0.08;
export const GOBLIN_MAX_HP = 30;
export const GOBLIN_DAMAGE = 4;
export const GOBLIN_MOVE_SPEED = 1.2;
export const GOBLIN_ATTACK_RANGE = 1.05;
export const DWARF_ATTACK_RANGE = 1.05;
export const HEAL_PER_SEC = 5;
export const BEER_BREW_TIME = 60;
export const BEER_PRICE = 10;
export const BEER_BUFF_SECONDS = 300;
export const BEER_BUFF_MOVE_SPEED = 0.5;
export const BEER_BUFF_DAMAGE = 2;
export const BEER_BUFF_MAX_HP = 20;
