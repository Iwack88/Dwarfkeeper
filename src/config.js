export const GRID_SIZE = 60;
export const BASE_SIZE = 8;
export const BASE_TILE_PX = 32;
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 3;

// digTime in Sekunden; diggable: false = nicht abbaubar; special = Sonder-Tile; resource = liefert Ressource
export const TILE_TYPES = {
  floor: { name: 'Basis (frei)', color: '#9a8a70', diggable: false, walkable: true },
  earth: { name: 'Erde', color: '#6b4a2f', diggable: true, digTime: 10 },
  rock: { name: 'Fels', color: '#7a7a80', diggable: true, digTime: 30 },
  gold: { name: 'Gold', color: '#e0b92e', diggable: true, digTime: 15, resource: 'gold' },
  mushroom: { name: 'Pilz', color: '#b06ab3', diggable: true, digTime: 40, resource: 'mushroom' },
  coal: { name: 'Kohle', color: '#2a2a2e', diggable: true, digTime: 50, resource: 'coal' },
  iron: { name: 'Eisen', color: '#a9654a', diggable: true, digTime: 60, resource: 'iron' },
  mithril: { name: 'Mithril', color: '#5cc8d8', diggable: true, digTime: 120, resource: 'mithril' },
  diamond: { name: 'Diamant', color: '#bff3ff', diggable: true, digTime: 420, resource: 'diamond' },
  bedrock: { name: 'Bedrock', color: '#15151a', diggable: false },
  water: { name: 'Wasser', color: '#2f5f9e', diggable: false, special: true },
  lava: { name: 'Lava', color: '#e2491b', diggable: false, special: true },
};

export const RESOURCES = {
  gold: { name: 'Gold' },
  mushroom: { name: 'Pilz' },
  coal: { name: 'Kohle' },
  iron: { name: 'Eisen' },
  mithril: { name: 'Mithril' },
  diamond: { name: 'Diamant' },
};
