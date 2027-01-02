"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileCheck,
  Loader2,
  Plus,
  Receipt,
  Scale,
  Search,
  Send,
  ShoppingCart,
  Trash2,
  Truck,
  User,
  UserPlus,
  WifiOff,
  AlertTriangle,
  Pencil,
  X,
} from "lucide-react";

import { useAuthStore } from "@/stores/auth.store";
import {
  quickOrderService,
  type QuickOrder,
  type CreditLimitWarning,
} from "@/services/quick-order.service";
import { customerService, type Customer } from "@/services/customer.service";
import { workspaceService } from "@/services/workspace.service";
import {
  type ComposerOrderItem,
  type QuickOrderSearchProduct,
  computeOrderPreviewTotals,
  formatConvertedStock,
  formatMoney,
  formatWeightCompact,
  isBelowPriceFloor,
  parseWorkspaceQuickOrderSettings,
} from "@/lib/quick-order-v2";
import {
  cacheProductsForStock,
  isLikelyNetworkError,
  saveOfflineDraft,
  searchCachedProducts,
} from "@/lib/offline-store";
import { TruckLoadBar } from "@/components/TruckLoadBar";
import { OrderReceiptDialog } from "@/components/OrderReceiptDialog";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const QUICK_QTY_PRESETS = [0.5, 1, 2, 5, 10];

interface OrderComposerProps {
  existingOrder?: QuickOrder | null;
}

