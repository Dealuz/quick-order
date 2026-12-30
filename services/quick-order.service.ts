import api from "@/lib/api";
import type {
  QuickOrderSearchProduct,
  TransportPricingMode,
} from "@/lib/quick-order-v2";

export interface QuickOrderItemDto {
  productId: string;
  quantity: number;
  unitPrice: number;
  transportPrice?: number;
  uomId: string;
  notes?: string;
}

export interface CreateQuickOrderDto {
  title: string;
  customerId?: string | null;
  stockId: string;
  status: "DRAFT" | "COMPLETED";
  notes?: string;
  transportPricingMode?: TransportPricingMode;
  transportRatePerTon?: number;
  transportTotalOverride?: number;
  items: QuickOrderItemDto[];
}

export interface UpdateQuickOrderDto {
  title?: string;
  customerId?: string | null;
  status?: "DRAFT" | "COMPLETED";
  notes?: string;
  transportPricingMode?: TransportPricingMode;
  transportRatePerTon?: number;
  transportTotalOverride?: number;
  items?: QuickOrderItemDto[];
}

export interface CreditLimitWarning {
  customerId: string;
  customerName: string;
  creditLimit: number;
  currentBalance: number;
  orderAmount: number;
  projectedBalance: number;
  exceededBy: number;
}

export interface QuickOrder {
  id: string;
  title: string;
  customerId?: string | null;
  customer?: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
    tinNumber?: string | null;
    creditLimit?: number | string | null;
  } | null;
  stockId: string;
  createdById: string;
  status: "DRAFT" | "COMPLETED" | "PUSHED";
  notes?: string | null;
  transportPricingMode?: TransportPricingMode | null;
  transportRatePerTon?: number | string | null;
  transportTotal: number | string;
  totalWeightKg?: number | string;
  subtotal: number | string;
  totalAmount: number | string;
  pushedAt?: string | null;
  pushedById?: string | null;
  purchaseOrderId?: string | null;
  purchaseOrderDetails?: {
    id?: string;
    orderNumber?: string;
    status: "PENDING" | "COMPLETED" | "CANCELLED";
    items: {
      productId: string;
      quantitySold: number;
      returnedQuantity: number;
    }[];
  } | null;
  createdAt: string;
  updatedAt: string;
  createdBy: {
    fullName: string;
  };
  pushedBy?: {
    fullName: string;
  } | null;
  stock: {
    id?: string;
    name: string;
    streetAddress?: string;
  };
  items: {
    id: string;
    quickOrderId: string;
    productId: string;
    quantity: number | string;
    unitPrice: number | string;
    transportPrice: number | string;
    weightKg?: number | string;
    uomId: string;
    notes?: string | null;
    product: {
      id?: string;
      name: string;
      sku?: string | null;
      barcode?: string | null;
      sellingPrice?: number | string | null;
      unitWeightKg?: number | string | null;
      uomId?: string;
      stockId: string;
    };
    uom: {
      id?: string;
      name?: string;
      symbol: string;
    };
  }[];
}

export interface QuickOrderFilters {
  status?: "DRAFT" | "COMPLETED" | "PUSHED" | "";
  startDate?: string;
  endDate?: string;
  stockId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export const quickOrderService = {
  async searchProducts(
    stockId: string,
    q?: string,
    limit = 25,
  ): Promise<QuickOrderSearchProduct[]> {
    const params: Record<string, string | number> = { stockId, limit };
    if (q && q.trim()) params.q = q.trim();
    const response = await api.get("/quick-orders/products/search", { params });
    const products = response.data?.data?.products;
    return Array.isArray(products) ? products : [];
  },

  async getQuickOrders(filters: QuickOrderFilters = {}): Promise<{
    success: boolean;
    data: {
      quickOrders: QuickOrder[];
      pagination: {
        page: number;
        limit: number;
        total: number;
        pages: number;
      };
    };
  }> {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") {
        params.append(key, String(value));
      }
    });

    const response = await api.get(`/quick-orders?${params.toString()}`);
    if (
      response.data?.data &&
      response.data.data.orders &&
      !response.data.data.quickOrders
    ) {
      response.data.data.quickOrders = response.data.data.orders;
    }
    return response.data;
  },

  async getQuickOrderById(
    id: string,
  ): Promise<{ success: boolean; data: QuickOrder }> {
    const response = await api.get(`/quick-orders/${id}`);
    return response.data;
  },

  async createQuickOrder(
    dto: CreateQuickOrderDto,
  ): Promise<{ success: boolean; data: QuickOrder; message?: string }> {
    const response = await api.post("/quick-orders", dto);
    return response.data;
  },

  async updateQuickOrder(
    id: string,
    dto: UpdateQuickOrderDto,
  ): Promise<{ success: boolean; data: QuickOrder; message?: string }> {
    const response = await api.put(`/quick-orders/${id}`, dto);
    return response.data;
  },

  async deleteQuickOrder(id: string): Promise<{ success: boolean }> {
    const response = await api.delete(`/quick-orders/${id}`);
    return response.data;
  },

  async pushToPurchaseOrder(id: string): Promise<{
    success: boolean;
    message?: string;
    data?: {
      quickOrder?: QuickOrder;
      purchaseOrder?: { id: string; orderNumber: string };
      creditLimitWarning?: CreditLimitWarning | null;
    };
  }> {
    const response = await api.post(`/quick-orders/${id}/push`);
    return response.data;
  },

  async bulkPush(ids: string[]): Promise<{
    success: boolean;
    data: {
      results?: Array<{
        id: string;
        success: boolean;
        message?: string;
        error?: string;
        purchaseOrderNumber?: string;
        creditLimitWarning?: CreditLimitWarning | null;
      }>;
      successCount?: number;
      failCount?: number;
      pushedCount?: number;
      failedCount?: number;
      successful?: string[];
      failed?: string[];
    };
  }> {
    const response = await api.post("/quick-orders/push-bulk", { ids });
    return response.data;
  },

  async getTransportPrice(
    productId: string,
    stockId: string,
  ): Promise<{ success: boolean; data: { price: number | null } }> {
    const response = await api.get(`/quick-orders/transport-prices/${productId}`, {
      params: { stockId },
    });
    return response.data;
  },

  async getStockAvailability(
    productId: string,
    stockId: string,
  ): Promise<{
    success: boolean;
    data: {
      availableQuantity: number;
      physicalQuantity?: number;
      reservedQuantity?: number;
      unitWeightKg?: number | null;
    };
  }> {
    const response = await api.get(
      `/quick-orders/stock-availability/${productId}`,
      {
        params: { stockId },
      },
    );
    return response.data;
  },
};
