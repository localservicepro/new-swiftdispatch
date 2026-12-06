/* Mutation layer: optimistic store updates + Supabase persistence.
   Every write goes through here so the store and the database stay in step. */

import { supabase } from "../lib/supabase";
import { persist, useApp, type DeliveryDraft, type CartLine } from "../store/store";
import { derivePaymentType, feeOf, orderTotal, resolvedSuburbFee, unitFor, roundToStep, unitPrice, agreedPrice, dedupeById, localIso, todayIso, addDays, addMonths, monthStart, invoiceEmailOf } from "../lib/domain";
import { pushBlockers, readyForMyob } from "../lib/myob";
import { pushContextFor, pushOrdersToMyob } from "./myob";
import { invoiceDocument, invoiceSheet, invoiceTitle } from "../print/invoice";
import { quoteBreakdown, quoteHtml } from "../print/quote";
import { runSheetHtml, type RunSheetGroup } from "../print/runsheet";
import { statementHtml, type StatementAgeing, type StatementLine } from "../print/statement";
import { printDocument } from "../print/print";
import type {
  Customer,
  CustomerContact,
  CustomerIntake,
  CustomerSite,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  Quote,
  QuoteItem,
  QuoteStatus,
  Special,
  Suburb,
  TeamMember,
  Truck, ProductCategory, CustomerPrice } from "../lib/types";

const S = () => useApp.getState();
const set = useApp.setState;

const uuid = () => crypto.randomUUID();

/* ---------- orders ---------- */

export function patchOrderLocal(id: string, patch: Partial<Order>) {
  set((s) => ({ orders: s.orders.map((o) => (o.id === id ? { ...o, ...patch } : o)) }));
}

export function patchOrder(id: string, patch: Partial<Order>) {
  patchOrderLocal(id, patch);
  persist(supabase.from("orders").update(patch).eq("id", id), "the order");
  syncMasterToSplits(id, patch);
}

/* §5.1: editing a master's shared fields flows to every split that hasn't
   overridden them. The database trigger does the same server-side; this keeps
   the UI in step without a refetch. */
function syncMasterToSplits(id: string, patch: Partial<Order>) {
  const s = S();
  const master = s.orders.find((o) => o.id === id);
  if (!master || master.kind !== "master") return;
  const addressKeys = ["street", "suburb_id", "delivery_fee", "fee_source"] as const;
  const scheduleKeys = ["delivery_date", "delivery_window"] as const;
  const touchedAddress = addressKeys.some((k) => k in patch);
  const touchedSchedule = scheduleKeys.some((k) => k in patch);
  if (!touchedAddress && !touchedSchedule) return;
  set((st) => ({
    orders: st.orders.map((o) => {
      if (o.parent_order_id !== id) return o;
      const next = { ...o };
      if (touchedAddress && !o.overrides?.address) addressKeys.forEach((k) => ((next as any)[k] = (patch as any)[k] ?? (master as any)[k]));
      if (touchedSchedule && !o.overrides?.schedule) scheduleKeys.forEach((k) => ((next as any)[k] = (patch as any)[k] ?? (master as any)[k]));
      return next;
    }),
  }));
}

/* A split edit marks its override flag the moment it diverges (§5.1). */
export function patchSplit(id: string, patch: Partial<Order>, overrideKey?: string) {
  const s = S();
  const split = s.orders.find((o) => o.id === id);
  if (!split) return;
  const overrides = overrideKey ? { ...split.overrides, [overrideKey]: true } : split.overrides;
  patchOrderLocal(id, { ...patch, overrides });
  persist(supabase.from("orders").update({ ...patch, overrides }).eq("id", id), "the split");
}

export function resetSplitToMaster(id: string) {
  const s = S();
  const split = s.orders.find((o) => o.id === id);
  const master = split?.parent_order_id ? s.orders.find((o) => o.id === split.parent_order_id) : null;
  if (!split || !master) return;
  const patch: Partial<Order> = {
    street: master.street,
    suburb_id: master.suburb_id,
    delivery_fee: master.delivery_fee,
    fee_source: master.fee_source,
    delivery_date: master.delivery_date,
    delivery_window: master.delivery_window,
    overrides: {},
  };
  patchOrderLocal(id, patch);
  persist(supabase.from("orders").update(patch).eq("id", id), "the split");
}

export function copyToAllSplits(masterId: string, what: "address" | "schedule") {
  const s = S();
  const splits = s.orders.filter((o) => o.parent_order_id === masterId);
  const first = splits[0];
  if (!first) return;
  splits.forEach((sp) => {
    const patch: Partial<Order> =
      what === "address"
        ? { street: first.street, suburb_id: first.suburb_id, delivery_fee: first.delivery_fee, fee_source: first.fee_source }
        : { delivery_date: first.delivery_date, delivery_window: first.delivery_window };
    patchSplit(sp.id, patch, what);
  });
}

export function moveOrder(id: string, to: OrderStatus) {
  /* A hand-set place in a board column is a place in that column. */
  patchOrder(id, { status: to, board_rank: null });
  logActivity("order", id, "status:" + to);
  void autoPushToMyob(id);
  void autoEmailInvoice(id);
}

/* The invoice goes out by itself when the order is finished, for customers
   who asked for that (row 238). Once per order: a second trip through
   Delivered does not send it twice. */
export async function autoEmailInvoice(orderId: string) {
  const s = S();
  if (!s.emails.find((e) => e.key === "invoice")?.enabled) return;
  const order = s.orders.find((o) => o.id === orderId);
  if (!order || order.invoice_emailed_at || !finishedForInvoice(order)) return;
  const customer = s.customers.find((c) => c.id === order.customer_id);
  if (!customer?.email_invoices || !invoiceEmailOf(customer)) return;
  await emailInvoice(orderId, { quiet: true });
}

/* Finished means the goods have changed hands: delivered on a truck, picked
   up, or rung up at the counter. The same test MYOB uses. */
export const finishedForInvoice = (o: Order): boolean => {
  if (o.deleted_at || o.kind === "master") return false;
  if (o.status === "cancelled" || o.status === "on_hold") return false;
  if (o.kind === "yard_sale") return true;
  if (o.method === "pickup") return o.status === "ready_for_pickup" || o.status === "delivered";
  return o.status === "delivered";
};

/* Builds the invoice exactly as Print receipt would and hands it to the
   send-invoice function with the customer's address. A split's invoice is its
   own sheet; the master's is the combined one. */
export async function emailInvoice(id: string, opts: { to?: string; quiet?: boolean } = {}): Promise<boolean> {
  const s = S();
  const order = s.orders.find((o) => o.id === id);
  if (!order) return false;
  const customer = s.customers.find((c) => c.id === order.customer_id);
  const to = opts.to || invoiceEmailOf(customer);
  if (!to) {
    if (!opts.quiet) s.toast({ tone: "warning", title: "No email address on file", description: "Add an email to one of the customer's contacts first." });
    return false;
  }
  const splits = order.kind === "master" ? splitsOf(order.id) : [];
  const common = { products: s.products, suburbs: s.suburbs, customer, business: s.business, paySettings: s.paySettings };
  const sheets = splits.length
    ? [invoiceSheet({ ...common, order, items: [], groups: splits.map((o) => ({ order: o, items: s.orderItems[o.id] || [] })) })]
    : [invoiceSheet({ ...common, order, items: s.orderItems[order.id] || [] })];
  const html = invoiceDocument(invoiceTitle(order), sheets);
  const subject = `${invoiceTitle(order)} from ${s.business?.name || "the yard"}`;
  const { data, error } = await supabase.functions.invoke("send-invoice", {
    body: { orderId: id, to, subject, html, replyTo: s.business?.email || undefined },
  });
  const failure = error ? await describeInvokeError(error) : (data as any)?.error ? String((data as any).error) : null;
  if (failure) {
    if (!opts.quiet) s.toast({ tone: "danger", title: "The invoice did not send", description: failure });
    return false;
  }
  const sentAt = String((data as any)?.sentAt || new Date().toISOString());
  patchOrderLocal(id, { invoice_emailed_at: sentAt });
  if (!opts.quiet) s.toast({ tone: "success", title: `Invoice emailed to ${to}` });
  logActivity("order", id, "invoice_emailed:" + to);
  return true;
}

/* functions.invoke hides the body of a non-2xx answer behind a generic
   message; the body is where the function says what is actually wrong. */
