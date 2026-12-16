export const pad3 = (n: number | string): string => String(n).padStart(3, '0');

export const toKurdishNum = (v: number | string): string =>
  String(v).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

export const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return fallback;
      const parsed = JSON.parse(raw);
      return parsed ?? fallback;
    } catch {
      return fallback;
    }
  },
  set<T>(key: string, value: T): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore quota/private-mode errors
    }
  },
};

export async function fetchCachedJson<T = unknown>(url: string): Promise<T> {
  const key = `c:${url}`;
  const cached = store.get<T | null>(key, null);
  if (cached) return cached;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as T;
  store.set(key, data);
  return data;
}
