export type TransportPricingMode = "PER_BASE_UNIT" | "PER_TON";

export interface WorkspaceQuickOrderSettings {
  workspaceName: string;
  currency: string;
  country: string;
  enableWeightTracking: boolean;
  enableTransportFees: boolean;
  transportPricingMode: TransportPricingMode;
  defaultTransportRatePerTon: number;
  truckCapacityPresetsKg: number[];
  enableOwnerShield?: boolean;
}

export interface AllowedUomOption {
  uomId: string;
  name: string;
  symbol: string;
  multiplierToBase: number;
  isBase: boolean;
  isDefaultSellUom: boolean;
  sellingPrice: number | null;
}

export interface QuickOrderSearchProduct {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
  baseUom: {
    id: string;
    name: string;
    symbol: string;
  };
  allowedUoms: AllowedUomOption[];
  sellingPrice: number | null;
  minSellingPrice?: number | null;
  availableStock: number;
  unitWeightKg: number | null;
  lastTransportPrice: number | null;
  thresholdValue: number;
}

export interface ComposerOrderItem {
  id: string;
  productId: string;
  productName: string;
  uomId: string;
  uomSymbol: string;
  baseUomSymbol: string;
  multiplierToBase: number;
  quantity: number;
  unitPrice: number;
  /** Base-unit transport fee (used in PER_BASE_UNIT mode) */
  transportPrice: number;
  unitWeightKg: number;
  notes?: string;
}

export interface ComputedOrderPreview {
  subtotal: number;
  totalWeightKg: number;
  totalTons: number;
  transportTotal: number;
  grandTotal: number;
  itemWeightsKg: number[];
  itemTransports: number[];
}

export type TruckLoadLevel = "OK" | "WARNING" | "OVERLOADED";

export interface TruckLoadMetrics {
  totalWeightKg: number;
  totalTons: number;
  capacityKg: number;
  capacityTons: number;
  percent: number;
  level: TruckLoadLevel;
  remainingKg: number;
  overByKg: number;
}

const DEFAULT_TRUCK_PRESETS = [3000, 7000, 10000, 20000, 30000];
const ZERO_DECIMAL_CURRENCIES = new Set(["RWF", "UGX", "TZS"]);

export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function roundWeight(kg: number): number {
  return Math.round((kg + Number.EPSILON) * 10000) / 10000;
}

export function parseWorkspaceQuickOrderSettings(
  rawSettings?: Record<string, unknown> | null,
  rawWorkspace?: { name?: string | null; defaultCurrency?: string | null; country?: string | null } | null,
): WorkspaceQuickOrderSettings {
  const s = rawSettings ?? {};
  const rawPresets = Array.isArray(s.truckCapacityPresetsKg)
    ? s.truckCapacityPresetsKg
        .map((v) => Number(v))
        .filter((v) => Number.isFinite(v) && v >= 100)
        .sort((a, b) => a - b)
    : [];

  return {
    workspaceName: rawWorkspace?.name?.trim() || "Dealuz",
    currency: (rawWorkspace?.defaultCurrency || "RWF").trim().toUpperCase(),
    country: (rawWorkspace?.country || "RW").trim().toUpperCase(),
    enableWeightTracking: Boolean(s.enableWeightTracking),
    enableTransportFees: Boolean(s.enableTransportFees),
    transportPricingMode:
      s.transportPricingMode === "PER_TON" ? "PER_TON" : "PER_BASE_UNIT",
    defaultTransportRatePerTon: Number.isFinite(Number(s.defaultTransportRatePerTon))
      ? Math.max(0, Number(s.defaultTransportRatePerTon))
      : 0,
    truckCapacityPresetsKg:
      rawPresets.length > 0 ? rawPresets : DEFAULT_TRUCK_PRESETS,
    enableOwnerShield: Boolean(s.enableOwnerShield),
  };
}

