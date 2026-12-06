/* The printed tax invoice.

   This is a rebuild of the document SHGS already sends out, measured off one of
   their own PDFs: 180mm of content on A4, the palm at the top left, a 2pt rule
   under the letterhead, the meta block on a 180px label column, the goods table
   with Qty centred and Unit/Price right-aligned, the totals stack starting at
   431px, and the driver disclaimer with the signature line pinned to the foot of
   the page. Customers recognise this layout, so it is reproduced rather than
   reinterpreted.

   It renders into a hidden iframe and calls print() on it, which is the same
   dialogue Ctrl+P opens — the office picks the printer, or "Save as PDF", and
   the file is named from the document title. Doing it in an iframe rather than
   with @media print rules on the app means the app's own stylesheet, dark
   theme and layout can never leak into the page that comes out. */

import { AUD, adjustmentOf, dmy, feeOf, goodsOf, type DeliveryPricing, localIso } from "../lib/domain";
import { PAYMENT_METHOD_LABEL } from "../lib/types";
import type { BusinessSettings, Customer, Order, OrderItem, PaymentSettings, Product, Suburb } from "../lib/types";
import { PALM_LOGO_PNG } from "./logo";

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const esc = (v: unknown): string =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/* Their quantities read "2", "1.5", not "2.00". */
const qty = (n: number) => String(Math.round(Number(n) * 1000) / 1000);

const scheduleText = (o: Order): string => {
  if (!o.delivery_date) return "Not scheduled";
  const d = new Date(o.delivery_date + "T00:00:00");
  const day = isNaN(d.getTime()) ? "" : " " + WEEKDAY[d.getDay()];
  const w = o.delivery_window || "";
  if (!w) return dmy(o.delivery_date) + day;
  const loose = w === "ASAP" || w === "Within the hour";
  return dmy(o.delivery_date) + day + (loose ? " — " + w : " at " + w);
};

/* One delivery's worth of an invoice: its own order row and its own lines. */
export interface InvoiceGroup {
  order: Order;
  items: OrderItem[];
}

export interface InvoiceInput {
  /* The order the sheet is headed by. For a combined split invoice that is the
     master, which carries the customer, notes and adjustment but no lines. */
  order: Order;
  items: OrderItem[];
  /* Set to put several deliveries on one sheet. Each is listed under its own
     heading in the goods table with its address and schedule in the meta block,
     and the totals are struck across the lot. */
  groups?: InvoiceGroup[];
  products: Product[];
  suburbs: Suburb[];
  customer: Customer | null | undefined;
  business: BusinessSettings | null;
  paySettings: PaymentSettings | null;
  /* Printed in place of the order number. A split order being previewed before
     it exists has no number to show, and inventing one would be worse than
     saying so. */
  numberLabel?: string;
}

export function invoiceTitle(order: Order): string {
  return `Tax Invoice - ${order.order_number}`;
}

/* One invoice per delivery. A split order prints a page each, because each
   delivery goes to its own address on its own day and gets signed for
   separately. */
export function invoiceDocument(title: string, sheets: string[]): string {
  return `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<style>${STYLE}</style></head>
<body>${sheets.join("\n")}</body></html>`;
}

export function invoiceHtml(input: InvoiceInput): string {
  return invoiceDocument(invoiceTitle(input.order), [invoiceSheet(input)]);
}