async function describeInvokeError(error: any): Promise<string> {
  try {
    const body = await error?.context?.json?.();
    if (body?.error) return String(body.error);
  } catch {
    /* fall through */
  }
  return String(error?.message || "Could not reach the email function.");
}

/* Settings › Integrations can have a finished sale raise itself straight away.
   Finished is per fulfilment method — delivered on a truck, collected from the
   yard, or rung up at the counter — so readyForMyob decides, not the delivered
   stage alone. It stays silent when it can't: a half-configured MYOB should not
   throw an error at whoever just marked a truck back in. */
export async function autoPushToMyob(orderId: string) {
  const s = S();
  if (!s.myob?.enabled || !s.myob.auto_push) return;
  const order = s.orders.find((o) => o.id === orderId);
  if (!order || !readyForMyob(order)) return;
  const ctx = pushContextFor(order);
  if (!ctx || pushBlockers(ctx).length) return;
  await pushOrdersToMyob([ctx]);
}

export function assignCrew(id: string, truckId: string | null, driverId: string | null) {
  const s = S();
  const isSplit = s.orders.find((o) => o.id === id)?.kind === "split";
  if (isSplit) patchSplit(id, { truck_id: truckId, driver_id: driverId }, "assignment");
  else patchOrder(id, { truck_id: truckId, driver_id: driverId });
}

export function setOrderItemQty(orderId: string, itemId: string, delta: number) {
  const s = S();
  const items = s.orderItems[orderId] || [];
  const item = items.find((i) => i.id === itemId);
  if (!item) return;
  /* By one, whatever the unit. The yard was clear twice over: the buttons have
     always moved by one and a quarter-metre nudge was the surprise, not the
     norm. And no snapping to a grid on the way — a line someone typed as 0.33
     goes to 1.33, not to 1.25. */
  const qty = Math.max(0, Math.round((Number(item.qty) + delta) * 1000) / 1000);
  if (qty <= 0) return removeOrderItem(orderId, itemId);
  const next = items.map((i) =>
    i.id === itemId ? { ...i, qty, line_total: Math.round(qty * Number(i.unit_price) * 100) / 100 } : i
  );
  set((st) => ({ orderItems: { ...st.orderItems, [orderId]: next } }));
  persist(supabase.from("order_items").update({ qty }).eq("id", itemId), "the line");
  markItemsOverridden(orderId);
}

/* Typing a quantity, as against nudging it by a step. Editing an order used to
   offer only the +/- buttons, which move in the unit's own increment — a quarter
   of a cubic metre — so putting a third of a metre on a line, or changing 4 to
   11, meant a lot of clicking. The step buttons stay; this is what the field
   itself commits.

   The unit's minimum still applies, and zero still removes the line, because
   those are properties of how the yard sells the thing rather than of the
   widget. What is gone is the requirement to land on a step boundary. */
export function setOrderItemQtyTo(orderId: string, itemId: string, qty: number) {
  const s = S();
  const items = s.orderItems[orderId] || [];
  const item = items.find((i) => i.id === itemId);
  if (!item) return;
  const p = s.products.find((x) => x.id === item.product_id);
  const u = unitFor(p);
  /* A product sold whole is still sold whole — 2.5 pallets is not an order. */
  const wanted = u.divisible ? Math.round(qty * 1000) / 1000 : Math.round(qty);
  if (!(wanted > 0)) return removeOrderItem(orderId, itemId);
  const next = items.map((i) =>
    i.id === itemId ? { ...i, qty: wanted, line_total: Math.round(wanted * Number(i.unit_price) * 100) / 100 } : i
  );
  set((st) => ({ orderItems: { ...st.orderItems, [orderId]: next } }));
  persist(supabase.from("order_items").update({ qty: wanted }).eq("id", itemId), "the line");
  markItemsOverridden(orderId);
}

export function removeOrderItem(orderId: string, itemId: string) {
  set((st) => ({
    orderItems: { ...st.orderItems, [orderId]: (st.orderItems[orderId] || []).filter((i) => i.id !== itemId) },
  }));
  persist(supabase.from("order_items").delete().eq("id", itemId), "the line");
  markItemsOverridden(orderId);
}

/* Hold one line back without touching the rest of the order. The old app could
   only backorder the whole order; the yard wants the rock to go out today and
   the cement that has not landed to follow. The line keeps its price and stays
   in the total — it is still sold — it just does not go on this load. */
export function setOrderItemBackorder(orderId: string, itemId: string, backordered: boolean) {
  set((st) => ({
    orderItems: {
      ...st.orderItems,
      [orderId]: (st.orderItems[orderId] || []).map((i) => (i.id === itemId ? { ...i, backordered } : i)),
    },
  }));
  persist(supabase.from("order_items").update({ backordered }).eq("id", itemId), "the line");
}

export function addOrderItem(orderId: string, productId: string) {
  const s = S();
  const p = s.products.find((x) => x.id === productId);
  if (!p) return;
  const items = s.orderItems[orderId] || [];
  const found = items.find((i) => i.product_id === productId);
  if (found) return setOrderItemQty(orderId, found.id, 1);
  const u = unitFor(p);
  const price = unitPrice(p, s.specials, () => null);
  const row: OrderItem = {
    id: uuid(),
    order_id: orderId,
    product_id: productId,
    variant_id: null,
    description: null,
    qty: u.min,
    unit_price: price,
    line_total: Math.round(u.min * price * 100) / 100,
    backordered: false,
  };
  set((st) => ({ orderItems: { ...st.orderItems, [orderId]: [...items, row] } }));
  persist(
    supabase.from("order_items").insert({
      id: row.id,
      order_id: orderId,
      product_id: productId,
      qty: row.qty,
      unit_price: row.unit_price,
    }),
    "the line"
  );
  markItemsOverridden(orderId);
}

function markItemsOverridden(orderId: string) {
  const s = S();
  const o = s.orders.find((x) => x.id === orderId);
  if (o?.kind === "split" && !o.overrides?.items) {
    const overrides = { ...o.overrides, items: true };
    patchOrderLocal(orderId, { overrides });
    persist(supabase.from("orders").update({ overrides }).eq("id", orderId), "the split");
  }
}

export interface CreateOrderInput {
  mode: "standard" | "yardsale" | "quote";
  customer: Customer | null;
  contactId: string | null;
  walkInName: string;
  method: "delivery" | "pickup";
  drafts: DeliveryDraft[];
  cart: CartLine[];
  settleMethod: string | null;
  poNumber: string;
  orderNotes: string;
  deliveryNotes: string;
  adjustmentType: "percent" | "amount" | null;
  adjustmentValue: number | null;
  fuelSurcharge: number;
  /* The quote this order is being taken from, if any. */
  quoteId?: string | null;
}

/* An order taken at the counter or over the phone is confirmed by the act of
   taking it — nobody writes one down they are not going to fill. Requested is
   still a real state, but it belongs to orders the yard did not raise itself:
   the customer portal puts them there, and they sit in the same lane on the
   board with a flag on them until someone looks. */
const OPENING_STATUS: OrderStatus = "preparing";

/* What a cart line costs per unit, in this order of precedence: the price on
   the quote it came from, then the customer's agreed rate (row 229), then the
   list price with any special, for the variant chosen (row 184). */
export const cartLinePrice = (l: CartLine, customerId: string | null): number => {
  if (l.quotedPrice != null) return Number(l.quotedPrice);
  const s = S();
  const agreed = agreedPrice(s.customerPrices, customerId, l.productId);
  if (agreed != null) return agreed;
  return unitPrice(s.products.find((p) => p.id === l.productId), s.specials, () => null, l.variantId);
};