export function formatMoney(amount: number | string | null | undefined, currency = "RWF"): string {
  const code = (currency || "RWF").trim().toUpperCase();
  const num = Number(amount ?? 0);
  const safe = Number.isFinite(num) ? num : 0;
  const decimals = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  const formatted = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
  return `${formatted} ${code}`;
}

export function formatWeightCompact(weightKg: number): string {
  const safe = Math.max(0, Number(weightKg) || 0);
  if (safe >= 1000) {
    const tons = Math.round((safe / 1000) * 100) / 100;
    return `${tons}T (${Math.round(safe).toLocaleString()} kg)`;
  }
  const tons = Math.round((safe / 1000) * 1000) / 1000;
  return `${roundWeight(safe).toLocaleString()} kg (${tons}T)`;
}

export function formatConvertedStock(
  availableBaseQty: number,
  multiplierToBase: number,
  uomSymbol: string,
): { converted: number; label: string } {
  const safeAvail = Math.max(0, Number(availableBaseQty) || 0);
  const safeMult = multiplierToBase > 0 ? multiplierToBase : 1;
  const converted = Math.round((safeAvail / safeMult) * 100) / 100;
  return {
    converted,
    label: `${converted.toLocaleString()} ${uomSymbol}`,
  };
}

export function computeOrderPreviewTotals(params: {
  items: ComposerOrderItem[];
  enableTransportFees: boolean;
  transportPricingMode: TransportPricingMode;
  transportRatePerTon?: number;
  transportTotalOverride?: number | null;
}): ComputedOrderPreview {
  let subtotal = 0;
  let totalWeightKg = 0;
  let sumPerBaseTransport = 0;
  const itemWeightsKg: number[] = [];
  const itemTransports: number[] = [];

  for (const item of params.items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const mult = item.multiplierToBase > 0 ? item.multiplierToBase : 1;
    const baseQty = qty * mult;
    const lineSub = roundMoney(qty * Math.max(0, Number(item.unitPrice) || 0));
    const lineKg =
      item.unitWeightKg > 0 ? roundWeight(baseQty * item.unitWeightKg) : 0;
    const lineTrans =
      params.enableTransportFees && params.transportPricingMode === "PER_BASE_UNIT"
        ? roundMoney(baseQty * Math.max(0, Number(item.transportPrice) || 0))
        : 0;

    subtotal += lineSub;
    totalWeightKg += lineKg;
    sumPerBaseTransport += lineTrans;
    itemWeightsKg.push(lineKg);
    itemTransports.push(lineTrans);
  }

  subtotal = roundMoney(subtotal);
  totalWeightKg = roundWeight(totalWeightKg);
  const totalTons = Math.round((totalWeightKg / 1000) * 10000) / 10000;

  let transportTotal = 0;
  if (params.enableTransportFees) {
    if (
      params.transportTotalOverride !== undefined &&
      params.transportTotalOverride !== null &&
      Number.isFinite(params.transportTotalOverride) &&
      params.transportTotalOverride >= 0
    ) {
      transportTotal = roundMoney(params.transportTotalOverride);
    } else if (params.transportPricingMode === "PER_TON") {
      const rate = Math.max(0, Number(params.transportRatePerTon) || 0);
      transportTotal = roundMoney((totalWeightKg / 1000) * rate);
    } else {
      transportTotal = roundMoney(sumPerBaseTransport);
    }
  }

  return {
    subtotal,
    totalWeightKg,
    totalTons,
    transportTotal,
    grandTotal: roundMoney(subtotal + transportTotal),
    itemWeightsKg,
    itemTransports,
  };
}

export function computeTruckLoad(
  totalWeightKg: number,
  capacityKg: number,
): TruckLoadMetrics {
  const safeWeight = Math.max(0, Number(totalWeightKg) || 0);
  const safeCap = Math.max(1, Number(capacityKg) || 10000);
  const percent = Math.round((safeWeight / safeCap) * 1000) / 10;
  const level: TruckLoadLevel =
    safeWeight > safeCap ? "OVERLOADED" : percent >= 90 ? "WARNING" : "OK";

  return {
    totalWeightKg: roundWeight(safeWeight),
    totalTons: Math.round((safeWeight / 1000) * 100) / 100,
    capacityKg: safeCap,
    capacityTons: Math.round((safeCap / 1000) * 100) / 100,
    percent,
    level,
    remainingKg: Math.max(0, roundWeight(safeCap - safeWeight)),
    overByKg: Math.max(0, roundWeight(safeWeight - safeCap)),
  };
}

