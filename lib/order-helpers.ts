export interface UoMRelationshipLike {
  fromUoMId: string;
  toUoMId: string;
  multiplier: number | string;
  status?: string;
}

export interface BulkPushResponseData {
  results?: Array<{ id: string; success: boolean; error?: string }>;
  successCount?: number;
  failCount?: number;
  pushedCount?: number;
  failedCount?: number;
  successful?: string[];
  failed?: string[];
}

export function parseBulkPushCounts(data?: BulkPushResponseData | null): {
  successCount: number;
  failCount: number;
} {
  if (!data) {
    return { successCount: 0, failCount: 0 };
  }
  if (typeof data.pushedCount === "number" || typeof data.failedCount === "number") {
    return {
      successCount: data.pushedCount ?? 0,
      failCount: data.failedCount ?? 0,
    };
  }
  if (typeof data.successCount === "number" || typeof data.failCount === "number") {
    return {
      successCount: data.successCount ?? 0,
      failCount: data.failCount ?? 0,
    };
  }
  if (Array.isArray(data.results)) {
    const successCount = data.results.filter((r) => r.success).length;
    return {
      successCount,
      failCount: data.results.length - successCount,
    };
  }
  return {
    successCount: Array.isArray(data.successful) ? data.successful.length : 0,
    failCount: Array.isArray(data.failed) ? data.failed.length : 0,
  };
}

/**
 * Converts a quantity in `selectedUomId` into the product's base unit (`baseUomId`)
 * for stock availability validation. Falls back to 1:1 when no enabled conversion exists.
 */
export function toBaseQuantityForValidation(
  quantity: number,
  selectedUomId: string | undefined | null,
  baseUomId: string,
  relationships: UoMRelationshipLike[],
): number {
  if (!selectedUomId || selectedUomId === baseUomId) {
    return quantity;
  }

  const rel = relationships.find(
    (r) =>
      (r.status === undefined || r.status === "ENABLED") &&
      ((r.fromUoMId === baseUomId && r.toUoMId === selectedUomId) ||
        (r.fromUoMId === selectedUomId && r.toUoMId === baseUomId)),
  );

  const mult = rel ? Number(rel.multiplier) : 0;
  if (rel && Number.isFinite(mult) && mult > 0) {
    // Convention: "1 fromUoM = multiplier toUoM"
    const factor = rel.fromUoMId === baseUomId ? 1 / mult : mult;
    return Number((quantity * factor).toFixed(4));
  }

  return quantity;
}
