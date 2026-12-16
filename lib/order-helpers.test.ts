import { describe, it } from "node:test";
import assert from "node:assert/strict";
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

  it("returns quantity unchanged when same unit or no relationship configured", () => {
    assert.equal(toBaseQuantityForValidation(5, "pc", "pc", rels), 5);
    assert.equal(toBaseQuantityForValidation(3, "box", "pc", rels), 3);
  });
});
