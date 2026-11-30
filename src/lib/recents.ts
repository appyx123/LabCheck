type RecentKind = 'module' | 'report';

const STORAGE_KEY = 'labcheck_recent_opened_v1';

interface RecentStore {
  module: Record<string, number>;
  report: Record<string, number>;
}

function readStore(): RecentStore {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { module: {}, report: {} };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { module: {}, report: {} };
    const parsed = JSON.parse(raw) as Partial<RecentStore>;
    return {
      module: parsed.module && typeof parsed.module === 'object' ? parsed.module : {},
      report: parsed.report && typeof parsed.report === 'object' ? parsed.report : {},
    };
  } catch {
    return { module: {}, report: {} };
  }
}

export function getRecentOpenedMap(kind: RecentKind): Record<string, number> {
  return readStore()[kind];
}

export function markRecentOpened(kind: RecentKind, id: string): Record<string, number> {
  const store = readStore();
  store[kind][id] = Date.now();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // ignore storage quota / private mode errors
  }
  return store[kind];
}

export function getRecencyTimestamp(
  item: { id: string; updatedAt?: string; createdAt?: string },
  recentOpenedMap: Record<string, number>
): number {
  const updatedMs = item.updatedAt ? Date.parse(item.updatedAt) : 0;
  const createdMs = item.createdAt ? Date.parse(item.createdAt) : 0;
  const openedMs = recentOpenedMap[item.id] ?? 0;
  return Math.max(
    Number.isFinite(updatedMs) ? updatedMs : 0,
    Number.isFinite(createdMs) ? createdMs : 0,
    Number.isFinite(openedMs) ? openedMs : 0
  );
}