export async function createOrder(input: CreateOrderInput): Promise<Order | null> {
  const s = S();
  const isSplit = input.mode === "standard" && input.drafts.length > 1;
  const payment_type = input.customer ? derivePaymentType(input.customer) : "prepaid";

  const { data: numData, error: numError } = await supabase.rpc("next_order_number");
  if (numError) {
    S().toast({ tone: "danger", title: "Could not create the order", description: numError.message });
    return null;
  }
  const baseNumber = numData as string;

  /* A line off a quote keeps the price the customer was given; anything added
     since is priced off the list as usual. */
  const priceFor = (l: CartLine) => cartLinePrice(l, input.customer?.id || null);

  const rows: Partial<Order>[] = [];
  const itemRows: { order_id: string; product_id: string; variant_id: string | null; qty: number; unit_price: number }[] = [];

  const common = {
    customer_id: input.customer?.id || null,
    contact_id: input.contactId,
    walk_in_name: input.walkInName || null,
    method: input.method,
    payment_type,
    payment_method: (input.settleMethod as Order["payment_method"]) || null,
    /* A yard sale is paid at the counter — unless it went on the account, in
       which case it is on the statement like any other order (row 213). */
    payment_status: (payment_type !== "prepaid" ? "invoiced" : input.mode === "yardsale" ? "paid" : "pending") as Order["payment_status"],
    po_number: input.poNumber || null,
    order_notes: input.orderNotes || null,
    delivery_notes: input.deliveryNotes || null,
    adjustment_type: input.adjustmentType,
    adjustment_value: input.adjustmentValue,
    fuel_surcharge: input.method === "delivery" ? input.fuelSurcharge : 0,
    placed_at: new Date().toISOString(),
    created_by: s.user?.id || null,
    quote_id: input.quoteId || null,
  };

  let masterId: string | null = null;

  if (isSplit) {
    masterId = uuid();
    const a = input.drafts[0];
    rows.push({
      id: masterId,
      order_number: baseNumber,
      kind: "master",
      status: OPENING_STATUS,
      street: a.street,
      suburb_id: a.suburbId,
      delivery_fee: a.fee,
      fee_source: a.feeSource,
      delivery_date: a.dateIso,
      delivery_window: a.window,
      overrides: {},
      ...common,
    } as Partial<Order>);
    input.drafts.forEach((d, i) => {
      const id = uuid();
      const overrides: Record<string, boolean> = {};
      if (i > 0) {
        if (d.street !== a.street || d.suburbId !== a.suburbId) overrides.address = true;
        if (d.dateIso !== a.dateIso || d.window !== a.window) overrides.schedule = true;
      }
      rows.push({
        id,
        order_number: baseNumber + "-" + d.letter,
        kind: "split",
        parent_order_id: masterId,
        status: OPENING_STATUS,
        street: d.street,
        suburb_id: d.suburbId,
        delivery_fee: d.fee,
        fee_source: d.feeSource,
        delivery_date: d.dateIso,
        delivery_window: d.window,
        truck_id: d.truckId,
        overrides,
        ...common,
      } as Partial<Order>);
      input.cart
        .filter((l) => l.to === d.letter)
        .forEach((l) => itemRows.push({ order_id: id, product_id: l.productId, variant_id: l.variantId || null, qty: l.qty, unit_price: priceFor(l) }));
    });
  } else {
    const id = uuid();
    const d = input.drafts[0];
    rows.push({
      id,
      order_number: baseNumber,
      kind: input.mode === "yardsale" ? "yard_sale" : "standard",
      status: input.mode === "yardsale" ? "ready_for_pickup" : OPENING_STATUS,
      street: input.method === "delivery" ? d.street : "Yard collection",
      suburb_id: input.method === "delivery" ? d.suburbId : null,
      delivery_fee: input.method === "delivery" ? d.fee : 0,
      fee_source: d.feeSource,
      delivery_date: d.dateIso,
      delivery_window: d.window,
      truck_id: input.method === "delivery" ? d.truckId : null,
      overrides: {},
      ...common,
    } as Partial<Order>);
    input.cart.forEach((l) =>
      itemRows.push({ order_id: id, product_id: l.productId, variant_id: l.variantId || null, qty: l.qty, unit_price: priceFor(l) })
    );
  }

  const { data: inserted, error } = await supabase.from("orders").insert(rows as any).select("*");
  if (error) {
    S().toast({ tone: "danger", title: "Could not create the order", description: error.message + " Your order details are kept — fix the issue and click Create again." });
    return null;
  }
  const { data: insertedItems, error: itemsError } = await supabase
    .from("order_items")
    .insert(itemRows)
    .select("*");
  if (itemsError) {
    S().toast({ tone: "danger", title: "Order saved, items failed", description: itemsError.message });
  }

  const newOrders = (inserted || []) as Order[];
  const byOrder: Record<string, OrderItem[]> = {};
  ((insertedItems || []) as OrderItem[]).forEach((i) => {
    (byOrder[i.order_id] = byOrder[i.order_id] || []).push(i);
  });
  /* What it was booked at, so a later edit can show the difference. */
  const st0 = S();
  const booked = newOrders.map((o) => ({ id: o.id, total: Math.round(orderTotal(o, byOrder[o.id] || [], st0.suburbs, st0.paySettings) * 100) / 100 }));
  const bookedById = new Map(booked.map((b) => [b.id, b.total]));
  newOrders.forEach((o) => {
    o.booked_total = bookedById.get(o.id) ?? null;
  });
  /* The live channel can echo the insert before this response lands, so the
     rows may already be in the store. */
  set((st) => ({
    orders: dedupeById([...st.orders, ...newOrders], "createOrder"),
    orderItems: { ...st.orderItems, ...byOrder },
  }));
  booked.forEach((b) => persist(supabase.from("orders").update({ booked_total: b.total }).eq("id", b.id), "the order"));
  logActivity("order", newOrders[0]?.id || null, "created:" + baseNumber);
  /* Remember where this went, so next time it is a tap rather than a retype. */
  if (input.customer && input.method === "delivery") {
    for (const d of input.drafts) rememberDeliveryAddress(input.customer.id, d.street, d.suburbId);
  }
  /* A yard sale is finished the moment it is rung up — it never passes through
     a status change, so auto-push has to be offered its one chance here. */
  if (input.mode === "yardsale") newOrders.forEach((o) => void autoPushToMyob(o.id));
  const created = newOrders.find((o) => o.kind !== "split") || newOrders[0] || null;
  /* The quote this came from is done with: it says which order it became. */
  if (input.quoteId && created) markQuoteConverted(input.quoteId, created.id);
  return created;
}

/* ---------- quotes ---------- */

/* Written up on the New order screen, saved against the customer instead of
   being created. Prices, fees and the surcharge are locked as they stand;
   the deliveries are kept as drafts so the quote can be put back on the
   screen and taken as an order later. */
export async function createQuote(input: CreateOrderInput): Promise<Quote | null> {
  const s = S();
  if (!input.customer) {
    s.toast({ tone: "warning", title: "A quote needs a customer", description: "Pick the customer it is for, or add them, then save the quote." });
    return null;
  }
  const { data: numData, error: numError } = await supabase.rpc("next_quote_number");
  if (numError || typeof numData !== "string") {
    s.toast({ tone: "danger", title: "Could not save the quote", description: numError?.message || "No quote number came back." });
    return null;
  }
  const priceFor = (l: CartLine) => cartLinePrice(l, input.customer?.id || null);

  const validDays = Math.max(1, Number(s.business?.quote_valid_days) || 30);
  const until = new Date();
  until.setDate(until.getDate() + validDays);
  const id = uuid();
  const isDelivery = input.method === "delivery";
  const deliveries = input.drafts.map((d) => ({
    letter: d.letter,
    dateIso: d.dateIso,
    window: d.window,
    street: isDelivery ? d.street : "",
    suburbId: isDelivery ? d.suburbId : null,
    fee: isDelivery ? (d.feeSource === "manual" ? Number(d.fee) || 0 : resolvedSuburbFee(d.suburbId, s.suburbs, s.paySettings).total) : 0,
    feeSource: d.feeSource,
    truckId: isDelivery ? d.truckId : null,
  }));
  const itemRows = input.cart.map((l) => ({
    id: uuid(),
    quote_id: id,
    product_id: l.productId,
    variant_id: l.variantId || null,
    qty: l.qty,
    unit_price: priceFor(l),
    delivery_letter: l.to,
  }));
  const row: Partial<Quote> = {
    id,
    quote_number: numData,
    revision: 1,
    status: "open",
    customer_id: input.customer.id,
    contact_id: input.contactId,
    method: input.method,
    deliveries,
    settle_method: (input.settleMethod as Quote["settle_method"]) || null,
    po_number: input.poNumber || null,
    order_notes: input.orderNotes || null,
    delivery_notes: input.deliveryNotes || null,
    adjustment_type: input.adjustmentType,
    adjustment_value: input.adjustmentValue,
    fuel_surcharge: isDelivery ? input.fuelSurcharge : 0,
    quoted_total: 0,
    valid_until: localIso(until),
    created_by: s.user?.id || null,
  };
  const lines = itemRows.map((i) => ({ ...i, line_total: Math.round(i.qty * i.unit_price * 100) / 100 })) as QuoteItem[];
  row.quoted_total = quoteBreakdown(row as Quote, lines).total;

  const { data: inserted, error } = await supabase.from("quotes").insert(row as any).select("*").single();
  if (error) {
    s.toast({ tone: "danger", title: "Could not save the quote", description: error.message + " Nothing was lost — fix the issue and try again." });
    return null;
  }
  const { data: insertedItems, error: itemsError } = await supabase.from("quote_items").insert(itemRows).select("*");
  if (itemsError) s.toast({ tone: "danger", title: "Quote saved, lines failed", description: itemsError.message });

  const quote = inserted as Quote;
  set((st) => ({
    quotes: [...st.quotes.filter((q) => q.id !== quote.id), quote],
    quoteItems: { ...st.quoteItems, [quote.id]: ((insertedItems || lines) as QuoteItem[]) },
  }));
  logActivity("quote", quote.id, "created:" + quote.quote_number);
  return quote;
}

