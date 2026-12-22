"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Printer,
  MessageCircle,
  MessageSquare,
  Copy,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import {
  buildOrderShareSummary,
  buildSmsUrl,
  buildWhatsAppUrl,
  formatMoney,
  formatWeightCompact,
} from "@/lib/quick-order-v2";

export interface ReceiptOrderData {
  title: string;
  customerPhone?: string | null;
  stockName?: string;
  businessName: string;
  currency: string;
  country: string;
  createdAt?: string;
  status?: string;
  notes?: string | null;
  subtotal: number;
  transportTotal: number;
  totalWeightKg: number;
  grandTotal: number;
  showTransport: boolean;
  showWeight: boolean;
  items: Array<{
    name: string;
    quantity: number;
    uomSymbol: string;
    unitPrice: number;
    weightKg?: number;
  }>;
}

interface OrderReceiptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  receipt: ReceiptOrderData;
}

export function OrderReceiptDialog({
  open,
  onOpenChange,
  receipt,
}: OrderReceiptDialogProps) {
  const [copied, setCopied] = React.useState(false);

  const shareText = React.useMemo(
    () =>
      buildOrderShareSummary({
        businessName: receipt.businessName,
        customerTitle: receipt.title,
        currency: receipt.currency,
        items: receipt.items,
        subtotal: receipt.subtotal,
        transportTotal: receipt.transportTotal,
        totalWeightKg: receipt.totalWeightKg,
        grandTotal: receipt.grandTotal,
        showTransport: receipt.showTransport,
        showWeight: receipt.showWeight,
        notes: receipt.notes,
      }),
    [receipt],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopied(true);
      toast.success("Order summary copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  };

  const handleWhatsApp = () => {
    const url = buildWhatsAppUrl(shareText, receipt.customerPhone, receipt.country);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleSms = () => {
    const url = buildSmsUrl(shareText, receipt.customerPhone);
    window.location.href = url;
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Order Receipt &amp; Share</DialogTitle>
          <DialogDescription>
            Safe print or 1-tap share via WhatsApp, SMS, or Copy.
          </DialogDescription>
        </DialogHeader>

        {/* Safe React receipt preview (zero document.write XSS) */}
        <div
          id="quick-order-printable-receipt"
          className="rounded-lg border bg-card p-4 space-y-3 text-xs sm:text-sm"
        >
          <div className="text-center space-y-0.5">
            <p className="font-extrabold text-base tracking-tight">
              {receipt.businessName}
            </p>
            {receipt.stockName && (
              <p className="text-xs text-muted-foreground">{receipt.stockName}</p>
            )}
            <p className="text-[11px] text-muted-foreground">
              {receipt.createdAt
                ? new Date(receipt.createdAt).toLocaleString()
                : new Date().toLocaleString()}
            </p>
          </div>

          <Separator />

          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Customer</span>
            <span className="font-bold">{receipt.title}</span>
          </div>

          <Separator />

          <div className="space-y-2">
            {receipt.items.map((item, idx) => (
              <div key={idx} className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{item.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {item.quantity} {item.uomSymbol} ×{" "}
                    {formatMoney(item.unitPrice, receipt.currency)}
                    {receipt.showWeight && item.weightKg && item.weightKg > 0
                      ? ` · ${formatWeightCompact(item.weightKg)}`
                      : ""}
                  </p>
                </div>
                <span className="font-bold tabular-nums shrink-0">
                  {formatMoney(item.quantity * item.unitPrice, receipt.currency)}
                </span>
              </div>
            ))}
          </div>

          <Separator />

          <div className="space-y-1 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Goods Subtotal</span>
              <span className="font-semibold tabular-nums">
                {formatMoney(receipt.subtotal, receipt.currency)}
              </span>
            </div>

            {receipt.showTransport && receipt.transportTotal > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Transport</span>
                <span className="font-semibold tabular-nums">
                  {formatMoney(receipt.transportTotal, receipt.currency)}
                </span>
              </div>
            )}

            {receipt.showWeight && receipt.totalWeightKg > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Weight</span>
                <span className="font-semibold tabular-nums">
                  {formatWeightCompact(receipt.totalWeightKg)}
                </span>
              </div>
            )}

            <Separator className="my-1.5" />

            <div className="flex justify-between text-sm font-extrabold">
              <span>Grand Total</span>
              <span className="tabular-nums">
                {formatMoney(receipt.grandTotal, receipt.currency)}
              </span>
            </div>
          </div>

          {receipt.notes?.trim() && (
            <>
              <Separator />
              <p className="text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">Note: </span>
                {receipt.notes.trim()}
              </p>
            </>
          )}
        </div>

        {/* Share & Print Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="default"
            onClick={handleWhatsApp}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <MessageCircle className="w-4 h-4 mr-1.5" />
            WhatsApp
          </Button>
          <Button type="button" variant="outline" onClick={handleSms}>
            <MessageSquare className="w-4 h-4 mr-1.5" />
            SMS
          </Button>
          <Button type="button" variant="outline" onClick={handleCopy}>
            {copied ? (
              <Check className="w-4 h-4 mr-1.5 text-emerald-600" />
            ) : (
              <Copy className="w-4 h-4 mr-1.5" />
            )}
            {copied ? "Copied" : "Copy Text"}
          </Button>
          <Button type="button" variant="outline" onClick={handlePrint}>
            <Printer className="w-4 h-4 mr-1.5" />
            Print / PDF
          </Button>
        </div>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  );
}
