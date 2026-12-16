import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { escapeHtml, buildReceiptHtml } from "./receipt-html";

describe("quick-order receipt HTML XSS protection", () => {
  it("escapes all dangerous HTML characters", () => {
    assert.equal(
      escapeHtml(`<script>alert("xss")</script> & 'test'`),
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;",
    );
  });

  it("escapes order title, doc title, and item product names in built receipt HTML", () => {
    const html = buildReceiptHtml({
      docTitle: `Receipt <img src=x onerror=alert(1)>`,
      customerTitle: `<script>window.pwned=1</script> Kigali Buyer`,
      formattedDate: `2026-12-16`,
      items: [
        {
          productName: `<svg/onload=alert(2)> Cement 50kg`,
          quantity: 10,
          uomSymbol: `<b>bag</b>`,
          lineTotal: 150000,
        },
      ],
      subtotal: 150000,
      transportTotal: 5000,
      totalAmount: 155000,
    });

    assert.ok(!html.includes("<script>window.pwned=1</script>"));
    assert.ok(!html.includes("<img src=x onerror=alert(1)>"));
    assert.ok(!html.includes("<svg/onload=alert(2)>"));
    assert.ok(!html.includes("<b>bag</b>"));
    assert.ok(html.includes("&lt;script&gt;window.pwned=1&lt;/script&gt;"));
    assert.ok(html.includes("&lt;svg/onload=alert(2)&gt; Cement 50kg"));
    assert.ok(html.includes("155,000 RWF"));
  });
});