function patchQuoteLocal(id: string, patch: Partial<Quote>) {
  set((st) => ({ quotes: st.quotes.map((q) => (q.id === id ? { ...q, ...patch } : q)) }));
}

/* Sent, accepted, declined, or back to open — a note of where the
   conversation is, nothing more. Taken-as-order is set by createOrder. */
export function setQuoteStatus(id: string, status: Exclude<QuoteStatus, "converted">, reason?: string) {
  const now = new Date().toISOString();
  const patch: Partial<Quote> =
    status === "sent"
      ? { status, sent_at: now }
      : status === "accepted"
        ? { status, accepted_at: now }
        : status === "declined"
          ? { status, declined_at: now, declined_reason: reason || null }
          : { status, declined_at: null, declined_reason: null };
  patchQuoteLocal(id, patch);
  persist(supabase.from("quotes").update(patch).eq("id", id), "the quote");
  logActivity("quote", id, "status:" + status);
}

function markQuoteConverted(quoteId: string, orderId: string) {
  const patch: Partial<Quote> = { status: "converted", converted_at: new Date().toISOString(), order_id: orderId };
  patchQuoteLocal(quoteId, patch);
  persist(supabase.from("quotes").update(patch).eq("id", quoteId), "the quote");
  logActivity("quote", quoteId, "converted:" + orderId);
}

/* Hidden, not destroyed, like an order. */
export function deleteQuote(id: string) {
  const q = S().quotes.find((x) => x.id === id);
  set((st) => ({ quotes: st.quotes.filter((x) => x.id !== id) }));
  persist(supabase.from("quotes").update({ deleted_at: new Date().toISOString() }).eq("id", id), "the quote");
  logActivity("quote", id, "deleted:" + (q?.quote_number || id));
}

export function printQuote(id: string) {
  const s = S();
  const quote = s.quotes.find((q) => q.id === id);
  if (!quote) return;
  printDocument(
    quoteHtml({
      quote,
      items: s.quoteItems[quote.id] || [],
      products: s.products,
      suburbs: s.suburbs,
      customer: s.customers.find((c) => c.id === quote.customer_id),
      business: s.business,
      paySettings: s.paySettings,
    })
  );
}

/* Paid, by hand. The status was set once when the order was taken and nothing
   could change it afterwards, so a trade customer who paid at the counter was
   "pending" for ever. Marking it paid stamps the order and writes a payments
   row for the amount, so the Payments screen's "received today" is right.
   Unmarking takes the manual row back out and returns the status to what the
   billing relationship implies. */
export function markOrderPaid(id: string) {
  const s = S();
  const o = s.orders.find((x) => x.id === id);
  if (!o) return;
  const amount = Math.round(orderTotal(o, s.orderItems[id] || [], s.suburbs, s.paySettings) * 100) / 100;
  const now = new Date().toISOString();
  const row = {
    id: uuid(),
    order_id: id,
    customer_id: o.customer_id,
    amount,
    method: o.payment_method,
    status: "paid" as const,
    reference: "manual:" + (s.user?.name || "admin"),
    paid_at: now,
    created_at: now,
  };
  set((st) => ({
    orders: st.orders.map((x) => (x.id === id ? { ...x, payment_status: "paid", paid_at: now } : x)),
    payments: [row as any, ...st.payments],
  }));
  persist(supabase.from("orders").update({ payment_status: "paid", paid_at: now }).eq("id", id), "the order");
  persist(supabase.from("payments").insert(row), "the payment");
  logActivity("order", id, "paid:manual");
}

export function markOrderUnpaid(id: string) {
  const s = S();
  const o = s.orders.find((x) => x.id === id);
  if (!o) return;
  const status: Order["payment_status"] = o.payment_type && o.payment_type !== "prepaid" ? "invoiced" : "pending";
  const manual = s.payments.filter((p) => p.order_id === id && (p.reference || "").startsWith("manual:"));
  set((st) => ({
    orders: st.orders.map((x) => (x.id === id ? { ...x, payment_status: status, paid_at: null } : x)),
    payments: st.payments.filter((p) => !manual.some((m) => m.id === p.id)),
  }));
  persist(supabase.from("orders").update({ payment_status: status, paid_at: null }).eq("id", id), "the order");
  if (manual.length) persist(supabase.from("payments").delete().in("id", manual.map((m) => m.id)), "the payment");
  logActivity("order", id, "unpaid:manual");
}

/* Deleting an order sets a date; the row stays (house rule — history that other
   records point at has to stay readable, and a statement drawn last month must
   still add up next month).

   A master goes with its splits: the master is only the thing that groups them,
   so deleting it and leaving the deliveries behind would put orphans on the
   board. */
export function deleteOrder(id: string) {
  const s = S();
  const order = s.orders.find((o) => o.id === id);
  if (!order) return;
  const ids = order.kind === "master" ? [id, ...s.orders.filter((o) => o.parent_order_id === id).map((o) => o.id)] : [id];
  const deleted_at = new Date().toISOString();
  set((st) => ({ orders: st.orders.map((o) => (ids.includes(o.id) ? { ...o, deleted_at } : o)) }));
  persist(supabase.from("orders").update({ deleted_at }).in("id", ids), "the order");
  logActivity("order", id, "deleted:" + order.order_number);
  S().toast({
    tone: "success",
    title: order.order_number + " deleted",
    description: ids.length > 1 ? `${ids.length - 1} deliveries under it went with it.` : undefined,
  });
}

export function restoreOrder(id: string) {
  const s = S();
  const order = s.orders.find((o) => o.id === id);
  if (!order) return;
  const ids = order.kind === "master" ? [id, ...s.orders.filter((o) => o.parent_order_id === id).map((o) => o.id)] : [id];
  set((st) => ({ orders: st.orders.map((o) => (ids.includes(o.id) ? { ...o, deleted_at: null } : o)) }));
  persist(supabase.from("orders").update({ deleted_at: null }).in("id", ids), "the order");
  logActivity("order", id, "restored:" + order.order_number);
}

/* Run sheet: the paper that goes on the truck. This used to stamp the order as
   processed and print nothing at all, so the button appeared to do nothing and
   the yard went on writing loads out by hand.

   A split order prints one sheet per delivery — each drop is its own run, its
   own address and its own signature — which is the same rule the tax invoice
   follows. */
export function markProcessed(id: string) {
  const s = S();
  const order = s.orders.find((o) => o.id === id);
  if (!order) return;

  const drops = order.kind === "master" ? splitsOf(id) : [order];
  const groups: RunSheetGroup[] = (drops.length ? drops : [order]).map((o) => ({
    order: o,
    items: s.orderItems[o.id] || [],
  }));

  printDocument(
    runSheetHtml({
      groups,
      products: s.products,
      suburbs: s.suburbs,
      trucks: s.trucks,
      team: s.team,
      customer: s.customers.find((c) => c.id === order.customer_id),
      business: s.business,
    })
  );

  const now = new Date().toISOString();
  patchOrder(id, { processed_at: now, processed_by: s.user?.id || null } as Partial<Order>);
  logActivity("order", id, "runsheet:" + order.order_number);
}

/* Print receipt: open the browser's print dialogue on the tax invoice, the same
   one Ctrl+P shows, and record that the order has been printed. */
export type PrintMode = "separate" | "combined";

export function splitsOf(masterId: string) {
  return S()
    .orders.filter((o) => o.parent_order_id === masterId && !o.deleted_at)
    .sort((a, b) => a.order_number.localeCompare(b.order_number));
}

