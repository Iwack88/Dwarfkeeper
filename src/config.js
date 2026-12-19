export const GRID_SIZE = 60;
export const BASE_TILE_PX = 32;
export const MIN_ZOOM = 0.4;
export const MAX_ZOOM = 3;

// Datengetriebene Tile-Arten. Rollen (role) werden später für Produktionsketten genutzt:
// source (Rohstoffquelle), supplier (Zulieferer), processor (Verarbeiter), storage (Lager)
export const TILE_TYPES = {
  grass: { name: 'Gras', color: '#4a7c3a', walkable: true, role: null },
  stone: { name: 'Fels', color: '#7a7a80', walkable: false, role: 'source', resource: 'stone' },
  water: { name: 'Wasser', color: '#2f5f9e', walkable: false, role: null },
  tree: { name: 'Wald', color: '#2d5a27', walkable: false, role: 'source', resource: 'wood' },
};
