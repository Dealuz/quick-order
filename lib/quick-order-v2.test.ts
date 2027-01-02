import test from "node:test";
import assert from "node:assert/strict";
import {
  buildOrderShareSummary,
  buildWhatsAppUrl,
  computeOrderPreviewTotals,
  computeTruckLoad,
  formatConvertedStock,
  isBelowPriceFloor,
  normalizeEacPhone,
  parseWorkspaceQuickOrderSettings,
} from "./quick-order-v2";

test("0.5 of a 20 kg carton with 1,000 RWF base transport yields 10 kg (0.01T) and 500 RWF transport", () => {
  const totals = computeOrderPreviewTotals({
    items: [
      {
        id: "line-1",
        productId: "p1",
        productName: "Cooking Oil Carton",
        uomId: "u-ctn",
        uomSymbol: "ctn",
        baseUomSymbol: "ctn",
        multiplierToBase: 1,
        quantity: 0.5,
        unitPrice: 24000,
        transportPrice: 1000,
        unitWeightKg: 20,
      },
    ],
    enableTransportFees: true,
    transportPricingMode: "PER_BASE_UNIT",
  });

  assert.equal(totals.subtotal, 12000);
  assert.equal(totals.totalWeightKg, 10);
  assert.equal(totals.totalTons, 0.01);
  assert.equal(totals.transportTotal, 500);
  assert.equal(totals.grandTotal, 12500);
});

test("isBelowPriceFloor blocks non-owner underpricing including UoM pack multipliers", () => {
  const blocked = isBelowPriceFloor({
    unitPrice: 10_500,
    minSellingPriceBase: 11_000,
    multiplierToBase: 1,
  });
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.floorPrice, 11_000);

  const packBlocked = isBelowPriceFloor({
    unitPrice: 110_000,
    minSellingPriceBase: 10_000,
    multiplierToBase: 12,
  });
  assert.equal(packBlocked.blocked, true);
  assert.equal(packBlocked.floorPrice, 120_000);

  const allowed = isBelowPriceFloor({
    unitPrice: 125_000,
    minSellingPriceBase: 10_000,
    multiplierToBase: 12,
  });
  assert.equal(allowed.blocked, false);
});

test("PER_TON transport mode computes ratePerTon * totalTons and ignores per-item transportPrice", () => {
  const totals = computeOrderPreviewTotals({
    items: [
      {
        id: "line-1",
        productId: "p1",
        productName: "Cement 50kg",
        uomId: "u-bag",
        uomSymbol: "bag",
        baseUomSymbol: "bag",
        multiplierToBase: 1,
        quantity: 200,
        unitPrice: 11500,
        transportPrice: 500,
        unitWeightKg: 50, // 10,000 kg = 10T
      },
    ],
    enableTransportFees: true,
    transportPricingMode: "PER_TON",
    transportRatePerTon: 20000,
  });

  assert.equal(totals.totalWeightKg, 10000);
  assert.equal(totals.totalTons, 10);
  assert.equal(totals.transportTotal, 200000);
  assert.equal(totals.grandTotal, 2500000);
});

test("Disabled transport toggle zeros transportTotal even if item prices exist", () => {
  const totals = computeOrderPreviewTotals({
    items: [
      {
        id: "line-1",
        productId: "p1",
        productName: "Sugar",
        uomId: "u-bag",
        uomSymbol: "bag",
        baseUomSymbol: "bag",
        multiplierToBase: 1,
        quantity: 2,
        unitPrice: 10000,
        transportPrice: 500,
        unitWeightKg: 50,
      },
    ],
    enableTransportFees: false,
    transportPricingMode: "PER_BASE_UNIT",
  });

  assert.equal(totals.transportTotal, 0);
  assert.equal(totals.grandTotal, 20000);
});

test("Truck load bar warns at >= 90% and marks OVERLOADED above 100%", () => {
  const ok = computeTruckLoad(14000, 20000);
  assert.equal(ok.level, "OK");
  assert.equal(ok.percent, 70);

  const warn = computeTruckLoad(18450, 20000);
  assert.equal(warn.level, "WARNING");
  assert.equal(warn.percent, 92.3);

  const over = computeTruckLoad(21500, 20000);
  assert.equal(over.level, "OVERLOADED");
  assert.equal(over.overByKg, 1500);
});

test("Converted stock displays accurately in non-base UoMs", () => {
  // 70 bags available, 1 pallet = 40 bags -> 1.75 pallets
  const converted = formatConvertedStock(70, 40, "plt");
  assert.equal(converted.converted, 1.75);
  assert.equal(converted.label, "1.75 plt");
});

test("Workspace settings normalizer parses transportPricingMode and hides features by default", () => {
  const defaults = parseWorkspaceQuickOrderSettings(null, null);
  assert.equal(defaults.enableWeightTracking, false);
  assert.equal(defaults.enableTransportFees, false);
  assert.equal(defaults.transportPricingMode, "PER_BASE_UNIT");

  const custom = parseWorkspaceQuickOrderSettings(
    {
      enableWeightTracking: true,
      enableTransportFees: true,
      transportPricingMode: "PER_TON",
      defaultTransportRatePerTon: 30000,
      truckCapacityPresetsKg: [5000, 15000],
    },
    { name: "Kigali Wholesale", defaultCurrency: "RWF", country: "RW" },
  );
  assert.equal(custom.transportPricingMode, "PER_TON");
  assert.equal(custom.defaultTransportRatePerTon, 30000);
  assert.deepEqual(custom.truckCapacityPresetsKg, [5000, 15000]);
});

test("WhatsApp phone normalization & share summary respect transport/weight toggles", () => {
  assert.equal(normalizeEacPhone("0788 123 456", "RW"), "250788123456");
  const msg = buildOrderShareSummary({
    businessName: "Kigali Depot",
    customerTitle: "Jean-Paul",
    currency: "RWF",
    items: [{ name: "Cement", quantity: 10, uomSymbol: "bag", unitPrice: 11500 }],
    subtotal: 115000,
    transportTotal: 5000,
    totalWeightKg: 500,
    grandTotal: 120000,
    showTransport: false,
    showWeight: false,
  });
  assert.equal(msg.includes("Transport:"), false);
  assert.equal(msg.includes("Total Weight:"), false);
  const url = buildWhatsAppUrl(msg, "0788 123 456", "RW");
  assert.equal(url.startsWith("https://wa.me/250788123456?text="), true);
});
