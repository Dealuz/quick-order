"use client";

import * as React from "react";
import { AppLayout } from "@/components/AppLayout";
import { useAuthStore } from "@/stores/auth.store";
import {
  quickOrderService,
  type QuickOrderFilters,
} from "@/services/quick-order.service";
import { workspaceService } from "@/services/workspace.service";
import { parseBulkPushCounts } from "@/lib/order-helpers";
import {
  formatMoney,
  formatWeightCompact,
  parseWorkspaceQuickOrderSettings,
} from "@/lib/quick-order-v2";
import {
  deleteOfflineDraft,
  listOfflineDrafts,
  type OfflineDraftOrder,
} from "@/lib/offline-store";
import { TruckLoadBar } from "@/components/TruckLoadBar";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Search,
  Plus,
  ArrowRight,
  Send,
  Trash2,
  Calendar,
  Layers,
  Sparkles,
  Loader2,
  TrendingUp,
  Truck,
  CheckCircle2,
  AlertCircle,
  FileEdit,
  Clock,
  Scale,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import dayjs from "dayjs";
import Link from "next/link";

// Shadcn components
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

export default function DashboardPage() {
  const t = useTranslations();
  const queryClient = useQueryClient();
  const { selectedStockId, user } = useAuthStore();

  // Live workspace settings (Minimal Dynamic UI)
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

  // Filters state
  const [search, setSearch] = React.useState("");
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  const [status, setStatus] = React.useState<QuickOrderFilters["status"]>("");
  const [startDate, setStartDate] = React.useState(
    dayjs().format("YYYY-MM-DD"),
  );
  const [endDate, setEndDate] = React.useState(dayjs().format("YYYY-MM-DD"));

  // Selection state for bulk push + combined truckload calculator
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [selectedTruckKg, setSelectedTruckKg] = React.useState<number>(
    wsSettings.truckCapacityPresetsKg[
      Math.min(2, wsSettings.truckCapacityPresetsKg.length - 1)
    ] || 10000,
  );

  // Offline drafts state
  const [offlineDrafts, setOfflineDrafts] = React.useState<OfflineDraftOrder[]>(
    [],
  );
  const [isSyncingOffline, setIsSyncingOffline] = React.useState(false);

  // Delete dialog state
  const [deleteTarget, setDeleteTarget] = React.useState<{
    id: string;
    name: string;
  } | null>(null);

  const loadOfflineDrafts = React.useCallback(async () => {
    const list = await listOfflineDrafts(selectedStockId);
    setOfflineDrafts(list);
  }, [selectedStockId]);

  React.useEffect(() => {
    void loadOfflineDrafts();
  }, [loadOfflineDrafts]);

  // Debounce search input
  React.useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(search);
    }, 300);
    return () => clearTimeout(handler);
  }, [search]);

  // Reset selection when stock or filters change
  React.useEffect(() => {
    setSelectedIds([]);
  }, [selectedStockId, status, debouncedSearch, startDate, endDate]);

  // Query quick orders
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [
      "quickOrders",
      selectedStockId,
      status,
      debouncedSearch,
      startDate,
      endDate,
    ],
    queryFn: async () => {
      if (!selectedStockId)
        return { quickOrders: [], pagination: { total: 0 } };
      const res = await quickOrderService.getQuickOrders({
        stockId: selectedStockId,
        status,
        search: debouncedSearch,
        startDate,
        endDate,
        limit: 100,
      });
      return res.data;
    },
    enabled: !!selectedStockId,
  });

  const orders = data?.quickOrders || [];

  // Sync offline drafts to server
  const handleSyncOfflineDrafts = async () => {
    if (offlineDrafts.length === 0 || isSyncingOffline) return;
    setIsSyncingOffline(true);
    let synced = 0;
    let failed = 0;
    for (const draft of offlineDrafts) {
      try {
        await quickOrderService.createQuickOrder({
          title: draft.title,
          customerId: draft.customerId ?? null,
          stockId: draft.stockId,
          status: draft.status,
          notes: draft.notes,
          transportPricingMode: draft.transportPricingMode,
          transportRatePerTon: draft.transportRatePerTon,
          transportTotalOverride: draft.transportTotalOverride ?? undefined,
          items: draft.items.map((it) => ({
            productId: it.productId,
            uomId: it.uomId,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            transportPrice: it.transportPrice,
            notes: it.notes,
          })),
        });
        await deleteOfflineDraft(draft.localId);
        synced += 1;
      } catch {
        failed += 1;
      }
    }
    setIsSyncingOffline(false);
    await loadOfflineDrafts();
    if (synced > 0) {
      toast.success(`Synced ${synced} offline order(s) to server`);
      queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
    }
    if (failed > 0) {
      toast.error(`${failed} offline order(s) failed to sync — check connection`);
    }
  };

  // Single push mutation
  const pushMutation = useMutation({
    mutationFn: async (id: string) => {
      return quickOrderService.pushToPurchaseOrder(id);
    },
    onSuccess: (res) => {
      if (res.success) {
        toast.success(t("success.orderPushed"));
        if (res.data?.creditLimitWarning) {
          toast.warning(
            `Credit limit notice: ${res.data.creditLimitWarning.customerName} exceeds limit by ${formatMoney(res.data.creditLimitWarning.exceededBy, wsSettings.currency)}`,
          );
        }
        queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
      } else {
        toast.error(res.message || t("errors.generic"));
      }
    },
    onError: () => {
      toast.error(t("errors.network"));
    },
  });

  // Bulk push mutation
  const bulkPushMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      return quickOrderService.bulkPush(ids);
    },
    onSuccess: (res) => {
      if (res.success) {
        const { successCount, failCount } = parseBulkPushCounts(res.data);
        if (successCount > 0) {
          toast.success(
            `Successfully pushed ${successCount} order(s) to Dealuz!`,
          );
        }
        if (failCount > 0) {
          toast.error(`Failed to push ${failCount} order(s).`);
        }
        queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
        setSelectedIds([]);
      } else {
        toast.error(t("errors.generic"));
      }
    },
    onError: () => {
      toast.error(t("errors.network"));
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      return quickOrderService.deleteQuickOrder(id);
    },
    onSuccess: (res) => {
      if (res.success) {
        toast.success(t("success.orderDeleted"));
        queryClient.invalidateQueries({ queryKey: ["quickOrders"] });
      } else {
        toast.error(t("errors.generic"));
      }
    },
    onError: () => {
      toast.error(t("errors.network"));
    },
  });

  // Metrics
  const metrics = React.useMemo(() => {
    let totalRevenue = 0;
    let totalTransport = 0;
    let totalWeightKg = 0;

    orders.forEach((o) => {
      totalRevenue += Number(o.totalAmount) || 0;
      totalTransport += Number(o.transportTotal) || 0;
      totalWeightKg += Number(o.totalWeightKg) || 0;
    });

    return {
      totalRevenue,
      totalTransport,
      totalWeightKg,
      orderCount: orders.length,
    };
  }, [orders]);

  // Combined weight of selected orders (for Multi-Order Truckload Calculator!)
  const selectedOrdersCombinedWeightKg = React.useMemo(() => {
    if (selectedIds.length === 0) return 0;
    const set = new Set(selectedIds);
    return orders
      .filter((o) => set.has(o.id))
      .reduce((sum, o) => sum + (Number(o.totalWeightKg) || 0), 0);
  }, [orders, selectedIds]);

  const handleSelectOrder = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const completedUnpushedOrders = orders.filter(
    (o) => o.status === "COMPLETED" && !o.pushedAt,
  );

  // Selectable orders: when weight tracking is ON, allow selecting any unpushed order
  // to calculate combined route tonnage, and bulk-push completed ones cleanly
  const selectableOrders = wsSettings.enableWeightTracking
    ? orders.filter((o) => !o.pushedAt)
    : completedUnpushedOrders;

  const selectedCompletedIds = selectedIds.filter((id) =>
    completedUnpushedOrders.some((o) => o.id === id),
  );

  const handleSelectAllSelectable = () => {
    const ids = selectableOrders.map((o) => o.id);
    if (selectedIds.length === ids.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(ids);
    }
  };

  const handleBulkPush = () => {
    if (selectedCompletedIds.length === 0) {
      toast.info("Mark selected drafts as Completed before pushing to Dealuz.");
      return;
    }
    toast.promise(bulkPushMutation.mutateAsync(selectedCompletedIds), {
      loading: t("dashboard.pushingOrders"),
    });
  };

  const canPush =
    user?.role === "STOCK_OWNER" ||
    user?.role === "STOCK_MANAGER" ||
    user?.role === "ADMIN";

  const statusBadge = (isPushed: boolean, isCompleted: boolean) => {
    if (isPushed)
      return {
        variant: "outline" as const,
        className:
          "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20",
      };
    if (isCompleted)
      return {
        variant: "outline" as const,
        className:
          "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20",
      };
    return {
      variant: "outline" as const,
      className:
        "bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/20",
    };
  };

  const metricGridCols = wsSettings.enableTransportFees
    ? "grid-cols-1 sm:grid-cols-3"
    : "grid-cols-1 sm:grid-cols-2";

  return (
    <AppLayout>
      <div className="space-y-5">
        {/* Offline Pending Drafts Sync Banner */}
        {offlineDrafts.length > 0 && (
          <Card className="rounded-md ring-0 border border-amber-500/40 bg-amber-500/10 py-0">
            <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <WifiOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-extrabold text-foreground">
                    {offlineDrafts.length} Offline Order(s) Waiting to Sync
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Saved locally while offline. Tap Sync Now when connected.
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={handleSyncOfflineDrafts}
                disabled={isSyncingOffline}
              >
                {isSyncingOffline ? (
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                )}
                Sync Now
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Top metrics bar — Minimal Dynamic UI: Transport card ONLY shown if enabled! */}
        <div className={`grid ${metricGridCols} gap-4`}>
          <Card className="hover:shadow-md hover:border-primary/20 transition-all duration-300 rounded-md ring-0 border border-border py-0">
            <CardContent className="p-5 flex items-center justify-between px-5">
              <div className="space-y-1">
                <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                  {t("dashboard.todayOrders")}
                </span>
                <span className="text-2xl font-extrabold tracking-tight">
                  {isLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin text-primary" />
                  ) : (
                    metrics.orderCount
                  )}
                </span>
              </div>
              <div className="w-10 h-10 bg-primary/10 rounded-md flex items-center justify-center text-primary">
                <Layers className="w-5 h-5 stroke-[2]" />
              </div>
            </CardContent>
          </Card>

          <Card className="hover:shadow-md transition-all duration-300 rounded-md ring-0 border border-border py-0">
            <CardContent className="p-5 flex items-center justify-between px-5">
              <div className="space-y-1">
                <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                  {t("dashboard.totalRevenue")}
                </span>
                <span className="text-2xl font-extrabold tracking-tight text-foreground tabular-nums">
                  {isLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin text-primary" />
                  ) : (
                    formatMoney(metrics.totalRevenue, wsSettings.currency)
                  )}
                </span>
              </div>
              <div className="w-10 h-10 bg-emerald-500/10 rounded-md flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                <TrendingUp className="w-5 h-5 stroke-[2]" />
              </div>
            </CardContent>
          </Card>

          {wsSettings.enableTransportFees && (
            <Card className="hover:shadow-md transition-all duration-300 rounded-md ring-0 border border-border py-0">
              <CardContent className="p-5 flex items-center justify-between px-5">
                <div className="space-y-1">
                  <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
                    {t("dashboard.totalTransport")}
                  </span>
                  <span className="text-2xl font-extrabold tracking-tight text-foreground tabular-nums">
                    {isLoading ? (
                      <Loader2 className="w-5 h-5 animate-spin text-primary" />
                    ) : (
                      formatMoney(metrics.totalTransport, wsSettings.currency)
                    )}
                  </span>
                </div>
                <div className="w-10 h-10 bg-blue-500/10 rounded-md flex items-center justify-center text-blue-600 dark:text-blue-400">
                  <Truck className="w-5 h-5 stroke-[2]" />
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Filters and CTA */}
        <Card className="rounded-md ring-0 border border-border py-0">
          <CardContent className="p-5 space-y-4 px-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <h2 className="text-lg font-extrabold flex items-center gap-2">
                <span>{t("dashboard.title")}</span>
                <Badge variant="outline" className="text-xs font-bold">
                  {orders.length}
                </Badge>
              </h2>

              <Link
                href="/orders/new"
                className={
                  buttonVariants({
                    size: "sm",
                    variant: "default",
                  }) + " w-full sm:w-auto flex items-center gap-1.5"
                }
              >
                <Plus className="w-4 h-4" />
                <span>{t("dashboard.newOrderBtn")}</span>
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
              <div className="md:col-span-6 lg:col-span-4 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none z-10" />
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("dashboard.searchPlaceholder")}
                  className="pl-9 h-9"
                />
              </div>

              <div className="md:col-span-6 lg:col-span-5 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1 w-full">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none z-10" />
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="pl-9 h-9 font-bold cursor-pointer"
                  />
                </div>
                <span className="text-muted-foreground text-xs font-bold text-center self-center sm:self-auto">
                  to
                </span>
                <div className="relative flex-1 w-full">
                  <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none z-10" />
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="pl-9 h-9 font-bold cursor-pointer"
                  />
                </div>
              </div>

              <div className="md:col-span-12 lg:col-span-3">
                <Tabs
                  value={status || "_all"}
                  onValueChange={(v) => setStatus(v === "_all" ? "" : (v as any))}
                >
                  <TabsList className="w-full h-9">
                    <TabsTrigger value="_all" className="flex-1 text-xs">
                      {t("dashboard.filterAll")}
                    </TabsTrigger>
                    <TabsTrigger value="DRAFT" className="flex-1 text-xs">
                      {t("dashboard.filterDraft")}
                    </TabsTrigger>
                    <TabsTrigger value="COMPLETED" className="flex-1 text-xs">
                      {t("dashboard.filterCompleted")}
                    </TabsTrigger>
                    <TabsTrigger value="PUSHED" className="flex-1 text-xs">
                      {t("dashboard.filterPushed")}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Bulk Select + Combined Multi-Order Truckload Calculator */}
        {selectableOrders.length > 0 && canPush && (
          <Card className="rounded-md ring-0 border border-primary/20 bg-primary/5 py-0">
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Checkbox
                    checked={
                      selectedIds.length > 0 &&
                      selectedIds.length === selectableOrders.length
                    }
                    onCheckedChange={handleSelectAllSelectable}
                  />
                  <span className="text-sm font-bold text-foreground">
                    {selectedIds.length > 0
                      ? `Selected ${selectedIds.length} order(s)`
                      : wsSettings.enableWeightTracking
                        ? "Select orders to calculate combined truckload or bulk push"
                        : "Select completed orders to bulk push to Dealuz"}
                  </span>
                </div>

                {selectedCompletedIds.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleBulkPush}
                    disabled={bulkPushMutation.isPending}
                    className="w-full sm:w-auto"
                  >
                    {bulkPushMutation.isPending ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    <span>
                      {t("dashboard.pushSelected")} ({selectedCompletedIds.length})
                    </span>
                  </Button>
                )}
              </div>

              {/* Combined Tonnage Bar ONLY when enableWeightTracking === true and >= 1 order checked */}
              {wsSettings.enableWeightTracking && selectedIds.length > 0 && (
                <TruckLoadBar
                  title={`Combined Load (${selectedIds.length} orders)`}
                  totalWeightKg={selectedOrdersCombinedWeightKg}
                  presetsKg={wsSettings.truckCapacityPresetsKg}
                  selectedCapacityKg={selectedTruckKg}
                  onSelectCapacityKg={setSelectedTruckKg}
                  compact
                />
              )}
            </CardContent>
          </Card>
        )}

        {/* Loading / Error / Empty / Orders Grid */}
        {isLoading ? (
          <Card className="rounded-md ring-0 border border-border py-0">
            <CardContent className="h-64 flex flex-col items-center justify-center gap-3 px-5">
              <Loader2 className="w-7 h-7 animate-spin text-primary" />
              <span className="text-xs text-muted-foreground font-bold">
                {t("common.loading")}
              </span>
            </CardContent>
          </Card>
        ) : isError ? (
          <Card className="rounded-md ring-0 border border-border py-0">
            <CardContent className="h-64 flex flex-col items-center justify-center gap-3 text-center p-6 px-5">
              <AlertCircle className="w-10 h-10 text-destructive mb-1 stroke-[1.5]" />
              <h3 className="font-extrabold text-foreground text-sm">
                {t("errors.generic")}
              </h3>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            </CardContent>
          </Card>
        ) : orders.length === 0 ? (
          <Card className="rounded-md ring-0 border border-border py-0">
            <CardContent className="h-64 flex flex-col items-center justify-center text-center p-8 px-5">
              <Sparkles className="w-10 h-10 text-primary mb-2 stroke-[1.5]" />
              <h3 className="font-extrabold text-base mb-1">
                {t("dashboard.emptyTitle")}
              </h3>
              <p className="text-muted-foreground text-xs font-bold max-w-xs">
                {t("dashboard.emptyDesc")}
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {orders.map((order) => {
              const itemsCount = order.items?.length || 0;
              const formattedDate = dayjs(order.createdAt).format("hh:mm A");
              const isPushed = Boolean(order.pushedAt);
              const isCompleted = order.status === "COMPLETED" && !isPushed;
              const canSelectCard =
                canPush &&
                !isPushed &&
                (wsSettings.enableWeightTracking || isCompleted);
              const { variant: badgeVariant, className: badgeClassName } =
                statusBadge(isPushed, isCompleted);
              const orderWeightKg = Number(order.totalWeightKg) || 0;
              const orderTransport = Number(order.transportTotal) || 0;

              return (
                <Card
                  key={order.id}
                  className={`rounded-md ring-0 border transition-all duration-300 flex flex-col justify-between relative overflow-hidden py-0 hover:shadow-md ${
                    selectedIds.includes(order.id)
                      ? "border-primary ring-1 ring-primary/25"
                      : "border-border hover:border-primary/25"
                  }`}
                >
                  <CardContent className="p-5 space-y-3 px-5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex items-center gap-2 min-w-0">
                        {canSelectCard && (
                          <Checkbox
                            checked={selectedIds.includes(order.id)}
                            onCheckedChange={() => handleSelectOrder(order.id)}
                          />
                        )}
                        <div className="min-w-0">
                          <h3 className="font-bold text-base leading-tight text-foreground truncate">
                            {order.title}
                          </h3>
                          <span className="text-xs text-muted-foreground font-bold flex flex-wrap items-center gap-1.5 mt-1">
                            <Clock className="w-3.5 h-3.5" />
                            <span>
                              {formattedDate} •{" "}
                              {t("dashboard.itemCount", { count: itemsCount })}
                            </span>
                            {wsSettings.enableWeightTracking &&
                              orderWeightKg > 0 && (
                                <span className="inline-flex items-center gap-1 text-foreground">
                                  • <Scale className="w-3 h-3" />{" "}
                                  {formatWeightCompact(orderWeightKg)}
                                </span>
                              )}
                          </span>
                        </div>
                      </div>

                      <Badge
                        variant={badgeVariant}
                        className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${badgeClassName}`}
                      >
                        {t(
                          `order.status.${isPushed ? "PUSHED" : order.status}`,
                        )}
                      </Badge>
                    </div>

                    <div className="bg-muted rounded-md p-3.5 border border-border space-y-1.5">
                      {order.items.slice(0, 3).map((item) => (
                        <div
                          key={item.id}
                          className="flex justify-between text-xs font-bold"
                        >
                          <span className="text-muted-foreground truncate max-w-[200px]">
                            {item.product.name}
                          </span>
                          <span className="text-foreground tabular-nums">
                            {Number(item.quantity)} {item.uom.symbol}
                          </span>
                        </div>
                      ))}
                      {itemsCount > 3 && (
                        <div className="text-[10px] font-bold text-primary pl-1.5">
                          + {itemsCount - 3} more items...
                        </div>
                      )}
                    </div>
                  </CardContent>

                  <CardContent className="border-t border-border pt-3 pb-4 px-5 flex items-center justify-between gap-2">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[10px] font-bold text-muted-foreground leading-none tabular-nums">
                        {t("order.subtotal")}:{" "}
                        {formatMoney(order.subtotal, wsSettings.currency)}
                      </span>
                      {wsSettings.enableTransportFees && orderTransport > 0 && (
                        <span className="text-[10px] font-bold text-blue-600 dark:text-blue-400 leading-none tabular-nums">
                          {t("order.transportTotal")}: +
                          {formatMoney(orderTransport, wsSettings.currency)}
                        </span>
                      )}
                      <span className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground block leading-none mt-1">
                        {t("order.grandTotal")}
                      </span>
                      <span className="font-extrabold text-sm sm:text-base leading-none tracking-tight tabular-nums">
                        {formatMoney(order.totalAmount, wsSettings.currency)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {isPushed ? (
                        <Link
                          href={`/orders/${order.id}`}
                          className={
                            buttonVariants({
                              variant: "outline",
                              size: "sm",
                            }) + " flex items-center gap-1"
                          }
                        >
                          <span>View</span>
                          <ArrowRight className="w-3 h-3" />
                        </Link>
                      ) : (
                        <>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() =>
                              setDeleteTarget({ id: order.id, name: order.title })
                            }
                            disabled={deleteMutation.isPending}
                            title={t("order.deleteOrder")}
                            aria-label={t("order.deleteOrder") || "Delete order"}
                            className="hover:bg-destructive/10 hover:text-destructive hover:border-destructive/20"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>

                          <Link
                            href={`/orders/${order.id}`}
                            title={t("common.edit")}
                            aria-label={t("common.edit") || "Edit order"}
                            className={
                              buttonVariants({
                                variant: "outline",
                                size: "icon",
                              }) +
                              " text-primary hover:bg-primary/10 hover:text-primary hover:border-primary/20"
                            }
                          >
                            <FileEdit className="w-3.5 h-3.5" />
                          </Link>

                          {isCompleted && canPush && (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => pushMutation.mutate(order.id)}
                              disabled={pushMutation.isPending}
                              className="flex items-center gap-1"
                            >
                              {pushMutation.isPending ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              <span>Push</span>
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
      >
        <DialogContent showCloseButton={false} className="sm:max-w-sm">
          <DialogHeader>
            <div className="flex items-center gap-2 text-destructive">
              <AlertCircle className="w-5 h-5" />
              <DialogTitle className="text-sm font-extrabold uppercase tracking-wider text-destructive">
                Delete Order
              </DialogTitle>
            </div>
            <DialogDescription>
              Are you sure you want to delete this order? This action is
              permanent and cannot be undone.
            </DialogDescription>
          </DialogHeader>

          {deleteTarget && (
            <div className="bg-muted border border-border rounded-md px-3.5 py-3 text-xs font-extrabold text-foreground truncate">
              {deleteTarget.name}
            </div>
          )}

          <DialogFooter className="flex-row justify-end gap-2 border-t-0 bg-transparent p-0 -mx-0 -mb-0 rounded-none">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                if (deleteTarget) {
                  deleteMutation.mutate(deleteTarget.id);
                  setDeleteTarget(null);
                }
              }}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>Delete</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}