export function normalizeEacPhone(phone?: string | null, country = "RW"): string | null {
  if (!phone) return null;
  let digits = phone.replace(/[^\d+]/g, "");
  if (!digits) return null;
  if (digits.startsWith("+")) {
    digits = digits.slice(1);
  } else if (digits.startsWith("00")) {
    digits = digits.slice(2);
  } else if (digits.startsWith("0")) {
    const prefixMap: Record<string, string> = {
      RW: "250",
      KE: "254",
      UG: "256",
      TZ: "255",
      BI: "257",
      CD: "243",
    };
    const prefix = prefixMap[country.toUpperCase()] || "250";
    digits = prefix + digits.slice(1);
  }
  return digits.length >= 9 ? digits : null;
}

export function buildOrderShareSummary(params: {
  businessName: string;
  customerTitle: string;
  currency: string;
  items: Array<{
    name: string;
    quantity: number;
    uomSymbol: string;
    unitPrice: number;
  }>;
  subtotal: number;
  transportTotal: number;
  totalWeightKg: number;
  grandTotal: number;
  showTransport: boolean;
  showWeight: boolean;
  notes?: string | null;
}): string {
  const lines: string[] = [
    `*${params.businessName}* — Order Summary`,
    `Customer: ${params.customerTitle}`,
    "",
  ];

  for (const item of params.items) {
    const lineTotal = roundMoney(item.quantity * item.unitPrice);
    lines.push(
      `• ${item.name}: ${item.quantity} ${item.uomSymbol} × ${formatMoney(item.unitPrice, params.currency)} = ${formatMoney(lineTotal, params.currency)}`,
    );
  }

  lines.push("");
  lines.push(`Subtotal: ${formatMoney(params.subtotal, params.currency)}`);
  if (params.showTransport && params.transportTotal > 0) {
    lines.push(`Transport: ${formatMoney(params.transportTotal, params.currency)}`);
  }
  if (params.showWeight && params.totalWeightKg > 0) {
    lines.push(`Total Weight: ${formatWeightCompact(params.totalWeightKg)}`);
  }
  lines.push(`*Total: ${formatMoney(params.grandTotal, params.currency)}*`);
  if (params.notes?.trim()) {
    lines.push(`Note: ${params.notes.trim()}`);
  }
  return lines.join("\n");
}

export function buildWhatsAppUrl(message: string, phone?: string | null, country = "RW"): string {
  const normalized = normalizeEacPhone(phone, country);
  const encoded = encodeURIComponent(message);
  return normalized
    ? `https://wa.me/${normalized}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
}

export function buildSmsUrl(message: string, phone?: string | null): string {
  const cleanPhone = phone ? phone.replace(/[^\d+]/g, "") : "";
  return `sms:${cleanPhone}?body=${encodeURIComponent(message)}`;
}

/**
 * Checks whether a Quick Order line price violates the Owner Shield price floor
 * (scaled by the selected UoM pack multiplier).
 */
export function isBelowPriceFloor(params: {
  unitPrice: number;
  minSellingPriceBase?: number | null;
  multiplierToBase?: number;
}): { blocked: boolean; floorPrice: number } {
  const base = Number(params.minSellingPriceBase ?? 0);
  if (!Number.isFinite(base) || base <= 0) {
    return { blocked: false, floorPrice: 0 };
  }
  const mult =
    params.multiplierToBase && params.multiplierToBase > 0
      ? params.multiplierToBase
      : 1;
  const floorPrice = Math.round(base * mult * 100) / 100;
  return {
    blocked: Number(params.unitPrice) + 0.005 < floorPrice,
    floorPrice,
  };
}
