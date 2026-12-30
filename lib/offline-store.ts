// IndexedDB offline cache for Quick Order v2 (Doc #08)
// Caches product catalog per stock and stores offline Draft orders during
// brief internet drops, with safe localStorage/memory fallback.

import type { QuickOrderSearchProduct, TransportPricingMode } from "./quick-order-v2";

export interface OfflineDraftOrder {
  localId: string;
  stockId: string;
  title: string;
  customerId?: string | null;
  status: "DRAFT" | "COMPLETED";
  notes?: string;
  transportPricingMode?: TransportPricingMode;
  transportRatePerTon?: number;
  transportTotalOverride?: number | null;
  totalWeightKg: number;
  subtotal: number;
  transportTotal: number;
  totalAmount: number;
  items: Array<{
    productId: string;
    productName: string;
    uomId: string;
    uomSymbol: string;
    quantity: number;
    unitPrice: number;
    transportPrice: number;
    notes?: string;
  }>;
  savedAt: string;
}

const DB_NAME = "dealuz_quick_order_offline_v1";
const DB_VERSION = 1;
const STORE_PRODUCTS = "product_catalog";
const STORE_DRAFTS = "offline_drafts";
const FALLBACK_DRAFTS_KEY = "dealuz_qo_offline_drafts_fallback";
const FALLBACK_PRODUCTS_PREFIX = "dealuz_qo_products_fallback_";

function hasIndexedDb(): boolean {
  return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PRODUCTS)) {
        db.createObjectStore(STORE_PRODUCTS, { keyPath: "stockId" });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS, { keyPath: "localId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function isLikelyNetworkError(err: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return true;
  }
  const anyErr = err as any;
  if (!anyErr) return false;
  if (anyErr.code === "ERR_NETWORK" || anyErr.message === "Network Error") {
    return true;
  }
  if (anyErr.isAxiosError && !anyErr.response) {
    return true;
  }
  return false;
}

export async function cacheProductsForStock(
  stockId: string,
  products: QuickOrderSearchProduct[],
): Promise<void> {
  if (!stockId || products.length === 0) return;

  if (!hasIndexedDb()) {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(
          FALLBACK_PRODUCTS_PREFIX + stockId,
          JSON.stringify({ stockId, updatedAt: Date.now(), products }),
        );
      }
    } catch {
      // ignore quota errors
    }
    return;
  }

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PRODUCTS, "readwrite");
      const store = tx.objectStore(STORE_PRODUCTS);
      const getReq = store.get(stockId);
      getReq.onsuccess = () => {
        const existing: QuickOrderSearchProduct[] =
          getReq.result?.products ?? [];
        const merged = new Map<string, QuickOrderSearchProduct>();
        for (const p of existing) merged.set(p.id, p);
        for (const p of products) merged.set(p.id, p);
        store.put({
          stockId,
          updatedAt: Date.now(),
          products: Array.from(merged.values()),
        });
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // non-fatal
  }
}

export async function searchCachedProducts(
  stockId: string,
  query = "",
  limit = 25,
): Promise<QuickOrderSearchProduct[]> {
  let all: QuickOrderSearchProduct[] = [];

  if (!hasIndexedDb()) {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(FALLBACK_PRODUCTS_PREFIX + stockId);
        if (raw) {
          all = JSON.parse(raw)?.products ?? [];
        }
      }
    } catch {
      all = [];
    }
  } else {
    try {
      const db = await openDb();
      all = await new Promise<QuickOrderSearchProduct[]>((resolve) => {
        const tx = db.transaction(STORE_PRODUCTS, "readonly");
        const req = tx.objectStore(STORE_PRODUCTS).get(stockId);
        req.onsuccess = () => resolve(req.result?.products ?? []);
        req.onerror = () => resolve([]);
      });
      db.close();
    } catch {
      all = [];
    }
  }

  const q = query.trim().toLowerCase();
  const filtered = q
    ? all.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.sku && p.sku.toLowerCase().includes(q)) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)),
      )
    : all;

  return filtered.slice(0, limit);
}

export async function saveOfflineDraft(draft: OfflineDraftOrder): Promise<void> {
  if (!hasIndexedDb()) {
    try {
      const existing = await listOfflineDrafts();
      const next = [
        draft,
        ...existing.filter((d) => d.localId !== draft.localId),
      ];
      localStorage.setItem(FALLBACK_DRAFTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    return;
  }

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFTS, "readwrite");
    tx.objectStore(STORE_DRAFTS).put(draft);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function listOfflineDrafts(
  stockId?: string | null,
): Promise<OfflineDraftOrder[]> {
  let drafts: OfflineDraftOrder[] = [];

  if (!hasIndexedDb()) {
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem(FALLBACK_DRAFTS_KEY);
        drafts = raw ? JSON.parse(raw) : [];
      }
    } catch {
      drafts = [];
    }
  } else {
    try {
      const db = await openDb();
      drafts = await new Promise<OfflineDraftOrder[]>((resolve) => {
        const tx = db.transaction(STORE_DRAFTS, "readonly");
        const req = tx.objectStore(STORE_DRAFTS).getAll();
        req.onsuccess = () => resolve((req.result as OfflineDraftOrder[]) ?? []);
        req.onerror = () => resolve([]);
      });
      db.close();
    } catch {
      drafts = [];
    }
  }

  const sorted = [...drafts].sort((a, b) =>
    b.savedAt.localeCompare(a.savedAt),
  );
  if (stockId && stockId !== "all") {
    return sorted.filter((d) => d.stockId === stockId);
  }
  return sorted;
}

export async function deleteOfflineDraft(localId: string): Promise<void> {
  if (!hasIndexedDb()) {
    try {
      const existing = await listOfflineDrafts();
      const next = existing.filter((d) => d.localId !== localId);
      localStorage.setItem(FALLBACK_DRAFTS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    return;
  }

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_DRAFTS, "readwrite");
    tx.objectStore(STORE_DRAFTS).delete(localId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}
