export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface ReceiptItemInput {
  productName: string;
  quantity: number | string;
  uomSymbol: string;
  lineTotal: number;
}

export interface ReceiptDocumentInput {
  docTitle: string;
  customerTitle: string;
  formattedDate: string;
  items: ReceiptItemInput[];
  subtotal: number;
  transportTotal: number;
  totalAmount: number;
}

export function buildReceiptHtml(input: ReceiptDocumentInput): string {
  const safeDocTitle = escapeHtml(input.docTitle);
  const safeCustomerTitle = escapeHtml(input.customerTitle);
  const safeDate = escapeHtml(input.formattedDate);

  const itemsHtml = input.items
    .map(
      (item) => `
      <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px;">
        <td style="padding: 6px 4px; text-align: left; font-weight: 500;">${escapeHtml(item.productName)}</td>
        <td style="padding: 6px 4px; text-align: center;">${escapeHtml(item.quantity)} ${escapeHtml(item.uomSymbol)}</td>
        <td style="padding: 6px 4px; text-align: right; font-weight: bold;">${Number(item.lineTotal).toLocaleString()} RWF</td>
      </tr>
    `,
    )
    .join("");

  return `
      <html>
        <head>
          <title>${safeDocTitle}</title>
          <style>
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            }
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
              color: #1e293b;
              margin: 0;
              padding: 20px;
              line-height: 1.4;
            }
            .header {
              border-bottom: 2px solid #0f172a;
              padding-bottom: 12px;
              margin-bottom: 15px;
            }
            .brand {
              font-size: 20px;
              font-weight: 900;
              text-transform: uppercase;
              letter-spacing: 1px;
              color: #0f172a;
            }
            .title-info {
              display: flex;
              justify-content: space-between;
              align-items: flex-end;
              margin-top: 8px;
            }
            .customer { font-size: 13px; font-weight: 700; }
            .date { font-size: 11px; color: #64748b; font-weight: 500; }
            .order-table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
            .order-table th {
              background-color: #f8fafc;
              border-bottom: 2px solid #cbd5e1;
              color: #475569;
              font-size: 10px;
              font-weight: 800;
              text-transform: uppercase;
              padding: 6px 4px;
              letter-spacing: 0.5px;
            }
            .totals-container {
              display: flex;
              justify-content: flex-end;
              margin-top: 15px;
              border-top: 2px solid #cbd5e1;
              padding-top: 10px;
            }
            .totals-table { width: 250px; font-size: 12px; border-collapse: collapse; }
            .totals-table td { padding: 4px 0; }
            .totals-table tr.grand-total {
              font-size: 14px;
              font-weight: 900;
              border-top: 1px solid #0f172a;
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div class="brand">DEALUZ POS</div>
            <div class="title-info">
              <div class="customer">Customer: ${safeCustomerTitle}</div>
              <div class="date">Date: ${safeDate}</div>
            </div>
          </div>
          <table class="order-table">
            <thead>
              <tr>
                <th style="text-align: left; width: 60%;">Product Name</th>
                <th style="text-align: center; width: 20%;">Qty</th>
                <th style="text-align: right; width: 20%;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>
          <div class="totals-container">
            <table class="totals-table">
              <tr>
                <td style="color: #64748b;">Subtotal:</td>
                <td style="text-align: right; font-weight: bold;">${Number(input.subtotal).toLocaleString()} RWF</td>
              </tr>
              ${
                input.transportTotal > 0
                  ? `
              <tr>
                <td style="color: #64748b;">Transport Total:</td>
                <td style="text-align: right; font-weight: bold; color: #3b82f6;">+${Number(input.transportTotal).toLocaleString()} RWF</td>
              </tr>
              `
                  : ""
              }
              <tr class="grand-total">
                <td style="padding-top: 8px;">Grand Total:</td>
                <td style="text-align: right; padding-top: 8px; color: #0f172a;">${Number(input.totalAmount).toLocaleString()} RWF</td>
              </tr>
            </table>
          </div>
          <script>
            window.onload = function() {
              window.print();
              setTimeout(function() { window.close(); }, 500);
            };
          </script>
        </body>
      </html>
    `;
}
