"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

import { AppLayout } from "@/components/AppLayout";
import { OrderComposer } from "@/components/OrderComposer";
import { quickOrderService } from "@/services/quick-order.service";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default function OrderDetailPage() {
  const t = useTranslations();
  const params = useParams();
  const orderId = params.id as string;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["quickOrder", orderId],
    queryFn: () => quickOrderService.getQuickOrderById(orderId),
    enabled: Boolean(orderId),
  });

  const order = data?.data;

  return (
    <AppLayout>
      {isLoading ? (
        <div className="h-72 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-7 h-7 animate-spin text-primary" />
          <span className="text-xs font-bold text-muted-foreground">
            {t("common.loading")}
          </span>
        </div>
      ) : isError || !order ? (
        <Card className="rounded-lg ring-0 border border-border max-w-md mx-auto mt-10">
          <CardContent className="p-8 flex flex-col items-center text-center gap-3">
            <AlertCircle className="w-10 h-10 text-destructive stroke-[1.5]" />
            <h2 className="font-extrabold text-base">{t("errors.notFound")}</h2>
            <Link
              href="/dashboard"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              {t("common.back")}
            </Link>
          </CardContent>
        </Card>
      ) : (
        <OrderComposer key={order.id + order.updatedAt} existingOrder={order} />
      )}
    </AppLayout>
  );
}