export function invoiceSheet(input: InvoiceInput): string {
  const { order, items, products, suburbs, customer, business, paySettings } = input;

  const groups: InvoiceGroup[] = input.groups?.length ? input.groups : [{ order, items }];
  const multi = groups.length > 1;
  const letterOf = (i: number) => String.fromCharCode(65 + i);

  const suburb = suburbs.find((s) => s.id === order.suburb_id);
  const contact = customer?.contacts?.find((c) => c.id === order.contact_id) || customer?.contacts?.[0];
  const isDelivery = order.method === "delivery";

  const feeFor = (o: Order) =>
    o.method === "delivery" ? feeOf(o, suburbs, paySettings as DeliveryPricing | null) : 0;
  const sum = (f: (g: InvoiceGroup) => number) => groups.reduce((t, g) => t + f(g), 0);

  const goods = Math.round(sum((g) => goodsOf(g.items)) * 100) / 100;
  /* The adjustment is a property of the order as a whole, so on a combined
     sheet it is struck once against the combined goods rather than per
     delivery — which is what the separate sheets add back up to. */
  const adjust = adjustmentOf(order, goods);
  const delivery = Math.round(sum((g) => feeFor(g.order)) * 100) / 100;
  const fuel =
    Math.round(sum((g) => (g.order.method === "delivery" ? Number(g.order.fuel_surcharge) || 0 : 0)) * 100) / 100;
  /* The subtotal is the goods after any adjustment, because that is what a
     subtotal is for: one metre of soil at $95 with five dollars off reads
     Subtotal $90.00, not $95.00 with the discount somewhere else on the page.
     The adjustment line sits above it so the arithmetic reads top to bottom. */
  const subtotal = Math.round((goods + adjust) * 100) / 100;

  /* No card surcharge any more — surcharging has been banned, so the line is
     gone and the Sale Total it existed to distinguish itself from went with
     it. Total is the subtotal plus whatever delivery cost. */
  const total = Math.round((subtotal + delivery + fuel) * 100) / 100;
  const gstOn = paySettings ? paySettings.gst_on : true;
  const gstRate = Number(paySettings?.gst_rate) || 10;
  const gst = gstOn ? Math.round((total - total / (1 + gstRate / 100)) * 100) / 100 : 0;

  const addressOf = (o: Order): string => {
    if (o.method !== "delivery") return "Pickup — collected from the yard";
    const sb = suburbs.find((x) => x.id === o.suburb_id);
    const parts = [o.street, [sb?.name, sb?.state, sb?.postcode].filter(Boolean).join(" ")].filter(Boolean);
    /* An unaddressed preview should read as unaddressed, not as a lone
       ", Australia" that looks like a rendering fault. */
    return parts.length ? parts.join(", ") + ", Australia" : "Not set";
  };

  const addressLine = addressOf(order);
  /* "Delivery (Belmont, Grovedale)" on a combined sheet, "Delivery (Belmont)"
     on a single one — the suburbs actually charged for, never repeated. */
  const deliveryWhere = [
    ...new Set(
      groups
        .filter((g) => g.order.method === "delivery")
        .map((g) => suburbs.find((x) => x.id === g.order.suburb_id)?.name)
        .filter(Boolean) as string[]
    ),
  ].join(", ");
  void suburb;
  void isDelivery;

  const itemRow = (it: OrderItem) => {
    const p = products.find((x) => x.id === it.product_id);
    const name = [p?.name || it.description || "Item", p?.unit].filter(Boolean).join(" ") + (it.backordered ? " — on backorder" : "");
    return `<tr>
        <td class="prod">${esc(name)}</td>
        <td class="qty">${esc(qty(Number(it.qty)))}</td>
        <td class="unit">${esc(AUD(Number(it.unit_price)))}</td>
        <td class="price">${esc(AUD(Number(it.line_total)))}</td>
      </tr>`;
  };

  const rows = groups
    .map((g, i) => {
      const own = g.items.map(itemRow).join("");
      if (!multi) return own;
      const sb = suburbs.find((x) => x.id === g.order.suburb_id);
      const where = g.order.method === "delivery" ? [g.order.street, sb?.name].filter(Boolean).join(", ") : "Yard collection";
      return `<tr class="group"><td colspan="4">Delivery ${letterOf(i)} — ${esc(where)} · ${esc(scheduleText(g.order))}</td></tr>${own}`;
    })
    .join("");

  const totalRow = (label: string, value: string, cls = "") =>
    `<tr class="${cls}"><th>${esc(label)}</th><td>${esc(value)}</td></tr>`;

  /* `strong` is for the lines someone reads off the page in a hurry — the
     address, the date and time, the phone — which the yard asked to stand out
     from the paperwork around them. */
  const meta = (label: string, value: string, strong = false) =>
    `<tr><th>${esc(label)}</th><td colspan="3">${strong ? `<strong>${esc(value)}</strong>` : esc(value)}</td></tr>`;

  return `<section class="sheet">
    <header>
      <img src="${PALM_LOGO_PNG}" alt="">
      <div>
        <h1>${esc(business?.name || "Surrey Hills Garden Supplies")}</h1>
        ${business?.address ? `<p>${esc(business.address)}</p>` : ""}
        ${business?.phone ? `<p>Ph: ${esc(business.phone)}</p>` : ""}
        ${business?.email ? `<p>E: ${esc(business.email)}</p>` : ""}
        ${business?.abn ? `<p>ABN: ${esc(business.abn)}</p>` : ""}
      </div>
    </header>
    <hr class="heavy">

    <table class="meta">
      <tr>
        <th>Tax Invoice No:</th>
        <td>${esc(input.numberLabel || order.order_number)}</td>
        <th class="right">Date:</th>
        <td>${esc(dmy(localIso(new Date(order.placed_at))))}</td>
      </tr>
      ${contact?.name ? meta("Contact Name:", contact.name) : ""}
      ${contact?.phone ? meta("Contact Phone:", contact.phone, true) : ""}
      ${meta("Business Name:", customer?.name || order.walk_in_name || "Cash sale")}
      ${
        multi
          ? groups
              .map((g, i) =>
                meta(`Delivery ${letterOf(i)}:`, `${addressOf(g.order)} — ${scheduleText(g.order)}`, true)
              )
              .join("")
          : meta(order.method === "delivery" ? "Delivery Address:" : "Collection:", addressLine, true) +
            meta("Scheduled Date & Time:", scheduleText(order), true)
      }
      ${order.po_number ? meta("P/O No:", order.po_number) : ""}
      ${order.payment_method ? meta("Settlement:", PAYMENT_METHOD_LABEL[order.payment_method] || order.payment_method) : ""}
    </table>

    <table class="goods">
      <thead><tr>
        <th class="prod">Product</th><th class="qty">Qty</th><th class="unit">Unit</th><th class="price">Price</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>

    <table class="totals">
      ${adjust ? totalRow("Goods", AUD(goods)) : ""}
      ${adjust ? totalRow("Price Adjustment", (adjust < 0 ? "−" : "+") + AUD(Math.abs(adjust))) : ""}
      ${totalRow("Subtotal", AUD(subtotal))}
      ${delivery ? totalRow(`Delivery${deliveryWhere ? ` (${deliveryWhere})` : ""}`, AUD(delivery)) : ""}
      ${fuel ? totalRow("Fuel Surcharge", AUD(fuel)) : ""}
      ${gstOn ? totalRow(`${esc(paySettings?.gst_label || "GST")} included`, AUD(gst), "gst") : ""}
      ${totalRow("Total", AUD(total), "grand")}
    </table>

    <div class="notes">
      <section>
        <h2>DELIVERY NOTES:</h2>
        <p>${esc(order.delivery_notes || "")}</p>
      </section>
      <section>
        <h2>ORDER NOTES:</h2>
        <p>${esc(order.order_notes || "")}</p>
      </section>
    </div>

    <footer>
      <p class="fine">Delivery times are indicative only. The driver's responsibility ceases at the kerbside. Should the driver be directed</p>
      <p class="fine">to enter the property, the purchaser assumes all risk for any damage to property or personal injury.</p>
      <p class="sign"><span>Name ____________</span><span>Signature ____________</span></p>
    </footer>
  </section>`;
}

