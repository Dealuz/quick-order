import api from "@/lib/api";

export interface Product {
  id: string;
  name: string;
  description?: string;
  costPrice: number;
  sellingPrice: number | null;
  thresholdValue: number;
  stockId: string;
  status: "ENABLED" | "DISABLED";
  uomId: string;
  uom: {
    id: string;
    name: string;
    symbol: string;
  };
}

export interface ProductsResponse {
  success: boolean;
  data?: {
    products: Product[];
    pagination?: {
      page: number;
      limit: number;
      total: number;
      pages: number;
    };
  } | Product[];
  message?: string;
}

export const productService = {
  async getProductsByStock(stockId: string, search?: string): Promise<Product[]> {
    const params = new URLSearchParams();
    if (stockId && stockId !== "all") {
      params.append("stockId", stockId);
    }
    if (search) {
      params.append("search", search);
      params.append("name", search);
    }
    // Bounded server-side search page size instead of fetching 1000 rows per keystroke
    params.append("limit", "25");
    params.append("status", "ENABLED");

    const response = await api.get(`/products?${params.toString()}`);
    const resData = response.data;

    if (resData.success && resData.data) {
      if (Array.isArray(resData.data)) {
        return resData.data;
      }
      if (typeof resData.data === "object" && "products" in resData.data) {
        return resData.data.products;
      }
    }
    return [];
  },

  async getProductById(id: string): Promise<Product | null> {
    const response = await api.get(`/products/${id}`);
    const resData = response.data;
    if (resData?.success && resData?.data) {
      return resData.data as Product;
    }
    if (resData && typeof resData === "object" && "id" in resData) {
      return resData as Product;
    }
    return null;
  },
};