export function printReceipt(id: string, mode: PrintMode = "separate") {
  const s = S();
  const order = s.orders.find((o) => o.id === id);
  if (!order) return;

  /* A master carries no line items of its own — every product sits on one of
     its splits (§5.2). Printing the master therefore means printing its
     deliveries, or the whole job comes out blank. */
  const splits = order.kind === "master" ? splitsOf(order.id) : [];
  const common = {
    products: s.products,
    suburbs: s.suburbs,
    customer: s.customers.find((c) => c.id === order.customer_id),
    business: s.business,
    paySettings: s.paySettings,
  };

  let sheets: string[];
  if (splits.length && mode === "combined") {
    /* One invoice for the lot: every delivery listed under its own heading,
       one total at the foot, one signature. */
    sheets = [
      invoiceSheet({
        ...common,
        order,
        items: [],
        groups: splits.map((o) => ({ order: o, items: s.orderItems[o.id] || [] })),
      }),
    ];
  } else {
    const targets = splits.length ? splits : [order];
    sheets = targets.map((o, i) =>
      invoiceSheet({
        ...common,
        order: o,
        items: s.orderItems[o.id] || [],
        customer: s.customers.find((c) => c.id === o.customer_id),
        /* One sheet in someone's hand should say there are others. */
        numberLabel: splits.length ? `${o.order_number} — delivery ${i + 1} of ${splits.length}` : undefined,
      })
    );
  }

  printDocument(invoiceDocument(invoiceTitle(order), sheets));
  /* Printing an invoice does not print a run sheet, and does not claim one went
     out either.

     This used to call markProcessed on every order to stamp processed_at. That
     was harmless while markProcessed only wrote a date, but it now prints the
     run sheet as well — so asking for a tax invoice put a second job in the
     print queue, one per delivery plus one for the master.

     Nothing replaces the stamp here, because processed_at means the run sheet
     has gone out: it is what the drawer's "run sheet already printed" warning
     and the printer mark on a board card both read. An invoice is a different
     piece of paper for a different person, and saying otherwise sent the yard
     looking for a sheet nobody had printed. */
}

/* ---------- statements ---------- */

/* The last day of the month a YYYY-MM-01 string names. */
const monthEndIso = (startIso: string) => addDays(addMonths(startIso, 1), -1);

export const monthLabel = (iso: string) =>
  new Date(iso + "T00:00:00").toLocaleDateString("en-AU", { month: "long", year: "numeric" });

/* The last 12 months, newest first, keyed by the first of the month. */
export function statementMonths(): { value: string; label: string }[] {
  const thisMonth = monthStart(todayIso());
  return Array.from({ length: 12 }, (_, i) => {
    const iso = addMonths(thisMonth, -i);
    return { value: iso, label: monthLabel(iso) };
  });
}

/* An order's date for statement purposes: when the goods moved, falling back to
   when it was booked. */
const orderDate = (o: Order) => o.delivery_date || localIso(new Date(o.placed_at));

/* Ageing runs on every unpaid order on the account, not just this period's —
   that is what makes the summary an account summary rather than a repeat of the
   ledger above it. */
function ageingFor(customerId: string, asAtIso: string): StatementAgeing {
  const s = S();
  const asAt = new Date(asAtIso + "T00:00:00").getTime();
  const buckets = { current: 0, over30: 0, over60: 0, over90: 0, total: 0 };
  s.orders
    .filter(
      (o) =>
        o.customer_id === customerId &&
        !o.deleted_at &&
        o.kind !== "master" &&
        o.status !== "cancelled" &&
        o.payment_status !== "paid"
    )
    .forEach((o) => {
      const amount = orderTotal(o, s.orderItems[o.id] || [], s.suburbs, s.paySettings);
      if (amount <= 0) return;
      const days = Math.floor((asAt - new Date(orderDate(o) + "T00:00:00").getTime()) / 86400000);
      if (days > 90) buckets.over90 += amount;
      else if (days > 60) buckets.over60 += amount;
      else if (days > 30) buckets.over30 += amount;
      else buckets.current += amount;
      buckets.total += amount;
    });
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    current: round(buckets.current),
    over30: round(buckets.over30),
    over60: round(buckets.over60),
    over90: round(buckets.over90),
    total: round(buckets.total),
  };
}

export function statementLines(customerId: string, startIso: string, endIso: string, scope: "all" | "delivered") {
  const s = S();
  const suburbName = (id: string | null) => s.suburbs.find((x) => x.id === id)?.name || "";
  const inPeriod = (iso: string) => iso >= startIso && iso <= endIso;

  const charges: StatementLine[] = s.orders
    .filter(
      (o) =>
        o.customer_id === customerId &&
        !o.deleted_at &&
        o.kind !== "master" &&
        o.status !== "cancelled" &&
        (scope === "all" || o.status === "delivered") &&
        inPeriod(orderDate(o))
    )
    .map((o) => ({
      dateIso: orderDate(o),
      ref: o.order_number,
      charge: orderTotal(o, s.orderItems[o.id] || [], s.suburbs, s.paySettings),
      payment: 0,
      address:
        o.method === "delivery"
          ? [o.street, suburbName(o.suburb_id)].filter(Boolean).join(", ") || null
          : "Yard collection",
    }));

  const received: StatementLine[] = s.payments
    .filter((p) => p.customer_id === customerId && p.status === "paid" && p.paid_at && inPeriod(localIso(new Date(p.paid_at))))
    .map((p) => ({
      dateIso: (p.paid_at as string).slice(0, 10),
      ref: p.reference || s.orders.find((o) => o.id === p.order_id)?.order_number || "Payment",
      charge: 0,
      payment: Number(p.amount) || 0,
      address: null,
    }));

  return [...charges, ...received].sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.ref.localeCompare(b.ref));
}

/* Print the account statement for one month. Nothing is recorded — printing a
   statement to look at it should not litter the customer's history. */
/* A statement is a demand for money, and the ageing on it counts every unpaid
   order on the account — not just the ones in the month being printed. Signing
   in only loads the last two months, so this waits for the rest of the ledger
   before it will draw one. Under a second in practice, and always right. */
export async function printStatement(customerId: string, startIso: string, scope: "all" | "delivered" = "all") {
  if (!S().historyLoaded) await S().loadHistory();
  const s = S();
  const customer = s.customers.find((c) => c.id === customerId);
  if (!customer) return;
  const endIso = monthEndIso(startIso);
  const today = todayIso();

  const suburb = s.suburbs.find((x) => x.id === customer.billing_suburb_id);
  printDocument(
    statementHtml({
      customer,
      customerAddress: [customer.billing_street, suburb?.name].filter(Boolean).join(", "),
      business: s.business,
      periodLabel: monthLabel(startIso),
      generatedIso: today,
      lines: statementLines(customerId, startIso, endIso, scope),
      /* As at today, not the period end: the office posts these now and wants
         to know what is owed now. */
      ageing: ageingFor(customerId, today),
    })
  );
}

/* ---------- customers ---------- */

