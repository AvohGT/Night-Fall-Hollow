import type { SavedWorldData } from '../../shared/types.ts';

const STORAGE_KEY = 'nh_solo_worlds_v1';

export function loadSavedWorlds(): SavedWorldData[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SavedWorldData[])
      .filter((w) => w && typeof w.id === 'string' && typeof w.name === 'string')
      .sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  } catch {
    return [];
  }
}

export function upsertSavedWorld(world: SavedWorldData): SavedWorldData[] {
  const existing = loadSavedWorlds().filter((w) => w.id !== world.id);
  const next = [world, ...existing].sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function deleteSavedWorld(worldId: string): SavedWorldData[] {
  const next = loadSavedWorlds().filter((w) => w.id !== worldId);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
