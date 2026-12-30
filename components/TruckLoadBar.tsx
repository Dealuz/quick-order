"use client";

import * as React from "react";
import { Truck, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  computeTruckLoad,
  formatWeightCompact,
} from "@/lib/quick-order-v2";
import { cn } from "@/lib/utils";

interface TruckLoadBarProps {
  totalWeightKg: number;
  presetsKg: number[];
  selectedCapacityKg: number;
  onSelectCapacityKg: (kg: number) => void;
  title?: string;
  compact?: boolean;
}

export function TruckLoadBar({
  totalWeightKg,
  presetsKg,
  selectedCapacityKg,
  onSelectCapacityKg,
  title = "Truck Load",
  compact = false,
}: TruckLoadBarProps) {
  const safePresets =
    presetsKg.length > 0 ? presetsKg : [3000, 7000, 10000, 20000, 30000];
  const effectiveCap = safePresets.includes(selectedCapacityKg)
    ? selectedCapacityKg
    : safePresets[Math.min(2, safePresets.length - 1)];

  const metrics = computeTruckLoad(totalWeightKg, effectiveCap);
  const clampedWidth = Math.min(100, Math.max(0, metrics.percent));

  const barColor =
    metrics.level === "OVERLOADED"
      ? "bg-destructive"
      : metrics.level === "WARNING"
        ? "bg-amber-500"
        : "bg-emerald-600";

  const statusBadgeClass =
    metrics.level === "OVERLOADED"
      ? "bg-destructive/15 text-destructive border-destructive/30"
      : metrics.level === "WARNING"
        ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30";

  return (
    <div
      className={cn(
        "rounded-lg border bg-muted/40 space-y-2.5",
        compact ? "p-3" : "p-3.5",
        metrics.level === "OVERLOADED" && "border-destructive/40 bg-destructive/5",
        metrics.level === "WARNING" && "border-amber-500/40 bg-amber-500/5",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Truck
            className={cn(
              "w-4 h-4 shrink-0",
              metrics.level === "OVERLOADED"
                ? "text-destructive"
                : metrics.level === "WARNING"
                  ? "text-amber-600"
                  : "text-emerald-600",
            )}
          />
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {title}
          </span>
          <span className="text-xs sm:text-sm font-extrabold tabular-nums">
            {metrics.totalTons}T / {metrics.capacityTons}T ({metrics.percent}%)
          </span>
        </div>

        <Badge variant="outline" className={cn("text-[11px] font-bold gap-1", statusBadgeClass)}>
          {metrics.level === "OVERLOADED" ? (
            <>
              <AlertTriangle className="w-3 h-3" />
              Over by {formatWeightCompact(metrics.overByKg)}
            </>
          ) : metrics.level === "WARNING" ? (
            <>
              <AlertTriangle className="w-3 h-3" />
              Near capacity
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3 h-3" />
              {formatWeightCompact(metrics.remainingKg)} free
            </>
          )}
        </Badge>
      </div>

      {/* Progress Track */}
      <div className="h-2.5 w-full rounded-full bg-secondary overflow-hidden">
        <div
          className={cn("h-full rounded-full transition-all duration-300", barColor)}
          style={{ width: `${clampedWidth}%` }}
        />
      </div>

      {/* Truck Capacity Preset Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {safePresets.map((kg) => {
          const tonsLabel = `${(kg / 1000).toFixed(kg % 1000 === 0 ? 0 : 1)}T`;
          const isActive = kg === effectiveCap;
          return (
            <Button
              key={kg}
              type="button"
              size="xs"
              variant={isActive ? "default" : "outline"}
              onClick={() => onSelectCapacityKg(kg)}
              className="h-6 px-2 text-[11px] font-bold tabular-nums"
            >
              {tonsLabel}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