export function patchCustomer(id: string, patch: Partial<Customer>) {
  set((s) => ({ customers: s.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  const { contacts, sites, ...row } = patch as any;
  if (Object.keys(row).length) persist(supabase.from("customers").update(row).eq("id", id), "the customer");
}

export function addContact(customerId: string, c: Omit<CustomerContact, "id" | "customer_id">): CustomerContact {
  const row: CustomerContact = { id: uuid(), customer_id: customerId, ...c };
  set((s) => ({
    customers: s.customers.map((x) => (x.id === customerId ? { ...x, contacts: [...x.contacts, row] } : x)),
  }));
  persist(supabase.from("customer_contacts").insert(row), "the contact");
  return row;
}

export function patchContact(customerId: string, contactId: string, patch: Partial<Omit<CustomerContact, "id" | "customer_id">>) {
  set((s) => ({
    customers: s.customers.map((x) =>
      x.id === customerId ? { ...x, contacts: x.contacts.map((ct) => (ct.id === contactId ? { ...ct, ...patch } : ct)) } : x
    ),
  }));
  persist(supabase.from("customer_contacts").update(patch).eq("id", contactId), "the contact");
}

export function removeContact(customerId: string, contactId: string) {
  set((s) => ({
    customers: s.customers.map((x) =>
      x.id === customerId ? { ...x, contacts: x.contacts.filter((ct) => ct.id !== contactId) } : x
    ),
  }));
  persist(supabase.from("customer_contacts").delete().eq("id", contactId), "the contact");
}

export function addSite(
  customerId: string,
  site: Omit<CustomerSite, "id" | "customer_id" | "last_used_at" | "auto_captured"> & Partial<Pick<CustomerSite, "auto_captured">>
) {
  const row: CustomerSite = {
    id: uuid(),
    customer_id: customerId,
    last_used_at: null,
    auto_captured: false,
    ...site,
  };
  set((s) => ({
    customers: s.customers.map((x) => (x.id === customerId ? { ...x, sites: [...x.sites, row] } : x)),
  }));
  persist(supabase.from("customer_sites").insert(row), "the site");
  return row;
}

/* Editing a saved address. Naming one also claims it: an address the app picked
   up on its own is fair game for the trim to six, but the moment someone writes
   "back paddock, second gate" on it they have made it worth keeping, and it
   stops being trimmable. */
export function patchSite(customerId: string, siteId: string, patch: Partial<CustomerSite>) {
  const s = S();
  const site = s.customers.find((c) => c.id === customerId)?.sites.find((x) => x.id === siteId);
  if (!site) return;
  const claimed = patch.label !== undefined && patch.label !== site.label && site.auto_captured;
  const next = claimed ? { ...patch, auto_captured: false } : patch;
  set((st) => ({
    customers: st.customers.map((c) =>
      c.id === customerId ? { ...c, sites: c.sites.map((x) => (x.id === siteId ? { ...x, ...next } : x)) } : c
    ),
  }));
  persist(supabase.from("customer_sites").update(next).eq("id", siteId), "the address");
}

export function removeSite(customerId: string, siteId: string) {
  set((st) => ({
    customers: st.customers.map((c) =>
      c.id === customerId ? { ...c, sites: c.sites.filter((x) => x.id !== siteId) } : c
    ),
  }));
  persist(supabase.from("customer_sites").delete().eq("id", siteId), "the address");
}

/* The six most recent addresses for a customer, newest first, with any the yard
   named itself kept in front of the ones the app picked up on its own. This is
   what the new-order screen offers. */
export const recentSites = (c: Customer | null | undefined, limit = 6): CustomerSite[] => {
  if (!c) return [];
  const rank = (x: CustomerSite) => (x.is_default ? 2 : x.auto_captured ? 0 : 1);
  const when = (x: CustomerSite) => (x.last_used_at ? Date.parse(x.last_used_at) : 0);
  return [...c.sites].sort((a, b) => rank(b) - rank(a) || when(b) - when(a)).slice(0, limit);
};

/* Called when an order is created, for every delivery on it. An address the
   yard has actually delivered to is worth more than one somebody typed into a
   form once, and remembering them is what stops a driver going to the wrong
   gate — so each delivery either refreshes the matching saved address or adds
   itself as a new one.

   Only automatically captured addresses are trimmed, and only past six. */
const SAVED_ADDRESSES = 6;

export function rememberDeliveryAddress(customerId: string, street: string, suburbId: string | null) {
  const s = S();
  const cust = s.customers.find((c) => c.id === customerId);
  const clean = (street || "").trim();
  if (!cust || !clean || !suburbId) return;

  const same = (x: CustomerSite) =>
    x.suburb_id === suburbId && x.street.trim().toLowerCase() === clean.toLowerCase();
  const now = new Date().toISOString();
  const hit = cust.sites.find(same);

  if (hit) {
    patchSite(customerId, hit.id, { last_used_at: now });
    return;
  }

  const suburbName = s.suburbs.find((x) => x.id === suburbId)?.name || "";
  addSite(customerId, {
    label: suburbName || "Delivered to",
    street: clean,
    suburb_id: suburbId,
    is_default: cust.sites.length === 0,
    auto_captured: true,
  });
  /* addSite has already written; re-read so the trim sees the new row. */
  const after = S().customers.find((c) => c.id === customerId);
  const autos = (after?.sites || [])
    .filter((x) => x.auto_captured && !x.is_default)
    .sort((a, b) => Date.parse(b.last_used_at || b.created_at || "") - Date.parse(a.last_used_at || a.created_at || ""));
  for (const stale of autos.slice(SAVED_ADDRESSES)) removeSite(customerId, stale.id);
}

/* Removing a customer. One who has never ordered is simply gone — contacts and
   addresses cascade, and there is nothing else pointing at the row. One with
   orders cannot be: statements, tax invoices and years of history all read the
   name through it. Those are archived instead — out of the book and out of
   every picker, still readable wherever an old order is displayed.

   The caller is told which of the two happened, because they are not the same
   thing and the difference matters later. */
export function customerOrderCount(id: string): number {
  return S().orders.filter((o) => o.customer_id === id && !o.deleted_at).length;
}

export async function deleteCustomer(id: string): Promise<"deleted" | "archived" | null> {
  const s = S();
  const cust = s.customers.find((c) => c.id === id);
  if (!cust) return null;

  if (customerOrderCount(id) === 0) {
    const { error } = await supabase.from("customers").delete().eq("id", id);
    if (error) {
      s.toast({ tone: "danger", title: "Could not delete " + cust.name, description: error.message });
      return null;
    }
    set((st) => ({ customers: st.customers.filter((c) => c.id !== id) }));
    logActivity("customer", id, "deleted:" + cust.name);
    s.toast({ tone: "success", title: cust.name + " deleted" });
    return "deleted";
  }

  const archived_at = new Date().toISOString();
  const { error } = await supabase.from("customers").update({ archived_at }).eq("id", id);
  if (error) {
    s.toast({ tone: "danger", title: "Could not archive " + cust.name, description: error.message });
    return null;
  }
  set((st) => ({ customers: st.customers.map((c) => (c.id === id ? { ...c, archived_at } : c)) }));
  logActivity("customer", id, "archived:" + cust.name);
  s.toast({
    tone: "success",
    title: cust.name + " archived",
    description: "Their orders keep the name so statements and invoices still read.",
  });
  return "archived";
}

/* Merge two customer records (row 219). Everything the loser owns — orders,
   quotes, payments, statements, credits, contacts, saved addresses — moves to
   the survivor in one transaction on the database side, and the loser is
   archived with a pointer to where it went. The store is then patched to
   match so nothing waits on the live channel. */
export async function mergeCustomers(loserId: string, survivorId: string, name?: string | null): Promise<boolean> {
  const s = S();
  const loser = s.customers.find((c) => c.id === loserId);
  const survivor = s.customers.find((c) => c.id === survivorId);
  if (!loser || !survivor || loserId === survivorId) return false;

  const { error } = await supabase.rpc("merge_customers", {
    p_loser: loserId,
    p_survivor: survivorId,
    p_name: name && name.trim() ? name.trim() : null,
  });
  if (error) {
    s.toast({ tone: "danger", title: "Could not merge " + loser.name, description: error.message });
    return false;
  }

  /* Read the survivor back rather than guess at the de-duplication the
     function did on contacts and addresses. */
  const [row, contacts, sites] = await Promise.all([
    supabase.from("customers").select("*").eq("id", survivorId).single(),
    supabase.from("customer_contacts").select("*").eq("customer_id", survivorId).order("created_at").order("id"),
    supabase.from("customer_sites").select("*").eq("customer_id", survivorId).order("id"),
  ]);
  const merged: Customer = {
    ...survivor,
    ...((row.data || {}) as Partial<Customer>),
    contacts: ((contacts.data || survivor.contacts) as CustomerContact[]),
    sites: ((sites.data || survivor.sites) as CustomerSite[]),
  };
  const archived_at = new Date().toISOString();
  const repoint = <T extends { customer_id: string | null }>(list: T[]) =>
    list.map((x) => (x.customer_id === loserId ? { ...x, customer_id: survivorId } : x));
  set((st) => ({
    customers: st.customers.map((c) =>
      c.id === survivorId
        ? merged
        : c.id === loserId
          ? { ...c, archived_at: c.archived_at || archived_at, merged_into: survivorId, portal_enabled: false, portal_pin: null, contacts: [], sites: [], balance: 0, stop_credit: false }
          : c
    ),
    orders: repoint(st.orders),
    quotes: repoint(st.quotes),
    payments: repoint(st.payments),
    statements: repoint(st.statements),
  }));
  logActivity("customer", survivorId, `merged:${loser.name} (${loser.account_number}) into ${merged.name} (${merged.account_number})`);
  logActivity("customer", loserId, `merged_into:${survivorId}`);
  s.toast({
    tone: "success",
    title: `${loser.name} merged into ${merged.name}`,
    description: "Their orders, quotes, payments, statements and contacts are all on the one record now.",
  });
  return true;
}

export function restoreCustomer(id: string) {
  set((st) => ({ customers: st.customers.map((c) => (c.id === id ? { ...c, archived_at: null } : c)) }));
  persist(supabase.from("customers").update({ archived_at: null }).eq("id", id), "the customer");
}

export function genPin(): string {
  const used = new Set(
    S()
      .customers.map((c) => c.portal_pin)
      .concat(S().team.map((t) => t.pin))
      .filter(Boolean) as string[]
  );
  let pin = "";
  do {
    pin = String(Math.floor(1000 + Math.random() * 9000));
  } while (used.has(pin));
  return pin;
}

export interface NewCustomerInput {
  kind: Customer["entity"];
  name: string;
  abn: string;
  /* The name they trade under, when it differs (row 230). Companies only. */
  tradingAs?: string;
  contact: string;
  phone: string;
  email: string;
  /* Every order for them must carry a purchase order (row 237). */
  poRequired?: boolean;
  billing: "Prepaid" | "Account";
  termsDays: number;
  /* The yard holds a card for them; a new order settles by it by default. */
  cardOnFile?: boolean;
  /* They pay the driver cash at the door; a new order settles C.O.D. */
  codDefault?: boolean;
  limit: number;
  street: string;
  suburbId: string | null;
  /* Set when the form was filled from an intake code, so the intake is
     marked used and points at the customer it became. */
  intakeId?: string | null;
}

/* Account numbers come from a sequence on the database, so two desks adding
   customers in the same minute cannot be handed the same one (row 196). The
   old way — highest number this browser had loaded, plus seven — is kept only
   as a fallback for when the database cannot be reached, and the insert's
   unique constraint still catches a clash. */
export async function nextAccountNumber(): Promise<string> {
  const { data, error } = await supabase.rpc("next_account_number");
  if (!error && data) return String(data);
  console.warn("[SwiftDispatch] next_account_number failed, numbering locally", error?.message);
  return String(Math.max(10800, ...S().customers.map((c) => Number(c.account_number) || 0)) + 7);
}

export async function createCustomer(input: NewCustomerInput): Promise<Customer | null> {
  const s = S();
  const acct = await nextAccountNumber();
  const id = uuid();
  const row = {
    id,
    account_number: acct,
    name: input.name,
    entity: input.kind,
    abn: input.abn || null,
    trading_as: input.tradingAs || null,
    po_required: !!input.poRequired,
    /* One price list at this yard (row 193); the column stays for the
       board's colouring and older exports. */
    tier: "Retail",
    billing: input.billing === "Account" ? "account" : "prepaid",
    terms_days: input.billing === "Account" ? input.termsDays : null,
    credit_limit: input.billing === "Account" ? input.limit : 0,
    card_on_file: !!input.cardOnFile,
    cod_default: !!input.codDefault,
    billing_street: input.street || null,
    billing_suburb_id: input.suburbId,
  };
  const { data, error } = await supabase.from("customers").insert(row).select("*").single();
  if (error) {
    s.toast({ tone: "danger", title: "Could not add the customer", description: error.message });
    return null;
  }
  const person = (input.kind === "Company" ? input.contact : input.name) || input.name;
  const contact: CustomerContact = {
    id: uuid(),
    customer_id: id,
    name: person,
    phone: input.phone || null,
    email: input.email || null,
    roles: ["Orders"],
  };
  persist(supabase.from("customer_contacts").insert(contact), "the contact");
  const sites: CustomerSite[] = [];
  if (input.street && input.suburbId) {
    const site: CustomerSite = {
      id: uuid(),
      customer_id: id,
      label: "Main",
      street: input.street,
      suburb_id: input.suburbId,
      is_default: true,
      last_used_at: null,
      auto_captured: false,
    };
    sites.push(site);
    persist(supabase.from("customer_sites").insert(site), "the site");
  }
  const cust: Customer = { ...(data as Customer), archived_at: null, contacts: [contact], sites };
  set((st) => ({ customers: [...st.customers, cust] }));
  if (input.intakeId) persist(supabase.from("customer_intakes").update({ used_at: new Date().toISOString(), customer_id: id }).eq("id", input.intakeId), "the intake");
  return cust;
}

/* ---------- intake (the self-service page) ---------- */

/* Codes are six characters from an alphabet with no 0/O or 1/I, shown as
   ABC-123; whatever was typed is squashed back to that before the lookup. */
export const normaliseIntakeCode = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/O/g, "0").replace(/0/g, "O").replace(/I/g, "1").replace(/1/g, "I").slice(0, 6);
export const isIntakeCode = (typed: string) => /^[A-Za-z0-9]{3}[-\s]?[A-Za-z0-9]{3}$/.test(typed.trim());
export const showIntakeCode = (code: string) => `${code.slice(0, 3)}-${code.slice(3)}`;

export async function findIntake(code: string): Promise<CustomerIntake | null> {
  const c = normaliseIntakeCode(code);
  if (c.length !== 6) return null;
  const { data } = await supabase.from("customer_intakes").select("*").eq("code", c).maybeSingle();
  return (data as CustomerIntake) || null;
}

/* The ones not yet turned into a customer, newest first — what the desk sees
   when someone says "I filled in the form". */
export async function openIntakes(): Promise<CustomerIntake[]> {
  const { data } = await supabase.from("customer_intakes").select("*").is("used_at", null).order("created_at", { ascending: false }).limit(50);
  return (data || []) as CustomerIntake[];
}

/* ---------- catalogue ---------- */

export function patchProduct(id: string, patch: Partial<Product>) {
  set((s) => ({ products: s.products.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));
  const { variants, ...row } = patch as any;
  if (Object.keys(row).length) persist(supabase.from("products").update(row).eq("id", id), "the product");
}

export async function upsertProduct(row: Partial<Product> & { id?: string }, variants: { name: string; sku: string; price: number; stock: number }[]) {
  const s = S();
  const id = row.id || uuid();
  const dbRow = { ...row, id, variants: undefined } as any;
  delete dbRow.variants;
  const { data, error } = await supabase.from("products").upsert(dbRow).select("*").single();
  if (error) {
    s.toast({ tone: "danger", title: "Could not save the product", description: error.message });
    return;
  }
  await supabase.from("product_variants").delete().eq("product_id", id);
  let vrows: Product["variants"] = [];
  if (variants.length) {
    const { data: vdata } = await supabase
      .from("product_variants")
      .insert(variants.map((v) => ({ ...v, product_id: id })))
      .select("*");
    vrows = (vdata || []) as Product["variants"];
  }
  const next = { ...(data as Product), variants: vrows };
  set((st) => ({
    products: st.products.some((p) => p.id === id)
      ? st.products.map((p) => (p.id === id ? next : p))
      : [...st.products, next],
  }));
}

export function deleteProduct(id: string) {
  set((s) => ({ products: s.products.filter((p) => p.id !== id) }));
  persist(supabase.from("products").delete().eq("id", id), "the product");
}

export async function addCategory(name: string) {
  const s = S();
  const { data, error } = await supabase
    .from("product_categories")
    .insert({ name, sort_order: s.categories.length + 1 })
    .select("*")
    .single();
  if (error) return s.toast({ tone: "danger", title: "Could not add the category", description: error.message });
  set((st) => ({ categories: [...st.categories, data as any] }));
}

/* Keeping a category off the customer portal, with everything in it (row 240). */
export function patchCategory(id: string, patch: Partial<ProductCategory>) {
  set((s) => ({ categories: s.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
  persist(supabase.from("product_categories").update(patch).eq("id", id), "the category");
}

/* Agreed rates (row 229): one row per customer and product. Setting a price
   that is already on file replaces it; clearing removes the row. */
export async function setCustomerPrice(customerId: string, productId: string, price: number) {
  const s = S();
  const { data, error } = await supabase
    .from("customer_prices")
    .upsert({ customer_id: customerId, product_id: productId, price }, { onConflict: "customer_id,product_id" })
    .select("*")
    .single();
  if (error) return s.toast({ tone: "danger", title: "Could not save the rate", description: error.message });
  const row = data as CustomerPrice;
  set((st) => ({
    customerPrices: st.customerPrices.some((x) => x.id === row.id)
      ? st.customerPrices.map((x) => (x.id === row.id ? row : x))
      : [...st.customerPrices.filter((x) => !(x.customer_id === customerId && x.product_id === productId)), row],
  }));
}

export function removeCustomerPrice(id: string) {
  set((s) => ({ customerPrices: s.customerPrices.filter((x) => x.id !== id) }));
  persist(supabase.from("customer_prices").delete().eq("id", id), "the rate");
}

export function renameCategory(id: string, name: string) {
  set((s) => ({ categories: s.categories.map((c) => (c.id === id ? { ...c, name } : c)) }));
  persist(supabase.from("product_categories").update({ name }).eq("id", id), "the category");
}

export function removeCategory(id: string) {
  set((s) => ({ categories: s.categories.filter((c) => c.id !== id) }));
  persist(supabase.from("product_categories").delete().eq("id", id), "the category");
}

export async function createSpecial(input: Omit<Special, "id" | "product_ids"> & { product_ids: string[] }) {
  const s = S();
  const id = uuid();
  const { product_ids, ...row } = input;
  const { error } = await supabase.from("specials").insert({ ...row, id });
  if (error) return s.toast({ tone: "danger", title: "Could not create the special", description: error.message });
  if (product_ids.length)
    persist(
      supabase.from("special_products").insert(product_ids.map((pid) => ({ special_id: id, product_id: pid }))),
      "the special's products"
    );
  set((st) => ({ specials: [...st.specials, { ...row, id, product_ids }] }));
}

export function toggleSpecial(id: string, active: boolean) {
  set((s) => ({ specials: s.specials.map((x) => (x.id === id ? { ...x, active } : x)) }));
  persist(supabase.from("specials").update({ active }).eq("id", id), "the special");
}

export function removeSpecial(id: string) {
  set((s) => ({ specials: s.specials.filter((x) => x.id !== id) }));
  persist(supabase.from("specials").delete().eq("id", id), "the special");
}

/* ---------- fleet / team / suburbs ---------- */

export function patchTruck(id: string, patch: Partial<Truck>) {
  set((s) => ({ trucks: s.trucks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  persist(supabase.from("trucks").update(patch).eq("id", id), "the truck");
}

export async function upsertTruck(row: Partial<Truck> & { id?: string }) {
  const s = S();
  const id = row.id || uuid();
  const { data, error } = await supabase.from("trucks").upsert({ ...row, id }).select("*").single();
  if (error) return void s.toast({ tone: "danger", title: "Could not save the truck", description: error.message });
  set((st) => ({
    trucks: st.trucks.some((t) => t.id === id)
      ? st.trucks.map((t) => (t.id === id ? (data as Truck) : t))
      : [...st.trucks, data as Truck],
  }));
}

export function removeTruck(id: string) {
  set((s) => ({ trucks: s.trucks.filter((t) => t.id !== id) }));
  persist(supabase.from("trucks").delete().eq("id", id), "the truck");
}

export function patchTeamMember(id: string, patch: Partial<TeamMember>) {
  set((s) => ({ team: s.team.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  persist(supabase.from("team_members").update(patch).eq("id", id), "the team member");
}

export async function addTeamMember(row: { name: string; role: TeamMember["role"]; email: string | null; phone: string | null }) {
  const s = S();
  const { data, error } = await supabase.from("team_members").insert(row).select("*").single();
  if (error) return void s.toast({ tone: "danger", title: "Could not add them", description: error.message });
  set((st) => ({ team: [...st.team, data as TeamMember] }));
}

export function removeTeamMember(id: string) {
  set((s) => ({ team: s.team.filter((t) => t.id !== id) }));
  persist(supabase.from("team_members").delete().eq("id", id), "the team member");
}

export function patchSuburb(id: string, patch: Partial<Suburb>) {
  set((s) => ({ suburbs: s.suburbs.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  persist(supabase.from("suburbs").update(patch).eq("id", id), "the suburb");
}

export async function addSuburb(row: { name: string; postcode: string; state: string; delivery_fee: number | null }) {
  const s = S();
  const { data, error } = await supabase.from("suburbs").insert(row).select("*").single();
  if (error) return void s.toast({ tone: "danger", title: "Could not add the suburb", description: error.message });
  set((st) => ({ suburbs: [...st.suburbs, data as Suburb].sort((a, b) => a.name.localeCompare(b.name)) }));
}

/* Everything that still points at a suburb. Orders in any state count, not
   just open ones: a delivered order keeps its suburb so the delivery fee on
   its invoice can still be explained, and the database will refuse to drop a
   row underneath it. */
export function suburbReferences(id: string): { orders: number; customers: number; sites: number; total: number } {
  const s = S();
  const orders = s.orders.filter((o) => o.suburb_id === id).length;
  const customers = s.customers.filter((c) => c.billing_suburb_id === id).length;
  const sites = s.customers.reduce((t, c) => t + (c.sites || []).filter((x) => x.suburb_id === id).length, 0);
  return { orders, customers, sites, total: orders + customers + sites };
}

export async function removeSuburb(id: string) {
  const s = S();
  const before = s.suburbs;
  set(() => ({ suburbs: before.filter((x) => x.id !== id) }));
  const { error } = await supabase.from("suburbs").delete().eq("id", id);
  if (!error) return true;
  /* Put it back rather than leaving the screen claiming a deletion that the
     database rejected. */
  set(() => ({ suburbs: before }));
  const refs = suburbReferences(id);
  s.toast({
    tone: "danger",
    title: "That suburb is still in use",
    description: refs.total
      ? `${[refs.orders && `${refs.orders} orders`, refs.customers && `${refs.customers} customers`, refs.sites && `${refs.sites} delivery sites`]
          .filter(Boolean)
          .join(", ")} still point at it. Switch it off instead — it stops being offered on new orders and the history stays readable.`
      : error.message,
  });
  return false;
}

/* ---------- settings ---------- */

export function patchBusiness(patch: Record<string, unknown>) {
  set((s) => ({ business: s.business ? { ...s.business, ...patch } : (patch as any) }));
  persist(supabase.from("business_settings").update(patch).eq("id", true), "business settings");
}

export function patchPaySettings(patch: Record<string, unknown>) {
  set((s) => ({ paySettings: s.paySettings ? { ...s.paySettings, ...patch } : (patch as any) }));
  persist(supabase.from("payment_settings").update(patch).eq("id", true), "payment settings");
}

export function patchIntegration(key: string, patch: Record<string, unknown>) {
  set((s) => ({
    integrations: s.integrations.map((i) => (i.key === key ? { ...i, ...patch } : i)),
  }));
  persist(supabase.from("integration_settings").update(patch).eq("key", key), "the integration");
}

export function patchEmailSetting(key: string, enabled: boolean) {
  set((s) => ({ emails: s.emails.map((e) => (e.key === key ? { ...e, enabled } : e)) }));
  persist(supabase.from("email_settings").update({ enabled }).eq("key", key), "email settings");
}

/* ---------- statements / activity ---------- */

/* startIso is the first of the chosen month — the office picks which month
   rather than being limited to this one and last. */
export async function generateStatement(customer: Customer, startIso: string, scope: "all" | "delivered") {
  const endIso = monthEndIso(startIso);
  const lines = statementLines(customer.id, startIso, endIso, scope);
  const amount = Math.round(lines.reduce((t, l) => t + l.charge - l.payment, 0) * 100) / 100;
  const ref = `STM-${customer.account_number}-${startIso.slice(5, 7)}`;
  const row = {
    customer_id: customer.id,
    ref,
    period_start: startIso,
    period_end: endIso,
    scope,
    status: "pending",
    /* What the month actually came to, not the customer's running balance —
       the printed statement and the recorded row have to agree. */
    amount,
  };
  const { data, error } = await supabase.from("statements").insert(row).select("*").single();
  if (error)
    return void S().toast({ tone: "danger", title: "Could not generate the statement", description: error.message });
  set((s) => ({ statements: [data as any, ...s.statements] }));
  S().toast({ tone: "success", title: "Statement generated", description: `${ref} — sent to the accounts contact.` });
}

export function logActivity(entityType: string, entityId: string | null, action: string) {
  void supabase.from("activity_logs").insert({
    entity_type: entityType,
    entity_id: entityId,
    action,
    actor_id: S().user?.id || null,
  });
}

/* Fee helper shared by the new-order screen. */
export const draftFee = (d: DeliveryDraft, suburbs: Suburb[]) =>
  feeOf({ fee_source: d.feeSource, delivery_fee: d.fee, suburb_id: d.suburbId }, suburbs);
