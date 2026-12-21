import { describe, it } from "node:test";
import assert from "node:assert/strict";
import axios, { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from "axios";
import api from "./api";
import { clearLegacyAuthStorage } from "./auth-tokens";
import { parseBulkPushCounts, toBaseQuantityForValidation } from "./order-helpers";

describe("parseBulkPushCounts", () => {
  it("reads backend { results, successCount, failCount } shape without crashing", () => {
    const counts = parseBulkPushCounts({
      results: [
        { id: "1", success: true },
        { id: "2", success: false, error: "Out of stock" },
      ],
      successCount: 1,
      failCount: 1,
    });
    assert.deepEqual(counts, { successCount: 1, failCount: 1 });
  });

  it("supports legacy { successful, failed } fallback and empty responses", () => {
    assert.deepEqual(
      parseBulkPushCounts({ successful: ["a", "b"], failed: ["c"] }),
      { successCount: 2, failCount: 1 },
    );
    assert.deepEqual(parseBulkPushCounts(null), { successCount: 0, failCount: 0 });
  });
});

describe("toBaseQuantityForValidation", () => {
  const rels = [
    { fromUoMId: "ctn", toUoMId: "pc", multiplier: 24, status: "ENABLED" },
    { fromUoMId: "kg", toUoMId: "g", multiplier: 1000, status: "ENABLED" },
  ];

  it("converts cartons to base pieces (1 ctn = 24 pc)", () => {
    assert.equal(toBaseQuantityForValidation(2, "ctn", "pc", rels), 48);
  });

  it("converts grams to base kilograms (500 g = 0.5 kg)", () => {
    assert.equal(toBaseQuantityForValidation(500, "g", "kg", rels), 0.5);
  });

  it("validates sub-unit requests against base stock (500 g vs 10 kg available is valid)", () => {
    const availableStockKg = 10;
    const requestedBaseQty = toBaseQuantityForValidation(500, "g", "kg", rels);
    assert.equal(requestedBaseQty, 0.5);
    assert.equal(requestedBaseQty > availableStockKg, false);
  });

  it("rejects super-unit requests exceeding base stock (2 ctn = 48 pc vs 10 pc available is invalid)", () => {
    const availableStockPc = 10;
    const requestedBaseQty = toBaseQuantityForValidation(2, "ctn", "pc", rels);
    assert.equal(requestedBaseQty, 48);
    assert.equal(requestedBaseQty > availableStockPc, true);
    assert.equal(requestedBaseQty - availableStockPc, 38);
  });

  it("returns quantity unchanged when same unit or no relationship configured", () => {
    assert.equal(toBaseQuantityForValidation(5, "pc", "pc", rels), 5);
    assert.equal(toBaseQuantityForValidation(3, "box", "pc", rels), 3);
  });
});

describe("api response interceptor 401 vs 403 refresh behavior", () => {
  function withMockBrowserStorage(fn: () => Promise<void>) {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    const prevDocument = (globalThis as { document?: unknown }).document;
    const originalAdapter = api.defaults.adapter;

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
      location: { href: "" },
    };
    (globalThis as { document?: unknown }).document = { cookie: "" };

    return fn().finally(() => {
      api.defaults.adapter = originalAdapter;
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
      if (prevDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = prevDocument;
      }
    });
  }

  it("does NOT refresh tokens on 403 Forbidden responses", async () => {
    await withMockBrowserStorage(async () => {
      const originalAxiosAdapter = axios.defaults.adapter;
      let refreshCalls = 0;

      axios.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
        if (config.url?.includes("/api/auth/refresh")) {
          refreshCalls += 1;
        }
        return {
          status: 200,
          statusText: "OK",
          headers: new AxiosHeaders(),
          config,
          data: { success: true },
        };
      };

      api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
        throw new AxiosError(
          "Forbidden",
          "ERR_BAD_REQUEST",
          config,
          undefined,
          {
            status: 403,
            statusText: "Forbidden",
            headers: new AxiosHeaders(),
            config,
            data: { message: "Insufficient permissions" },
          },
        );
      };

      try {
        await assert.rejects(
          () => api.get("/quick-orders/push-bulk"),
          (err: unknown) => {
            assert.ok(err instanceof AxiosError);
            assert.equal(err.response?.status, 403);
            return true;
          },
        );
        assert.equal(refreshCalls, 0);
      } finally {
        axios.defaults.adapter = originalAxiosAdapter;
      }
    });
  });

  it("refreshes BFF HttpOnly session via /api/auth/refresh and retries once on 401", async () => {
    await withMockBrowserStorage(async () => {
      // Seed legacy localStorage tokens and verify clearLegacyAuthStorage wipes them
      window.localStorage.setItem(
        "quick-order-auth-tokens",
        JSON.stringify({ accessToken: "old", refreshToken: "old-rt" }),
      );
      clearLegacyAuthStorage();
      assert.equal(window.localStorage.getItem("quick-order-auth-tokens"), null);

      const originalAxiosAdapter = axios.defaults.adapter;
      let refreshCalls = 0;
      let orderCalls = 0;

      axios.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
        if (config.url?.includes("/api/auth/refresh")) {
          refreshCalls += 1;
          return {
            status: 200,
            statusText: "OK",
            headers: new AxiosHeaders(),
            config,
            data: { success: true },
          };
        }
        throw new Error(`Unexpected axios call: ${config.url}`);
      };

      api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
        orderCalls += 1;
        if (orderCalls === 1) {
          throw new AxiosError(
            "Unauthorized",
            "ERR_BAD_REQUEST",
            config,
            undefined,
            {
              status: 401,
              statusText: "Unauthorized",
              headers: new AxiosHeaders(),
              config,
              data: { message: "Token expired" },
            },
          );
        }

        return {
          status: 200,
          statusText: "OK",
          headers: new AxiosHeaders(),
          config,
          data: { success: true, data: [] },
        };
      };

      try {
        const res = await api.get("/quick-orders");
        assert.equal(res.status, 200);
        assert.equal(refreshCalls, 1);
        assert.equal(orderCalls, 2);
      } finally {
        axios.defaults.adapter = originalAxiosAdapter;
      }
    });
  });
});