const STYLE = `
  @page { size: A4; margin: 15mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; }
  body {
    /* 100%, not a fixed 681px: A4 less 15mm margins is 680.3px, and a body one
       pixel wider makes Chrome shrink the whole sheet to fit. */
    width: 100%;
    font: 12px/1.35 Arial, Helvetica, sans-serif;
    color: #000;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  /* break-after on every sheet but the last, rather than break-before on every
     sheet but the first: the same pagination, and the form print engines
     handle most consistently. */
  .sheet { break-inside: auto; }
  .sheet:not(:last-child) { break-after: page; page-break-after: always; }
  hr { border: 0; margin: 0; }
  hr.heavy { border-top: 2px solid #000; }
  hr.rule { border-top: 1px solid #000; }

  header { display: flex; align-items: flex-start; gap: 15px; padding-bottom: 13px; }
  header img { width: 60px; height: 56px; object-fit: contain; }
  header h1 { margin: 0 0 4px; font-size: 18px; line-height: 1.1; }
  header p { margin: 0; font-size: 11px; line-height: 1.32; }

  table { width: 100%; border-collapse: collapse; }

  table.meta { margin: 17px 0 10px; }
  table.meta th, table.meta td { padding: 3px 0; font-size: 12px; text-align: left; vertical-align: top; }
  table.meta th { width: 180px; font-weight: bold; }
  table.meta td.spacer { width: 160px; }
  table.meta th.right { width: 180px; }

  table.goods th { font-weight: bold; text-align: left; padding: 0 0 7px; border-bottom: 1px solid #000; }
  table.goods td { padding: 8px 0 9px; border-bottom: 1px solid #ccc; vertical-align: top; }
  /* Each delivery's heading on a combined sheet — no rule under it, so the
     goods below still read as one block per delivery. */
  table.goods tr.group td { padding: 14px 0 3px; border-bottom: 0; font-weight: bold; }
  .prod { width: auto; }
  .qty  { width: 120px; text-align: center; }
  .unit { width: 50px;  text-align: right; }
  .price{ width: 80px;  text-align: right; }

  table.totals { width: 250px; margin: 24px 0 0 auto; }
  table.totals th, table.totals td { padding: 5px 0; font-size: 12px; text-align: left; font-weight: normal; }
  table.totals td { text-align: right; }
  table.totals tr.gst th, table.totals tr.gst td { font-size: 11px; }
  table.totals tr.grand th, table.totals tr.grand td {
    font-size: 14px; font-weight: bold; padding-top: 12px; border-top: 2px solid #000;
  }

  /* The notes block is given the height it occupies on their invoice so the
     rule and the signature line land where the office expects them, even on a
     docket with nothing written in either column. */
  .notes { display: flex; gap: 24px; margin-top: 42px; min-height: 100px; }
  .notes section { flex: 1 1 0; min-width: 0; }
  .notes h2 { margin: 0 0 8px; font-size: 13px; }
  .notes p { margin: 0; font-size: 14px; font-weight: bold; white-space: pre-wrap; }

  footer { padding-top: 26px; border-top: 1px solid #000; }
  footer .fine { margin: 0; font-size: 10px; line-height: 1.4; text-align: center; }
  footer .sign { display: flex; justify-content: center; gap: 60px; margin: 30px 0 0; font-size: 11px; }
`;
