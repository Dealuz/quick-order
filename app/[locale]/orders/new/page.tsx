"use client";

import * as React from "react";
import { AppLayout } from "@/components/AppLayout";
import { OrderComposer } from "@/components/OrderComposer";

export default function NewOrderPage() {
  return (
    <AppLayout>
      <OrderComposer />
    </AppLayout>
  );
}