export function OrderComposer({ existingOrder }: OrderComposerProps) {
  const t = useTranslations();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { selectedStockId, user } = useAuthStore();

  const activeStockId =
    existingOrder?.stockId ||
    (selectedStockId && selectedStockId !== "all" ? selectedStockId : null);

  const isPushed = Boolean(existingOrder?.pushedAt);
  const canPush =
    user?.role === "STOCK_OWNER" ||
    user?.role === "STOCK_MANAGER" ||
    user?.role === "ADMIN";
  const dealuzClientUrl =
    process.env.NEXT_PUBLIC_DEALUZ_CLIENT_URL || "http://localhost:3000";

  // Live workspace settings (with offline fallback to SSO user snapshot)
  const { data: settingsData } = useQuery({
    queryKey: ["workspaceSettings", user?.id, user?.workspace?.id],
    queryFn: () =>
      workspaceService.getSettings({
        workspaceSettings: user?.workspaceSettings ?? null,
        workspace: user?.workspace ?? null,
      }),
    initialData: () =>
      parseWorkspaceQuickOrderSettings(
        user?.workspaceSettings ?? null,
        user?.workspace ?? null,
      ),
    staleTime: 60_000,
  });

  const wsSettings =
    settingsData ??
    parseWorkspaceQuickOrderSettings(
      user?.workspaceSettings ?? null,
      user?.workspace ?? null,
    );

  // Online status
  const [isOnline, setIsOnline] = React.useState(true);
  React.useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Step 1: Customer state
  const [isWalkIn, setIsWalkIn] = React.useState<boolean>(
    !existingOrder?.customerId &&
      (!existingOrder?.title ||
        existingOrder.title.toLowerCase() === "walk-in"),
  );
  const [selectedCustomer, setSelectedCustomer] = React.useState<Customer | null>(
    existingOrder?.customer
      ? {
          id: existingOrder.customer.id,
          name: existingOrder.customer.name,
          phone: existingOrder.customer.phone ?? undefined,
          email: existingOrder.customer.email ?? undefined,
          status: "ENABLED",
        }
      : null,
  );
  const [customerSearch, setCustomerSearch] = React.useState(
    existingOrder?.customer?.name ||
      (existingOrder?.title && existingOrder.title !== "Walk-in"
        ? existingOrder.title
        : ""),
  );
  const [customers, setCustomers] = React.useState<Customer[]>([]);
  const [isCustomersLoading, setIsCustomersLoading] = React.useState(false);
  const [newCustomerOpen, setNewCustomerOpen] = React.useState(false);
  const [newCustName, setNewCustName] = React.useState("");
  const [newCustPhone, setNewCustPhone] = React.useState("");
  const [isCreatingCustomer, setIsCreatingCustomer] = React.useState(false);

  // Step 2: Product search + line entry state
  const [productQuery, setProductQuery] = React.useState("");
  const [searchResults, setSearchResults] = React.useState<
    QuickOrderSearchProduct[]
  >([]);
  const [isSearchingProducts, setIsSearchingProducts] = React.useState(false);
  const [usedOfflineCache, setUsedOfflineCache] = React.useState(false);
  const [activeProduct, setActiveProduct] =
    React.useState<QuickOrderSearchProduct | null>(null);

  const [entryQty, setEntryQty] = React.useState<string>("1");
  const [entryUomId, setEntryUomId] = React.useState<string>("");
  const [entryPrice, setEntryPrice] = React.useState<string>("");
  const [entryTransport, setEntryTransport] = React.useState<string>("");
  const [entryNote, setEntryNote] = React.useState<string>("");
  const [showLineNote, setShowLineNote] = React.useState(false);
  const [editingLineId, setEditingLineId] = React.useState<string | null>(null);

  // Step 3: Order items, notes, transport & truck state
  const [items, setItems] = React.useState<ComposerOrderItem[]>(() => {
    if (!existingOrder?.items) return [];
    return existingOrder.items.map((it) => {
      const qty = Number(it.quantity) || 0;
      const weightKg = Number(it.weightKg) || 0;
      const prodUnitKg = Number(it.product?.unitWeightKg) || 0;
      const explicitMult = Number((it as any).multiplierToBase);
      const inferredMult =
        Number.isFinite(explicitMult) && explicitMult > 0
          ? explicitMult
          : prodUnitKg > 0 && qty > 0 && weightKg > 0
            ? Math.round((weightKg / (qty * prodUnitKg)) * 10000) / 10000
            : 1;
      return {
        id: it.id,
        productId: it.productId,
        productName: it.product?.name || "Product",
        uomId: it.uomId,
        uomSymbol: it.uom?.symbol || "",
        baseUomSymbol: it.uom?.symbol || "",
        multiplierToBase: inferredMult > 0 ? inferredMult : 1,
        quantity: qty,
        unitPrice: Number(it.unitPrice) || 0,
        transportPrice: Number(it.transportPrice) || 0,
        unitWeightKg: prodUnitKg,
        notes: it.notes ?? undefined,
      };
    });
  });

  const [orderNotes, setOrderNotes] = React.useState<string>(
    existingOrder?.notes ?? "",
  );
  const [ratePerTon, setRatePerTon] = React.useState<string>(() => {
    if (
      existingOrder?.transportRatePerTon !== null &&
      existingOrder?.transportRatePerTon !== undefined
    ) {
      return String(Number(existingOrder.transportRatePerTon));
    }
    return wsSettings.defaultTransportRatePerTon > 0
      ? String(wsSettings.defaultTransportRatePerTon)
      : "";
  });
  const [useTransportOverride, setUseTransportOverride] = React.useState<boolean>(() => {
    if (!existingOrder) return false;
    const savedTransport = Number(existingOrder.transportTotal) || 0;
    if (savedTransport <= 0) return false;
    const mode = existingOrder.transportPricingMode ?? wsSettings.transportPricingMode;
    if (mode === "PER_TON") {
      const rate = Number(existingOrder.transportRatePerTon) || 0;
      const expected = Math.round(((Number(existingOrder.totalWeightKg) || 0) / 1000) * rate * 100) / 100;
      return Math.abs(savedTransport - expected) > 0.01;
    }
    const perUnitExpected =
      Math.round(
        (existingOrder.items ?? []).reduce(
          (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.transportPrice) || 0),
          0,
        ) * 100,
      ) / 100;
    return Math.abs(savedTransport - perUnitExpected) > 0.01;
  });
  const [transportOverride, setTransportOverride] = React.useState<string>(() => {
    if (!existingOrder) return "";
    return Number(existingOrder.transportTotal) > 0
      ? String(Number(existingOrder.transportTotal))
      : "";
  });

  const [selectedTruckKg, setSelectedTruckKg] = React.useState<number>(
    wsSettings.truckCapacityPresetsKg[
      Math.min(2, wsSettings.truckCapacityPresetsKg.length - 1)
    ] || 10000,
  );

  // Sync default per-ton rate when workspace settings load on a brand-new order
  React.useEffect(() => {
    if (
      !existingOrder &&
      !ratePerTon &&
      wsSettings.defaultTransportRatePerTon > 0
    ) {
      setRatePerTon(String(wsSettings.defaultTransportRatePerTon));
    }
  }, [existingOrder, ratePerTon, wsSettings.defaultTransportRatePerTon]);

  // Dialogs & Warnings
  const [receiptOpen, setReceiptOpen] = React.useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = React.useState(false);
  const [creditWarning, setCreditWarning] =
    React.useState<CreditLimitWarning | null>(null);

  // Debounced Customer Search (only when not Walk-in & not pushed)
  React.useEffect(() => {
    if (isWalkIn || isPushed) return;
    let active = true;
    const timer = setTimeout(async () => {
      setIsCustomersLoading(true);
      try {
        const list = await customerService.getCustomers(customerSearch.trim());
        if (active) setCustomers(list);
      } catch {
        if (active) setCustomers([]);
      } finally {
        if (active) setIsCustomersLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [customerSearch, isWalkIn, isPushed]);

  // Debounced Lightweight Server-Side Product Search + IndexedDB cache fallback
  React.useEffect(() => {
    if (!activeStockId || isPushed) return;
    let active = true;
    const timer = setTimeout(async () => {
      setIsSearchingProducts(true);
      try {
        const list = await quickOrderService.searchProducts(
          activeStockId,
          productQuery,
          25,
        );
        if (!active) return;
        setSearchResults(list);
        setUsedOfflineCache(false);
        void cacheProductsForStock(activeStockId, list);
      } catch (err) {
        if (!active) return;
        const cached = await searchCachedProducts(
          activeStockId,
          productQuery,
          25,
        );
        setSearchResults(cached);
        if (cached.length > 0 || isLikelyNetworkError(err)) {
          setUsedOfflineCache(true);
        }
      } finally {
        if (active) setIsSearchingProducts(false);
      }
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeStockId, productQuery, isPushed]);

  // Select a product from search results -> populate Step 2 entry card
  const handlePickProduct = (product: QuickOrderSearchProduct) => {
    const defaultUom =
      product.allowedUoms.find((u) => u.isDefaultSellUom) ??
      product.allowedUoms[0] ?? {
        uomId: product.baseUom.id,
        name: product.baseUom.name,
        symbol: product.baseUom.symbol,
        multiplierToBase: 1,
        isBase: true,
        isDefaultSellUom: true,
        sellingPrice: product.sellingPrice,
      };

    setActiveProduct(product);
    setEditingLineId(null);
    setEntryQty("1");
    setEntryUomId(defaultUom.uomId);
    setEntryPrice(
      defaultUom.sellingPrice !== null && defaultUom.sellingPrice !== undefined
        ? String(defaultUom.sellingPrice)
        : product.sellingPrice !== null
          ? String(product.sellingPrice)
          : "",
    );
    setEntryTransport(
      product.lastTransportPrice && product.lastTransportPrice > 0
        ? String(product.lastTransportPrice)
        : "",
    );
    setEntryNote("");
    setShowLineNote(false);
  };

  // When UoM changes in Step 2 entry card, update suggested selling price automatically
  const handleEntryUomChange = (nextUomId: string | null) => {
    if (!nextUomId || !activeProduct) return;
    setEntryUomId(nextUomId);
    const chosen = activeProduct.allowedUoms.find((u) => u.uomId === nextUomId);
    if (chosen && chosen.sellingPrice !== null && chosen.sellingPrice !== undefined) {
      setEntryPrice(String(chosen.sellingPrice));
    }
  };

  const selectedEntryUom = React.useMemo(() => {
    if (!activeProduct) return null;
    return (
      activeProduct.allowedUoms.find((u) => u.uomId === entryUomId) ??
      activeProduct.allowedUoms[0] ??
      null
    );
  }, [activeProduct, entryUomId]);

  const convertedStockInfo = React.useMemo(() => {
    if (!activeProduct || !selectedEntryUom) return null;
    return formatConvertedStock(
      activeProduct.availableStock,
      selectedEntryUom.multiplierToBase,
      selectedEntryUom.symbol,
    );
  }, [activeProduct, selectedEntryUom]);

  const parsedEntryQty = Number(entryQty) || 0;
  const isEntryExceedingStock =
    convertedStockInfo !== null && parsedEntryQty > convertedStockInfo.converted;

  const handleAddOrUpdateLine = () => {
    if (!activeProduct || !selectedEntryUom) return;
    const qty = Number(entryQty);
    const price = Number(entryPrice);
    const trans =
      wsSettings.enableTransportFees &&
      wsSettings.transportPricingMode === "PER_BASE_UNIT"
        ? Math.max(0, Number(entryTransport) || 0)
        : 0;

    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error(t("errors.minQuantity"));
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      toast.error(t("errors.minPrice"));
      return;
    }

    // Owner Shield (Doc #13): hard-block non-owners selling below minSellingPrice
    const isOwnerOrAdmin =
      user?.role === "STOCK_OWNER" || user?.role === "ADMIN";
    if (!isOwnerOrAdmin && wsSettings.enableOwnerShield) {
      const floorCheck = isBelowPriceFloor({
        unitPrice: price,
        minSellingPriceBase: activeProduct.minSellingPrice,
        multiplierToBase: selectedEntryUom.multiplierToBase,
      });
      if (floorCheck.blocked) {
        toast.error(
          `Owner Shield: minimum allowed price is ${formatMoney(floorCheck.floorPrice, wsSettings.currency)} per ${selectedEntryUom.symbol}`,
        );
        return;
      }
    }

    const line: ComposerOrderItem = {
      id: editingLineId || `line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      productId: activeProduct.id,
      productName: activeProduct.name,
      uomId: selectedEntryUom.uomId,
      uomSymbol: selectedEntryUom.symbol,
      baseUomSymbol: activeProduct.baseUom.symbol,
      multiplierToBase: selectedEntryUom.multiplierToBase,
      quantity: qty,
      unitPrice: price,
      transportPrice: trans,
      unitWeightKg: activeProduct.unitWeightKg ?? 0,
      notes: entryNote.trim() || undefined,
    };

    if (editingLineId) {
      setItems((prev) => prev.map((it) => (it.id === editingLineId ? line : it)));
    } else {
      setItems((prev) => [...prev, line]);
    }

    setActiveProduct(null);
    setEditingLineId(null);
    setProductQuery("");
  };

  const handleEditExistingLine = (line: ComposerOrderItem) => {
    if (isPushed) return;
    const cached = searchResults.find((p) => p.id === line.productId);
    const synthProduct: QuickOrderSearchProduct = cached ?? {
      id: line.productId,
      name: line.productName,
      baseUom: {
        id: line.uomId,
        name: line.baseUomSymbol || line.uomSymbol,
        symbol: line.baseUomSymbol || line.uomSymbol,
      },
      allowedUoms: [
        {
          uomId: line.uomId,
          name: line.uomSymbol,
          symbol: line.uomSymbol,
          multiplierToBase: line.multiplierToBase,
          isBase: line.multiplierToBase === 1,
          isDefaultSellUom: true,
          sellingPrice: line.unitPrice,
        },
      ],
      sellingPrice: line.unitPrice,
      availableStock: 999999,
      unitWeightKg: line.unitWeightKg || null,
      lastTransportPrice: line.transportPrice || null,
      thresholdValue: 0,
    };
    setActiveProduct(synthProduct);
    setEditingLineId(line.id);
    setEntryQty(String(line.quantity));
    setEntryUomId(line.uomId);
    setEntryPrice(String(line.unitPrice));
    setEntryTransport(line.transportPrice > 0 ? String(line.transportPrice) : "");
    setEntryNote(line.notes || "");
    setShowLineNote(Boolean(line.notes));
  };

  const handleRemoveLine = (lineId: string) => {
    setItems((prev) => prev.filter((it) => it.id !== lineId));
  };

  const handleQuickCreateCustomer = async () => {
    const trimmed = newCustName.trim();
    if (!trimmed) {
      toast.error("Customer name is required");
      return;
    }
    setIsCreatingCustomer(true);
    try {
      const created = await customerService.createCustomer(
        trimmed,
        newCustPhone.trim() || undefined,
      );
      if (created) {
        setSelectedCustomer(created);
        setCustomerSearch(created.name);
        setIsWalkIn(false);
        setNewCustName("");
        setNewCustPhone("");
        setNewCustomerOpen(false);
        toast.success(`Customer "${created.name}" created`);
      } else {
        toast.error("Failed to create customer");
      }
    } catch {
      toast.error("Failed to create customer");
    } finally {
      setIsCreatingCustomer(false);
    }
  };

  // Live totals calculation
  const totals = React.useMemo(
    () =>
      computeOrderPreviewTotals({
        items,
        enableTransportFees: wsSettings.enableTransportFees,
        transportPricingMode: wsSettings.transportPricingMode,
        transportRatePerTon: Number(ratePerTon) || 0,
        transportTotalOverride:
          useTransportOverride && transportOverride !== ""
            ? Math.max(0, Number(transportOverride) || 0)
            : null,
      }),
    [
      items,
      wsSettings.enableTransportFees,
      wsSettings.transportPricingMode,
      ratePerTon,
      useTransportOverride,
      transportOverride,
    ],
  );

  const resolvedTitle = isWalkIn
    ? "Walk-in"
    : selectedCustomer?.name || customerSearch.trim() || "Walk-in";

  // Save / Complete / Push mutations
  const saveMutation = useMutation({
    mutationFn: async (targetStatus: "DRAFT" | "COMPLETED") => {
      if (!activeStockId) {
        throw new Error("Please select a specific warehouse stock first");
      }
      if (items.length === 0) {
        throw new Error("Add at least one item to the order");
      }

      const payload = {
        title: resolvedTitle,
        customerId: isWalkIn ? null : selectedCustomer?.id ?? null,
        stockId: activeStockId,
        status: targetStatus,
        notes: orderNotes.trim() || undefined,
        transportPricingMode: wsSettings.enableTransportFees
          ? wsSettings.transportPricingMode
          : undefined,
        transportRatePerTon:
          wsSettings.enableTransportFees &&
          wsSettings.transportPricingMode === "PER_TON"
            ? Math.max(0, Number(ratePerTon) || 0)
            : undefined,
        transportTotalOverride:
          wsSettings.enableTransportFees &&
          useTransportOverride &&
          transportOverride !== ""
            ? Math.max(0, Number(transportOverride) || 0)
            : undefined,
        items: items.map((it) => ({
          productId: it.productId,
          uomId: it.uomId,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          transportPrice:
            wsSettings.enableTransportFees &&
            wsSettings.transportPricingMode === "PER_BASE_UNIT"
              ? it.transportPrice
              : 0,
          notes: it.notes,
        })),
      };

      try {
        if (existingOrder?.id) {
          const res = await quickOrderService.updateQuickOrder(
            existingOrder.id,
            payload,
          );
          return { mode: "online" as const, data: res.data, targetStatus };
        }
        const res = await quickOrderService.createQuickOrder(payload);
        return { mode: "online" as const, data: res.data, targetStatus };
      } catch (err) {
        if (!existingOrder?.id && isLikelyNetworkError(err)) {
          const localId = `offline-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          await saveOfflineDraft({
            localId,
            stockId: activeStockId,
            title: payload.title,
            customerId: payload.customerId,
            status: targetStatus,
            notes: payload.notes,
            transportPricingMode: payload.transportPricingMode,
            transportRatePerTon: payload.transportRatePerTon,
            transportTotalOverride: payload.transportTotalOverride ?? null,
            totalWeightKg: totals.totalWeightKg,
            subtotal: totals.subtotal,
            transportTotal: totals.transportTotal,
            totalAmount: totals.grandTotal,
            items: items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              uomId: it.uomId,
              uomSymbol: it.uomSymbol,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              transportPrice: it.transportPrice,
              notes: it.notes,
            })),
            savedAt: new Date().toISOString(),
          });
          return { mode: "offline" as const, data: null, targetStatus };
        }
        throw err;
      }
    },
    onSuccess: (result) => {
      if (result.mode === "offline") {
        toast.info("You are offline — order saved locally and will sync when back online.");
        router.push("/dashboard");
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
      if (result.data?.id) {
        queryClient.invalidateQueries({
          queryKey: ["quickOrder", result.data.id],
        });
      }
      toast.success(
        result.targetStatus === "COMPLETED"
          ? t("success.orderCompleted")
          : t("success.draftSaved"),
      );
      if (!existingOrder?.id && result.data?.id) {
        router.push(`/orders/${result.data.id}`);
      }
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message || err?.message || t("errors.generic"),
      );
    },
  });

  const pushMutation = useMutation({
    mutationFn: async () => {
      let targetId = existingOrder?.id;
      if (!targetId) {
        // Complete first, then push seamlessly in 1 tap!
        if (!activeStockId) throw new Error("Select a stock first");
        const created = await quickOrderService.createQuickOrder({
          title: resolvedTitle,
          customerId: isWalkIn ? null : selectedCustomer?.id ?? null,
          stockId: activeStockId,
          status: "COMPLETED",
          notes: orderNotes.trim() || undefined,
          transportPricingMode: wsSettings.enableTransportFees
            ? wsSettings.transportPricingMode
            : undefined,
          transportRatePerTon:
            wsSettings.enableTransportFees &&
            wsSettings.transportPricingMode === "PER_TON"
              ? Math.max(0, Number(ratePerTon) || 0)
              : undefined,
          transportTotalOverride:
            wsSettings.enableTransportFees &&
            useTransportOverride &&
            transportOverride !== ""
              ? Math.max(0, Number(transportOverride) || 0)
              : undefined,
          items: items.map((it) => ({
            productId: it.productId,
            uomId: it.uomId,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            transportPrice:
              wsSettings.enableTransportFees &&
              wsSettings.transportPricingMode === "PER_BASE_UNIT"
                ? it.transportPrice
                : 0,
            notes: it.notes,
          })),
        });
        targetId = created.data.id;
      } else if (existingOrder && !isPushed) {
        // Always persist latest composer edits (even when already COMPLETED!) before pushing
        await quickOrderService.updateQuickOrder(targetId, {
          title: resolvedTitle,
          customerId: isWalkIn ? null : selectedCustomer?.id ?? null,
          status: "COMPLETED",
          notes: orderNotes.trim() || undefined,
          transportPricingMode: wsSettings.enableTransportFees
            ? wsSettings.transportPricingMode
            : undefined,
          transportRatePerTon:
            wsSettings.enableTransportFees &&
            wsSettings.transportPricingMode === "PER_TON"
              ? Math.max(0, Number(ratePerTon) || 0)
              : undefined,
          transportTotalOverride:
            wsSettings.enableTransportFees &&
            useTransportOverride &&
            transportOverride !== ""
              ? Math.max(0, Number(transportOverride) || 0)
              : undefined,
          items: items.map((it) => ({
            productId: it.productId,
            uomId: it.uomId,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            transportPrice:
              wsSettings.enableTransportFees &&
              wsSettings.transportPricingMode === "PER_BASE_UNIT"
                ? it.transportPrice
                : 0,
            notes: it.notes,
          })),
        });
      }
      return quickOrderService.pushToPurchaseOrder(targetId);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
      const pushedId = res.data?.quickOrder?.id || existingOrder?.id;
      if (pushedId) {
        queryClient.invalidateQueries({ queryKey: ["quickOrder", pushedId] });
      }
      if (res.data?.creditLimitWarning) {
        setCreditWarning(res.data.creditLimitWarning);
        toast.warning(
          `Credit limit notice: ${res.data.creditLimitWarning.customerName} exceeds limit by ${formatMoney(res.data.creditLimitWarning.exceededBy, wsSettings.currency)}`,
        );
      }
      toast.success(t("success.orderPushed"));
      if (!existingOrder?.id && pushedId) {
        router.push(`/orders/${pushedId}`);
      }
    },
    onError: (err: any) => {
      toast.error(
        err?.response?.data?.message || err?.message || t("errors.generic"),
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!existingOrder?.id) return;
      return quickOrderService.deleteQuickOrder(existingOrder.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
      toast.success(t("success.orderDeleted"));
      router.push("/dashboard");
    },
    onError: () => {
      toast.error(t("errors.generic"));
    },
  });

  const isBusy =
    saveMutation.isPending ||
    pushMutation.isPending ||
    deleteMutation.isPending;

  return (
    <div className="space-y-4 pb-28">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link
            href="/dashboard"
            className={buttonVariants({ variant: "outline", size: "icon-sm" })}
            aria-label={t("common.back")}
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight truncate">
              {isPushed
                ? t("order.viewOrder")
                : existingOrder
                  ? t("order.editOrder")
                  : t("order.newOrder")}
            </h1>
            {existingOrder && (
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <Badge
                  variant="outline"
                  className={
                    isPushed
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20"
                      : existingOrder.status === "COMPLETED"
                        ? "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20"
                        : "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20"
                  }
                >
                  {isPushed
                    ? t("order.status.PUSHED")
                    : t(`order.status.${existingOrder.status}`)}
                </Badge>
                {existingOrder.purchaseOrderId && (
                  <a
                    href={`${dealuzClientUrl}/dashboard/purchase-orders/${existingOrder.purchaseOrderId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    {existingOrder.purchaseOrderDetails?.orderNumber ||
                      "View in Dealuz"}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {items.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReceiptOpen(true)}
            >
              <Receipt className="w-4 h-4 mr-1.5" />
              Receipt &amp; Share
            </Button>
          )}
          {existingOrder && !isPushed && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => setDeleteDialogOpen(true)}
              disabled={isBusy}
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          )}
        </div>
      </div>

      {/* Offline / Credit Limit Banners */}
      {!isOnline && (
        <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Offline mode active — searching cached products. Saved orders will sync automatically when you reconnect.
          </span>
        </div>
      )}

      {creditWarning && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
          <div className="space-y-0.5">
            <p className="font-bold">
              Soft Credit Limit Notice — {creditWarning.customerName}
            </p>
            <p>
              Projected balance{" "}
              <span className="font-bold">
                {formatMoney(creditWarning.projectedBalance, wsSettings.currency)}
              </span>{" "}
              exceeds credit limit{" "}
              <span className="font-bold">
                {formatMoney(creditWarning.creditLimit, wsSettings.currency)}
              </span>{" "}
              by{" "}
              <span className="font-bold">
                {formatMoney(creditWarning.exceededBy, wsSettings.currency)}
              </span>
              .
            </p>
          </div>
        </div>
      )}

      {!activeStockId && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-xs font-bold text-destructive">
          Please pick a specific warehouse in the top header before creating an order.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Step 1 (Who) + Step 2 (Items) */}
        <div className="lg:col-span-7 space-y-4">
          {/* STEP 1 — WHO */}
          <Card className="rounded-lg ring-0 border border-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-extrabold flex items-center gap-2">
                <User className="w-4 h-4 text-primary" />
                <span>1. Customer</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {isPushed ? (
                <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2.5">
                  <div>
                    <p className="font-bold text-sm">{resolvedTitle}</p>
                    {existingOrder?.customer?.phone && (
                      <p className="text-xs text-muted-foreground">
                        {existingOrder.customer.phone}
                      </p>
                    )}
                  </div>
                  <Badge variant="secondary">Locked</Badge>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={isWalkIn ? "default" : "outline"}
                      onClick={() => {
                        setIsWalkIn(true);
                        setSelectedCustomer(null);
                      }}
                    >
                      {t("order.walkIn")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={!isWalkIn ? "default" : "outline"}
                      onClick={() => setIsWalkIn(false)}
                    >
                      Registered Customer
                    </Button>
                    {!isWalkIn && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setNewCustomerOpen(true)}
                        className="ml-auto text-primary"
                      >
                        <UserPlus className="w-3.5 h-3.5 mr-1" />
                        New Customer
                      </Button>
                    )}
                  </div>

                  {!isWalkIn && (
                    <div className="space-y-2">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <Input
                          value={customerSearch}
                          onChange={(e) => {
                            setCustomerSearch(e.target.value);
                            if (
                              selectedCustomer &&
                              e.target.value !== selectedCustomer.name
                            ) {
                              setSelectedCustomer(null);
                            }
                          }}
                          placeholder={t("order.customerPlaceholder")}
                          className="pl-9"
                        />
                        {selectedCustomer && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            className="absolute right-2 top-1/2 -translate-y-1/2"
                            onClick={() => {
                              setSelectedCustomer(null);
                              setCustomerSearch("");
                            }}
                            aria-label="Clear selected customer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        )}
                      </div>

                      {selectedCustomer ? (
                        <div className="flex items-center justify-between rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs">
                          <div>
                            <p className="font-bold text-foreground">
                              {selectedCustomer.name}
                            </p>
                            {selectedCustomer.phone && (
                              <p className="text-muted-foreground">
                                {selectedCustomer.phone}
                              </p>
                            )}
                          </div>
                          <Badge variant="outline" className="text-[11px]">
                            Linked
                          </Badge>
                        </div>
                      ) : (
                        <div className="max-h-40 overflow-y-auto rounded-md border divide-y">
                          {isCustomersLoading ? (
                            <div className="p-3 text-center text-xs text-muted-foreground flex items-center justify-center gap-1.5">
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              Loading customers...
                            </div>
                          ) : customers.length === 0 ? (
                            <div className="p-3 text-center text-xs text-muted-foreground">
                              No matching customers. Tap &ldquo;New Customer&rdquo; to add one.
                            </div>
                          ) : (
                            customers.slice(0, 8).map((c) => (
                              <Button
                                key={c.id}
                                type="button"
                                variant="ghost"
                                onClick={() => {
                                  setSelectedCustomer(c);
                                  setCustomerSearch(c.name);
                                }}
                                className="w-full justify-between rounded-none h-auto py-2 px-3 text-left font-normal"
                              >
                                <span className="font-semibold text-xs truncate">
                                  {c.name}
                                </span>
                                {c.phone && (
                                  <span className="text-[11px] text-muted-foreground shrink-0">
                                    {c.phone}
                                  </span>
                                )}
                              </Button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* STEP 2 — ADD ITEMS */}
          {!isPushed && (
            <Card className="rounded-lg ring-0 border border-border">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm font-extrabold flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-primary" />
                    <span>2. {t("order.addProduct")}</span>
                  </CardTitle>
                  {usedOfflineCache && (
                    <Badge variant="outline" className="text-[11px] gap-1">
                      <WifiOff className="w-3 h-3" />
                      Cached Catalog
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {/* Fast Server-Side Product Search Bar */}
                {!activeProduct ? (
                  <>
                    <div className="relative">
                      <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <Input
                        value={productQuery}
                        onChange={(e) => setProductQuery(e.target.value)}
                        placeholder="Search by product name, SKU, or barcode..."
                        className="pl-9 h-10"
                        disabled={!activeStockId}
                      />
                    </div>

                    <div className="max-h-72 overflow-y-auto rounded-md border divide-y">
                      {isSearchingProducts ? (
                        <div className="p-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          Searching products...
                        </div>
                      ) : searchResults.length === 0 ? (
                        <div className="p-6 text-center text-xs text-muted-foreground">
                          No products found for &ldquo;{productQuery}&rdquo;.
                        </div>
                      ) : (
                        searchResults.map((prod) => (
                          <Button
                            key={prod.id}
                            type="button"
                            variant="ghost"
                            onClick={() => handlePickProduct(prod)}
                            className="w-full h-auto justify-between rounded-none px-3 py-2.5 text-left font-normal hover:bg-accent"
                          >
                            <div className="min-w-0 pr-2">
                              <p className="font-bold text-xs sm:text-sm truncate">
                                {prod.name}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
                                <span>
                                  Stock: {prod.availableStock.toLocaleString()}{" "}
                                  {prod.baseUom.symbol}
                                </span>
                                {wsSettings.enableWeightTracking &&
                                  prod.unitWeightKg &&
                                  prod.unitWeightKg > 0 && (
                                    <span>
                                      · {prod.unitWeightKg} kg/{prod.baseUom.symbol}
                                    </span>
                                  )}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-extrabold text-xs sm:text-sm tabular-nums">
                                {prod.sellingPrice !== null
                                  ? formatMoney(prod.sellingPrice, wsSettings.currency)
                                  : "—"}
                              </p>
                              <span className="text-[10px] text-primary font-bold">
                                + Tap to add
                              </span>
                            </div>
                          </Button>
                        ))
                      )}
                    </div>
                  </>
                ) : (
                  /* Active Product Entry Card */
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 space-y-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-extrabold text-sm sm:text-base truncate">
                          {activeProduct.name}
                        </p>
                        {convertedStockInfo && (
                          <p
                            className={
                              isEntryExceedingStock
                                ? "text-xs font-bold text-amber-600 dark:text-amber-400 mt-0.5"
                                : "text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5"
                            }
                          >
                            {isEntryExceedingStock
                              ? `Only ${convertedStockInfo.label} available`
                              : `${convertedStockInfo.label} available`}
                          </p>
                        )}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => {
                          setActiveProduct(null);
                          setEditingLineId(null);
                        }}
                        aria-label="Cancel product selection"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>

                    {/* Quick Quantity Chips + Decimal Input */}
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold">
                        {t("order.quantity")}
                      </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_QTY_PRESETS.map((preset) => (
                          <Button
                            key={preset}
                            type="button"
                            size="xs"
                            variant={
                              Number(entryQty) === preset ? "default" : "outline"
                            }
                            onClick={() => setEntryQty(String(preset))}
                            className="h-7 px-2.5 text-xs font-bold tabular-nums"
                          >
                            {preset}
                          </Button>
                        ))}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0.01"
                          value={entryQty}
                          onChange={(e) => setEntryQty(e.target.value)}
                          placeholder="Enter quantity"
                          className="h-10 text-base font-bold bg-background"
                        />

                        {/* Only render UoM selector when product has >1 allowed UoMs */}
                        {activeProduct.allowedUoms.length > 1 ? (
                          <Select
                            value={entryUomId}
                            onValueChange={handleEntryUomChange}
                          >
                            <SelectTrigger className="w-full h-10 bg-background font-semibold">
                              <SelectValue>
                                {(val) => {
                                  const match = activeProduct.allowedUoms.find(
                                    (u) => u.uomId === val,
                                  );
                                  return match
                                    ? `${match.name} (${match.symbol})`
                                    : activeProduct.baseUom.symbol;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {activeProduct.allowedUoms.map((u) => (
                                <SelectItem key={u.uomId} value={u.uomId}>
                                  {u.name} ({u.symbol})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <div className="h-10 rounded-lg border bg-muted/60 px-3 flex items-center text-xs font-bold text-muted-foreground">
                            Unit: {activeProduct.baseUom.name} (
                            {activeProduct.baseUom.symbol})
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Unit Price & Optional Per-Base-Unit Transport (Settings-Driven!) */}
                    <div
                      className={
                        wsSettings.enableTransportFees &&
                        wsSettings.transportPricingMode === "PER_BASE_UNIT"
                          ? "grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                          : "grid grid-cols-1 gap-2.5"
                      }
                    >
                      <div className="space-y-1">
                        <Label className="text-xs font-bold">
                          Unit Price ({wsSettings.currency})
                        </Label>
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          value={entryPrice}
                          onChange={(e) => setEntryPrice(e.target.value)}
                          className="h-10 bg-background font-bold"
                        />
                      </div>

                      {wsSettings.enableTransportFees &&
                        wsSettings.transportPricingMode === "PER_BASE_UNIT" && (
                          <div className="space-y-1">
                            <Label className="text-xs font-bold">
                              Transport / {activeProduct.baseUom.symbol} (
                              {wsSettings.currency})
                            </Label>
                            <Input
                              type="number"
                              inputMode="decimal"
                              step="any"
                              min="0"
                              value={entryTransport}
                              onChange={(e) => setEntryTransport(e.target.value)}
                              placeholder="0"
                              className="h-10 bg-background font-bold"
                            />
                          </div>
                        )}
                    </div>

                    {/* Live Line Weight Preview (ONLY when enableWeightTracking === true) */}
                    {wsSettings.enableWeightTracking &&
                      activeProduct.unitWeightKg &&
                      activeProduct.unitWeightKg > 0 &&
                      selectedEntryUom && (
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                          <Scale className="w-3.5 h-3.5" />
                          <span>
                            Line weight:{" "}
                            {formatWeightCompact(
                              parsedEntryQty *
                                selectedEntryUom.multiplierToBase *
                                activeProduct.unitWeightKg,
                            )}
                          </span>
                        </div>
                      )}

                    {/* Collapsible Line Note */}
                    {showLineNote ? (
                      <Input
                        value={entryNote}
                        onChange={(e) => setEntryNote(e.target.value)}
                        placeholder="Optional line note..."
                        className="bg-background text-xs"
                      />
                    ) : (
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        className="px-0 h-auto text-xs"
                        onClick={() => setShowLineNote(true)}
                      >
                        + Add line note
                      </Button>
                    )}

                    <Button
                      type="button"
                      className="w-full h-10 font-bold"
                      onClick={handleAddOrUpdateLine}
                    >
                      <Plus className="w-4 h-4 mr-1.5" />
                      {editingLineId ? "Update Item" : t("order.addBtn")}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* Optional Order Notes */}
          <Card className="rounded-lg ring-0 border border-border">
            <CardContent className="p-4 space-y-1.5">
              <Label htmlFor="order-notes" className="text-xs font-bold">
                {t("order.orderNotes")}
              </Label>
              <Textarea
                id="order-notes"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Delivery instructions, driver phone, gate note..."
                rows={2}
                disabled={isPushed}
              />
            </CardContent>
          </Card>
        </div>

        {/* RIGHT COLUMN: Step 3 — Order Items & Live Summary */}
        <div className="lg:col-span-5 space-y-4 lg:sticky lg:top-20">
          <Card className="rounded-lg ring-0 border border-border">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-extrabold">
                  3. {t("order.orderItems")} ({items.length})
                </CardTitle>
                {wsSettings.enableWeightTracking && totals.totalWeightKg > 0 && (
                  <Badge variant="secondary" className="text-xs font-bold tabular-nums">
                    {formatWeightCompact(totals.totalWeightKg)}
                  </Badge>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {items.length === 0 ? (
                <div className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
                  {t("order.noItems")}
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-0.5">
                  {items.map((item, idx) => {
                    const lineWeight = totals.itemWeightsKg[idx] ?? 0;
                    const lineTransport = totals.itemTransports[idx] ?? 0;
                    return (
                      <div
                        key={item.id}
                        className="rounded-md border bg-card p-2.5 flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-bold text-xs sm:text-sm truncate">
                            {item.productName}
                          </p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            {item.quantity} {item.uomSymbol} ×{" "}
                            {formatMoney(item.unitPrice, wsSettings.currency)}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                            {wsSettings.enableWeightTracking && lineWeight > 0 && (
                              <span>{formatWeightCompact(lineWeight)}</span>
                            )}
                            {wsSettings.enableTransportFees &&
                              wsSettings.transportPricingMode === "PER_BASE_UNIT" &&
                              lineTransport > 0 && (
                                <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                  + Transport:{" "}
                                  {formatMoney(lineTransport, wsSettings.currency)}
                                </span>
                              )}
                          </div>
                          {item.notes && (
                            <p className="text-[11px] italic text-muted-foreground">
                              {item.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="font-extrabold text-xs sm:text-sm tabular-nums">
                            {formatMoney(
                              item.quantity * item.unitPrice,
                              wsSettings.currency,
                            )}
                          </span>
                          {!isPushed && (
                            <div className="flex items-center gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                onClick={() => handleEditExistingLine(item)}
                                aria-label="Edit item"
                              >
                                <Pencil className="w-3 h-3" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                className="text-destructive hover:text-destructive"
                                onClick={() => handleRemoveLine(item.id)}
                                aria-label={t("order.remove")}
                              >
                                <Trash2 className="w-3 h-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* PER_TON Transport Rate Input — ONLY shown when enableTransportFees && mode === PER_TON */}
              {wsSettings.enableTransportFees &&
                wsSettings.transportPricingMode === "PER_TON" &&
                !isPushed && (
                  <div className="rounded-md border bg-muted/40 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label
                        htmlFor="rate-per-ton"
                        className="text-xs font-bold flex items-center gap-1.5"
                      >
                        <Truck className="w-3.5 h-3.5 text-primary" />
                        Transport Rate / Ton ({wsSettings.currency})
                      </Label>
                      <span className="text-[11px] text-muted-foreground tabular-nums">
                        {totals.totalTons}T
                      </span>
                    </div>
                    <Input
                      id="rate-per-ton"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      value={ratePerTon}
                      onChange={(e) => setRatePerTon(e.target.value)}
                      placeholder="e.g. 25000"
                      className="h-9 bg-background font-bold"
                    />
                  </div>
                )}

              {/* Optional Manual Transport Override (only when transport is enabled) */}
              {wsSettings.enableTransportFees && !isPushed && (
                <div className="space-y-1.5">
                  {!useTransportOverride ? (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      className="px-0 h-auto text-xs text-muted-foreground"
                      onClick={() => {
                        setUseTransportOverride(true);
                        setTransportOverride(String(totals.transportTotal));
                      }}
                    >
                      Override total transport fee manually
                    </Button>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        value={transportOverride}
                        onChange={(e) => setTransportOverride(e.target.value)}
                        placeholder="Manual transport total"
                        className="h-8 text-xs font-bold"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setUseTransportOverride(false);
                          setTransportOverride("");
                        }}
                      >
                        Auto
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* Live Truck Load Bar — ONLY shown when enableWeightTracking === true */}
              {wsSettings.enableWeightTracking && (
                <TruckLoadBar
                  totalWeightKg={totals.totalWeightKg}
                  presetsKg={wsSettings.truckCapacityPresetsKg}
                  selectedCapacityKg={selectedTruckKg}
                  onSelectCapacityKg={setSelectedTruckKg}
                />
              )}

              <Separator />

              {/* Totals Breakdown */}
              <div className="space-y-1.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground font-semibold">
                    {t("order.subtotal")}
                  </span>
                  <span className="font-bold tabular-nums">
                    {formatMoney(totals.subtotal, wsSettings.currency)}
                  </span>
                </div>

                {wsSettings.enableTransportFees && (
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground font-semibold">
                      {t("order.transportTotal")}
                    </span>
                    <span className="font-bold tabular-nums text-blue-600 dark:text-blue-400">
                      {formatMoney(totals.transportTotal, wsSettings.currency)}
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-between text-base sm:text-lg font-extrabold pt-1">
                  <span>{t("order.grandTotal")}</span>
                  <span className="tabular-nums text-primary">
                    {formatMoney(totals.grandTotal, wsSettings.currency)}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              {!isPushed && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => saveMutation.mutate("DRAFT")}
                    disabled={isBusy || items.length === 0 || !activeStockId}
                    className="h-10 font-bold"
                  >
                    {saveMutation.isPending ? (
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    ) : (
                      <FileCheck className="w-4 h-4 mr-1.5" />
                    )}
                    {t("order.saveDraft")}
                  </Button>

                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => saveMutation.mutate("COMPLETED")}
                    disabled={isBusy || items.length === 0 || !activeStockId}
                    className="h-10 font-bold"
                  >
                    {saveMutation.isPending ? (
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 mr-1.5" />
                    )}
                    {t("order.complete")}
                  </Button>

                  {canPush && isOnline && (
                    <Button
                      type="button"
                      onClick={() => pushMutation.mutate()}
                      disabled={isBusy || items.length === 0 || !activeStockId}
                      className="sm:col-span-2 h-11 font-extrabold"
                    >
                      {pushMutation.isPending ? (
                        <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                      ) : (
                        <Send className="w-4 h-4 mr-1.5" />
                      )}
                      {t("order.pushToDealuz")}
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Quick Create Customer Dialog */}
      <Dialog open={newCustomerOpen} onOpenChange={setNewCustomerOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>New Customer</DialogTitle>
            <DialogDescription>
              Quickly add a customer and attach them to this order.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="new-cust-name">Customer Name</Label>
              <Input
                id="new-cust-name"
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                placeholder="e.g., Kigali Hardware Ltd"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-cust-phone">Phone Number (Optional)</Label>
              <Input
                id="new-cust-phone"
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
                placeholder="e.g., 0788 123 456"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setNewCustomerOpen(false)}
            >
              {t("order.cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleQuickCreateCustomer}
              disabled={isCreatingCustomer}
            >
              {isCreatingCustomer && (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              )}
              Save Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Safe React Receipt & Share Dialog */}
      <OrderReceiptDialog
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        receipt={{
          title: resolvedTitle,
          customerPhone:
            selectedCustomer?.phone ?? existingOrder?.customer?.phone ?? null,
          stockName: existingOrder?.stock?.name,
          businessName: wsSettings.workspaceName,
          currency: wsSettings.currency,
          country: wsSettings.country,
          createdAt: existingOrder?.createdAt,
          status: existingOrder?.status,
          notes: orderNotes,
          subtotal: totals.subtotal,
          transportTotal: totals.transportTotal,
          totalWeightKg: totals.totalWeightKg,
          grandTotal: totals.grandTotal,
          showTransport: wsSettings.enableTransportFees,
          showWeight: wsSettings.enableWeightTracking,
          items: items.map((it, idx) => ({
            name: it.productName,
            quantity: it.quantity,
            uomSymbol: it.uomSymbol,
            unitPrice: it.unitPrice,
            weightKg: totals.itemWeightsKg[idx] ?? 0,
          })),
        }}
      />

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("order.deleteOrder")}</DialogTitle>
            <DialogDescription>{t("order.deleteConfirm")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteDialogOpen(false)}
            >
              {t("order.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && (
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              )}
              {t("order.delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
