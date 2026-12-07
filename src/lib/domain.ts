/* Pure domain helpers, ported from the design prototype so every surface reads
   the same rules: unit steps, specials pricing, suburb-keyed delivery fees and
   stop-credit blocking. */

import type {
  Quote,
  Customer,
  Order,
  OrderItem,
  OrderStatus,
  PaymentType,
  Product,
  ProductUnit,
  Special,
  Suburb, PaymentMethod, TeamMember, CustomerPrice } from "./types";

export const AUD = (n: number) =>
  "$" + n.toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const AUD0 = (n: number) => "$" + Math.round(n).toLocaleString("en-AU");

/* Bulk goods are scooped, not counted — a quarter metre of mulch is a real order.
   Bagged goods are not divisible. Each unit carries its own increment. */
export interface UnitRule {
  step: number;
  min: number;
  decimals: number;
  label: string;
  divisible: boolean;
}

export const UNITS: Record<ProductUnit, UnitRule> = {
  "m³": { step: 0.125, min: 0.125, decimals: 3, label: "cubic metre", divisible: true },
  t: { step: 0.5, min: 0.5, decimals: 2, label: "tonne", divisible: true },
  kg: { step: 5, min: 5, decimals: 0, label: "kilogram", divisible: true },
  bag: { step: 1, min: 1, decimals: 0, label: "bag", divisible: false },
  each: { step: 1, min: 1, decimals: 0, label: "each", divisible: false },
  pallet: { step: 1, min: 1, decimals: 0, label: "pallet", divisible: false },
};

export const unitOf = (u: string | undefined): UnitRule => UNITS[(u || "each") as ProductUnit] || UNITS.each;

/* A product's own fractional flag wins over its unit's default. */
export const unitFor = (p: Pick<Product, "unit" | "fractional"> | undefined): UnitRule => {
  const base = unitOf(p?.unit);
  const allow = p && p.fractional !== undefined && p.fractional !== null ? p.fractional : base.divisible;
  if (allow) return base.divisible ? base : { ...base, step: 0.5, min: 0.5, decimals: 2, divisible: true };
  return { ...base, step: Math.max(1, Math.ceil(base.step)), min: 1, decimals: 0, divisible: false };
};

export const roundToStep = (n: number, rule: UnitRule) =>
  Math.round(Math.round(n / rule.step) * rule.step * 1000) / 1000;

export const qtyText = (n: number, u: string) => {
  const d = unitOf(u).decimals;
  const s = Number(n).toFixed(d);
  return (d ? s.replace(/\.?0+$/, "") : s) + " " + u;
};

export const soldIn = (p: Product) => {
  const d = unitFor(p);
  return d.divisible ? `${p.unit} · steps of ${d.step}` : `${p.unit} · whole only`;
};

/* Dates. The app is live: "today" is the real day, DD/MM/YYYY on screen. */
const DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const dmy = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (isNaN(d.getTime())) return iso;
  return (
    String(d.getDate()).padStart(2, "0") +
    "/" +
    String(d.getMonth() + 1).padStart(2, "0") +
    "/" +
    d.getFullYear()
  );
};

export const isoFromDmy = (s: string): string | null => {
  const p = String(s || "").split("/");
  if (p.length !== 3) return null;
  const [dd, mm, yy] = p.map(Number);
  if (!dd || !mm || !yy) return null;
  return `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
};

export const shortDate = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso + (iso.length === 10 ? "T00:00:00" : ""));
  if (isNaN(d.getTime())) return iso;
  return `${DAY[d.getDay()]} ${String(d.getDate()).padStart(2, "0")} ${MONTH[d.getMonth()]}`;
};

/* The business runs on Melbourne time, wherever the browser happens to be. Every
   calendar date read from a timestamp goes through here, so a laptop in the
   office, a driver's phone and a server in UTC all agree on what "today" is.
   The stored timestamps stay UTC; only the reading of them is pinned.

   Reading the first ten characters of an ISO string gave the UTC date, which
   put every order placed before about eleven in the morning on yesterday's
   date — and Monday morning's orders on a Sunday in the export (rows 197,
   212, 234). */
export const BUSINESS_TZ = "Australia/Melbourne";

const CLOCK = new Intl.DateTimeFormat("en-AU", {
  timeZone: BUSINESS_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  weekday: "short",
});
const pad2 = (n: number) => String(n).padStart(2, "0");

/* What the clock on the yard wall says at an instant: calendar parts in the
   business timezone. `dow` is 0 for Sunday, like Date#getDay. */
export type BusinessClock = { y: number; m: number; d: number; hh: number; mm: number; dow: number };
export const businessClock = (date: Date = new Date()): BusinessClock => {
  const p: Record<string, string> = {};
  for (const part of CLOCK.formatToParts(date)) p[part.type] = part.value;
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mm: +p.minute, dow: DAY.indexOf(p.weekday) };
};

/* A calendar date in the business day, as YYYY-MM-DD. */
export const localIso = (d: Date = new Date()) => {
  const c = businessClock(d);
  return `${c.y}-${pad2(c.m)}-${pad2(c.d)}`;
};
export const todayIso = () => localIso();

/* Calendar arithmetic on YYYY-MM-DD strings. Done in UTC on purpose: there is
   no timezone in a calendar date, and Date.UTC rolls over month and year
   boundaries for us. */
const partsOf = (iso: string) => iso.split("-").map(Number) as [number, number, number];
const isoOfUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number) => {
  const [y, m, d] = partsOf(iso);
  return isoOfUtc(Date.UTC(y, m - 1, d + n));
};
export const addMonths = (iso: string, n: number) => {
  const [y, m, d] = partsOf(iso);
  return isoOfUtc(Date.UTC(y, m - 1 + n, d));
};
export const monthStart = (iso: string) => iso.slice(0, 8) + "01";

/* The instant midnight falls on a business-day date, as epoch ms. "Today",
   "this week" and "this month" windows are counted from here, not from the
   browser's own midnight. The offset is read from the clock rather than
   hard-coded so a timezone with daylight saving would still be right. */
export const businessMidnight = (iso: string): number => {
  const [y, m, d] = partsOf(iso);
  const guess = Date.UTC(y, m - 1, d);
  const c = businessClock(new Date(guess));
  const offset = Date.UTC(c.y, c.m - 1, c.d, c.hh, c.mm) - guess;
  return guess - offset;
};

export const placedText = (ts: string) => {
  const c = businessClock(new Date(ts));
  const h12 = c.hh % 12 || 12;
  return `${pad2(c.d)}/${pad2(c.m)}/${c.y} ${h12}:${pad2(c.mm)} ${c.hh < 12 ? "AM" : "PM"}`;
};

/* A special is a property of the price list — one resolver, best discount wins,
   overlapping specials never stack. */
/* A variable product sells at its variant's price; the product's own price is
   the first variant's and only stands in when no variant was chosen. */
export const variantOf = (p: Product | undefined, variantId: string | null | undefined) =>
  p && variantId ? (p.variants || []).find((v) => v.id === variantId) || null : null;

export const basePrice = (p: Product | undefined, variantId?: string | null): number => {
  if (!p) return 0;
  const v = variantOf(p, variantId);
  return Number(v ? v.price : p.price);
};

/* The line as it reads on paper: "Pavers — Charcoal". */
export const lineName = (p: Product | undefined, variantId: string | null | undefined, fallback?: string | null) => {
  const v = variantOf(p, variantId);
  return (p?.name || fallback || "Item") + (v ? ` — ${v.name}` : "");
};

/* Where an emailed invoice goes: the accounts contact's address, or failing
   that the first contact with one (row 238). */
export const invoiceEmailOf = (c: Customer | null | undefined): string | null => {
  if (!c) return null;
  const accounts = c.contacts.find((x) => x.roles.includes("Accounts") && x.email);
  return (accounts || c.contacts.find((x) => x.email))?.email || null;
};

/* An agreed rate for this customer, if one is on file (row 229). */
export const agreedPrice = (
  prices: CustomerPrice[] | undefined,
  customerId: string | null | undefined,
  productId: string | null | undefined
): number | null => {
  if (!prices || !customerId || !productId) return null;
  const hit = prices.find((x) => x.customer_id === customerId && x.product_id === productId);
  return hit ? Number(hit.price) : null;
};

export const unitPrice = (
  p: Product | undefined,
  specials: Special[],
  categoryNameById: (id: string | null) => string | null,
  variantId?: string | null
): number => {
  if (!p) return 0;
  const today = todayIso();
  const list = basePrice(p, variantId);
  let best = list;
  for (const s of specials) {
    if (!s.active) continue;
    if (s.from_date && today < s.from_date) continue;
    if (s.to_date && today > s.to_date) continue;
    const hit =
      s.scope === "all" ||
      (s.scope === "category" && s.category_id != null && s.category_id === p.category_id) ||
      (s.scope === "products" && (s.product_ids || []).includes(p.id));
    if (!hit) continue;
    const v = s.kind === "percent" ? list * (1 - s.value / 100) : list - s.value;
    if (v < best) best = v;
  }
  void categoryNameById;
  return Math.max(0, Math.round(best * 100) / 100);
};

/* §5.8: the fee resolves from the suburb entity. Switched off (or unknown) is
   the same unresolved state — block, never guess. */
export interface SuburbRate {
  id: string;
  postcode: string;
  fee: number;
  state: string;
  missing: boolean;
  inactive: boolean;
}

export const suburbRate = (suburbId: string | null | undefined, suburbs: Suburb[]): SuburbRate => {
  const hit = suburbId ? suburbs.find((s) => s.id === suburbId) : undefined;
  if (!hit) return { id: "", postcode: "", fee: 0, state: "VIC", missing: true, inactive: false };
  if (!hit.active)
    return { id: "", postcode: hit.postcode, fee: 0, state: hit.state, missing: true, inactive: true };
  return {
    id: hit.id,
    postcode: hit.postcode,
    fee: Number(hit.delivery_fee) || 0,
    state: hit.state,
    missing: false,
    inactive: false,
  };
};

/* Delivery pricing (Payments › Settings): the fee charged is the suburb rate
   plus the configured markup. A hand-typed fee is deliberate and taken as-is —
   markup never silently stacks on top of it. */
export interface DeliveryPricing {
  markup_type: "percent" | "fixed";
  markup_value: number;
  fuel_surcharge: number;
}

export const markupOn = (base: number, pay: DeliveryPricing | null | undefined): number => {
  if (!pay) return 0;
  const mv = Number(pay.markup_value) || 0;
  return Math.round((pay.markup_type === "percent" ? (base * mv) / 100 : mv) * 100) / 100;
};

export const resolvedSuburbFee = (
  suburbId: string | null | undefined,
  suburbs: Suburb[],
  pay: DeliveryPricing | null | undefined
): { base: number; markup: number; total: number } => {
  const rate = suburbRate(suburbId, suburbs);
  /* No resolvable suburb means no fee at all — markup never applies to nothing,
     and the order is blocked until a suburb with a rate is chosen (§5.8). */
  if (rate.missing) return { base: 0, markup: 0, total: 0 };
  const base = rate.fee || 0;
  const markup = markupOn(base, pay);
  return { base, markup, total: Math.round((base + markup) * 100) / 100 };
};

export const fuelOf = (pay: DeliveryPricing | null | undefined): number =>
  pay ? Number(pay.fuel_surcharge) || 0 : 0;

export const feeOf = (
  o: Pick<Order, "fee_source" | "delivery_fee" | "suburb_id">,
  suburbs: Suburb[],
  pay?: DeliveryPricing | null
): number => {
  if (o.fee_source === "manual") return Number(o.delivery_fee) || 0;
  return resolvedSuburbFee(o.suburb_id, suburbs, pay).total;
};

export const goodsOf = (items: OrderItem[]) => items.reduce((t, i) => t + Number(i.line_total), 0);

/* What is actually on the order, in one line: "2 m³ 20mm Crushed Rock · 3 bag
   Cement". Both list views show it, because knowing an order is $340 tells you
   nothing about whether it needs the tipper or the crane truck, and opening
   every order to find out is what the yard was doing instead. */
export const itemsText = (items: OrderItem[], productById: Map<string, Product>): string =>
  items
    .map((i) => {
      const p = i.product_id ? productById.get(i.product_id) : undefined;
      return `${qtyText(Number(i.qty), p?.unit || "each")} ${lineName(p, i.variant_id, i.description)}${i.backordered ? " (backorder)" : ""}`;
    })
    .join(" · ");

/* adjustment_value is signed: negative discounts, positive surcharges. */
export const adjustmentOf = (
  o: Pick<Order, "adjustment_type" | "adjustment_value">,
  goods: number
): number => {
  const v = Number(o.adjustment_value) || 0;
  if (o.adjustment_type === "percent") return Math.round(goods * v) / 100;
  if (o.adjustment_type === "amount") return v;
  return 0;
};

export const orderTotal = (o: Order, items: OrderItem[], suburbs: Suburb[], pay?: DeliveryPricing | null) => {
  const goods = goodsOf(items);
  const fee = o.method === "delivery" ? feeOf(o, suburbs, pay) + (Number(o.fuel_surcharge) || 0) : 0;
  return Math.round((goods + fee + adjustmentOf(o, goods)) * 100) / 100;
};

/* Stop credit: manual hold, or the balance over the limit on an account. */
export const blockedState = (c: Customer | null | undefined): { blocked: boolean; reason: string } => {
  if (!c) return { blocked: false, reason: "" };
  if (c.billing !== "account") return { blocked: false, reason: "" };
  if (c.stop_credit)
    return {
      blocked: true,
      reason:
        "Held by hand. Someone at the yard put this account on stop credit — clear the switch on the Credit tab to let orders through again.",
    };
  if (Number(c.balance) > Number(c.credit_limit)) {
    return {
      blocked: true,
      reason:
        "Owing $" +
        Number(c.balance).toLocaleString("en-AU", { minimumFractionDigits: 2 }) +
        " against a $" +
        Number(c.credit_limit).toLocaleString("en-AU") +
        " limit. Take a payment, raise the limit, or switch them to prepaid — new orders stay blocked until the balance is under the limit.",
    };
  }
  return { blocked: false, reason: "" };
};

/* §5.3: the billing relationship derives from the customer. */
export const derivePaymentType = (c: Customer | null | undefined): PaymentType => {
  if (!c || c.billing !== "account") return "prepaid";
  if (c.terms_days === 7) return "account_7";
  if (c.terms_days === 14) return "account_14";
  return "account_30";
};

/* The yard has one price list, so "trade" here means a business rather
   than a trade price tier: the badge tells a company from a person. */
export const customerBadgeType = (c: Customer | null | undefined): "account" | "trade" | "residential" => {
  if (!c) return "residential";
  if (c.billing === "account") return "account";
  return c.entity === "Company" ? "trade" : "residential";
};

/* Person or Company. Sole trader was folded into Person (row 193); anything
   still carrying the old value reads as a person. */
export const entityLabel = (c: Pick<Customer, "entity"> | null | undefined): "Person" | "Company" =>
  c?.entity === "Company" ? "Company" : "Person";
export const isCompany = (c: Pick<Customer, "entity"> | null | undefined) => c?.entity === "Company";

/* Everything a customer can be found by: the name on the invoice, the name
   they trade under, the account number, and every contact's name and phone. */
export const customerSearchText = (c: Customer) =>
  [c.name, c.trading_as, c.account_number, ...c.contacts.map((x) => `${x.name} ${x.phone || ""}`)].filter(Boolean).join(" ").toLowerCase();

/* Whether this staff member may put a customer on account terms (row 193).
   The flag lives on the team member, read off the team list the app already
   holds, so switching it on the Team screen takes effect at once. */
export const canOpenAccounts = (user: { id: string; role: string } | null | undefined, team: TeamMember[]) => {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  return !!team.find((t) => t.id === user.id)?.can_open_accounts;
};

/* Board lanes. A lane is not the same thing as a status: "Confirmed &
   preparing" holds both, because nobody at the yard writes an order down they
   are not going to fill — taking it is confirming it — and two columns for one
   decision meant every order got dragged twice.

   Requested stays a real status all the same. Orders the yard did not raise
   itself arrive in it from the customer portal, and those genuinely are
   unconfirmed; they sit in the same lane with a flag on them until someone
   looks. Dropping a card into the lane confirms it. */
export const LANES: { id: OrderStatus; title: string; accent: string; statuses: OrderStatus[] }[] = [
  { id: "on_hold", title: "On hold", accent: "var(--status-on-hold)", statuses: ["on_hold"] },
  {
    id: "preparing",
    title: "Confirmed & preparing",
    accent: "var(--status-preparing)",
    statuses: ["requested", "preparing"],
  },
  { id: "loading", title: "Loading", accent: "var(--status-loading)", statuses: ["loading"] },
  { id: "en_route", title: "En route", accent: "var(--status-enroute)", statuses: ["en_route"] },
  { id: "delivered", title: "Delivered", accent: "var(--status-delivered)", statuses: ["delivered"] },
];

/* Who the order is for, in the terms dispatch actually prioritises by: accounts
   first, then trade, then everyone else. The board colours cards by this. */
/* Who an order is for, for colouring. Five classes rather than three because
   the yard asked for seven-day accounts and card-on-file customers to stand
   apart on the board, and because Trade and Account were both blue, which is
   why "please differentiate between trades and accounts" came up twice. */
export type CustomerClass = "account" | "account_7" | "card_on_file" | "trade" | "residential";

export const CLASS_STYLE: Record<CustomerClass, { label: string; colour: string }> = {
  account: { label: "Account", colour: "var(--brand-primary)" },
  account_7: { label: "7 day account", colour: "var(--status-enroute)" },
  card_on_file: { label: "Card on file", colour: "var(--status-delivered)" },
  trade: { label: "Business", colour: "var(--status-preparing)" },
  residential: { label: "Residential", colour: "var(--text-faint)" },
};

export const customerClass = (c: Customer | null | undefined): CustomerClass => {
  if (!c) return "residential";
  if (c.billing === "account") return c.terms_days === 7 ? "account_7" : "account";
  if (c.card_on_file) return "card_on_file";
  return c.entity === "Company" ? "trade" : "residential";
};

/* How a new order for this customer settles unless someone says otherwise.
   Account customers settle on account — there is no other way they ever do —
   and a customer the yard holds a card for settles by it. Everyone else has
   to be asked. */
export const defaultSettleMethod = (c: Customer | null | undefined): PaymentMethod | null => {
  if (!c) return null;
  if (c.billing === "account") return c.terms_days === 7 ? "account_7" : "on_account";
  if (c.card_on_file) return "card_on_file";
  if (c.cod_default) return "cod";
  return null;
};

/* "30 days account", "7 day account", "Card on file", "Prepaid" — the one
   phrase for how a customer settles, wherever it is shown. */
export const settleLabelOf = (c: Customer | null | undefined): string => {
  if (!c) return "Prepaid";
  if (c.billing === "account") return c.terms_days === 7 ? "7 day account" : `${c.terms_days} days account`;
  if (c.card_on_file) return "Card on file";
  if (c.cod_default) return "Cash on delivery";
  return "Prepaid";
};

export const STATUS_ACCENT: Partial<Record<OrderStatus, string>> = {
  requested: "var(--status-requested)",
  preparing: "var(--status-preparing)",
  loading: "var(--status-loading)",
  en_route: "var(--status-enroute)",
  delivered: "var(--status-delivered)",
  on_hold: "var(--status-on-hold)",
};

export const TRUCK_TYPES: Record<string, { label: string; sub: string; icon: string }> = {
  crane: { label: "Crane truck", sub: "Specialized cargo", icon: "wrench" },
  small: { label: "Small truck", sub: "Up to 3 tonnes", icon: "package" },
  medium: { label: "Medium truck", sub: "Up to 8 tonnes", icon: "truck" },
  large: { label: "Large truck", sub: "Up to 15 tonnes", icon: "truck" },
  semi: { label: "Semi trailer", sub: "Over 15 tonnes", icon: "truck" },
  tipper: { label: "Tipper", sub: "Specialized cargo", icon: "truck" },
  float: { label: "Float", sub: "Specialized cargo", icon: "truck" },
};

export const ROLES: Record<
  string,
  { key: string; label: string; icon: string; perms: string[]; note: string }
> = {
  super_admin: {
    key: "super_admin",
    label: "Super admin",
    icon: "shield-check",
    perms: ["Everything an admin can do", "Manage team & roles", "Delete users", "Edit delivered orders"],
    note: "The only role that can see the Admins list, change someone's role or remove a user.",
  },
  admin: {
    key: "admin",
    label: "Admin",
    icon: "user",
    perms: ["Orders", "Customers", "Payments", "Products", "Suburbs"],
    note: "Runs the yard day to day. Cannot change team access or roles, and opens accounts only if switched on below.",
  },
  driver: {
    key: "driver",
    label: "Driver",
    icon: "truck",
    perms: ["Driver portal only", "Assignable to orders"],
    note: "Sees only the jobs assigned to them. A yard with no drivers cannot assign deliveries.",
  },
};

/* 12-hour labels match what dispatch writes on paper run sheets. */
const hh12 = (mins: number) => {
  let h = Math.floor(mins / 60);
  const m = mins % 60;
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12;
  if (h === 0) h = 12;
  return h + (m ? ":" + String(m).padStart(2, "0") : ":00") + " " + ap;
};
const buildWindows = (stepMin: number, spanMin: number) => {
  const out: string[] = [];
  for (let t = 7 * 60; t + spanMin <= 17 * 60; t += stepMin) out.push(hh12(t) + " - " + hh12(t + spanMin));
  return out;
};
export const WINDOWS_30 = buildWindows(30, 30);
export const WINDOWS_60 = buildWindows(30, 60);

export const WINDOW_OPTIONS = [
  "ASAP",
  "Within the hour",
  "07:00 – 11:00",
  "11:00 – 15:00",
  "12:00 – 16:00",
  "13:00 – 16:00",
  "15:00 – 17:00",
];

/* Board lanes sort on a resolved delivery timestamp so ASAP / 1-hour orders sit
   in time order at the top of their day, never at the bottom (§6 sort-key bug). */
export const deliverySortKey = (o: Pick<Order, "delivery_date" | "delivery_window" | "placed_at">) => {
  const day = o.delivery_date ? new Date(o.delivery_date + "T00:00:00").getTime() : 8640000000000000;
  const w = o.delivery_window || "";
  let mins: number;
  if (w === "ASAP") mins = 0;
  else if (w === "Within the hour") mins = 1;
  else {
    const m = w.match(/^(\d{1,2}):(\d{2})/);
    mins = m ? Number(m[1]) * 60 + Number(m[2]) : 24 * 60;
  }
  return day + mins * 60000 + new Date(o.placed_at).getTime() / 1e7;
};

/* How often each product actually gets ordered, by distinct order. The yard's
   own words: staff "often select the wrong product, leading to incorrect
   pricing", because the search listed every "soil" alphabetically and the one
   they sell forty times a week was third. Counted over whatever orders are
   loaded — the working window, plus history once it has been fetched. */
export const productPopularity = (orderItems: Record<string, OrderItem[]>): Map<string, number> => {
  const m = new Map<string, number>();
  for (const lines of Object.values(orderItems)) {
    const seen = new Set<string>();
    for (const i of lines) {
      if (!i.product_id || seen.has(i.product_id)) continue;
      seen.add(i.product_id);
      m.set(i.product_id, (m.get(i.product_id) || 0) + 1);
    }
  }
  return m;
};

/* Search-result order for products: what was typed at the start of the name
   first, then the most-ordered, then the alphabet. */
export const rankProducts = <T extends { name: string; sku?: string | null }>(hits: T[], q: string, pop: Map<string, number>, idOf: (p: T) => string): T[] =>
  [...hits].sort(
    (a, b) =>
      /* Typing a SKU means that product, not whichever name happens to start
         the same way — "0.5*WBS" was landing on the wrong line (row 189). */
      Number((b.sku || "").toLowerCase() === q) - Number((a.sku || "").toLowerCase() === q) ||
      Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)) ||
      (pop.get(idOf(b)) || 0) - (pop.get(idOf(a)) || 0) ||
      a.name.localeCompare(b.name)
  );

/* A date window for the list filters. Either bound may be empty — "from the
   first of the month" and "up to Friday" are both real questions — and the
   end is inclusive, because nobody asking for "to the 31st" means the 30th.
   Dates are ISO (YYYY-MM-DD); the returned test takes a millisecond time. */
export const rangeTest = (fromIso: string, toIso: string): ((t: number) => boolean) => {
  const from = fromIso ? new Date(fromIso + "T00:00:00").getTime() : -Infinity;
  const to = toIso ? new Date(toIso + "T00:00:00").getTime() + 86_400_000 : Infinity;
  return (t) => t >= from && t < to;
};

/* Every word typed has to be found, so "pearce 209.50" narrows rather than
   widens — the yard asked to be able to combine customer and total when a
   caller has neither an order number nor an invoice in front of them. */
export const matchesAllTerms = (hay: string, query: string): boolean => {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return terms.every((t) => hay.includes(t));
};

/* The suburbs anyone may pick. The table carries four interstate rows from the
   import — one each in ACT, NSW, QLD and WA — and the yard does not deliver
   interstate, so offering them was only a way to pick the wrong one. They stay
   in the table for the history that points at them. */
export const pickableSuburbs = (suburbs: Suburb[]): Suburb[] =>
  suburbs.filter((s) => s.active && (!s.state || s.state.toUpperCase() === "VIC"));

/* "12 Reserve Rd, Box Hill" → the street and the suburb, when the text ends in
   a suburb the yard delivers to (a postcode or "VIC" after it is fine). */
export const splitSuburbFromText = (
  text: string,
  suburbs: Suburb[]
): { street: string; suburb: Suburb } | null => {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return null;
  const low = t.toLowerCase();
  let best: { street: string; suburb: Suburb } | null = null;
  for (const s of pickableSuburbs(suburbs)) {
    const name = s.name.toLowerCase();
    const re = new RegExp(`(?:^|[\\s,]+)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:[\\s,]+vic\\.?)?(?:[\\s,]+${s.postcode})?\\s*$`, "i");
    const m = low.match(re);
    if (!m) continue;
    const street = t.slice(0, t.length - m[0].length).replace(/[\s,]+$/, "");
    if (!best || s.name.length > best.suburb.name.length) best = { street, suburb: s };
  }
  return best;
};

/* Does this product answer to what was typed? The name and SKU as before, and
   also the initials of the name: the yard says "wbs" for White Brick Sand and
   "cagp" for Cement Australia GP, and types it that way — the change sheet's
   own example is "3.5*Wbs". A query that is a prefix of the initials matches,
   so "wb" already finds it. */
export const productMatches = (p: Pick<Product, "name" | "sku">, query: string): boolean => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if ((p.name + " " + p.sku).toLowerCase().includes(q)) return true;
  if (q.length < 2 || /\s/.test(q)) return false;
  const initials = p.name
    .split(/[\s\-\/]+/)
    .filter(Boolean)
    .map((w) => w[0].toLowerCase())
    .join("");
  return initials.startsWith(q);
};

/* ---------- quotes ---------- */

/* What a quote is right now. "Expired" is read off the date rather than
   stored, so nothing has to run overnight to keep it true; a quote already
   taken as an order or turned down is past expiring. */
export type QuoteState = Quote["status"] | "expired";
export const quoteState = (q: Pick<Quote, "status" | "valid_until">, todayIso_ = todayIso()): QuoteState => {
  if (q.status === "converted" || q.status === "declined") return q.status;
  return q.valid_until < todayIso_ ? "expired" : q.status;
};

export const QUOTE_STATE_LABEL: Record<QuoteState, string> = {
  open: "Open",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
  converted: "Taken as order",
  expired: "Expired",
};

/* One row per id, whatever came in. The store is written from several places
   — sign-in, the history pass, the app's own writes and the live channel — and
   a row that arrives twice (a page boundary moving under a parallel load, an
   insert echoed before its own response lands) must not become two orders on
   the board. Returns the same array when nothing was dropped, so memoised
   callers are not disturbed; says so in the console when something was. */
export const dedupeById = <T extends { id: string }>(list: T[], where: string): T[] => {
  const seen = new Set<string>();
  let dropped = 0;
  const out = list.filter((x) => {
    if (seen.has(x.id)) {
      dropped++;
      return false;
    }
    seen.add(x.id);
    return true;
  });
  if (dropped) console.warn(`[SwiftDispatch] ${dropped} duplicate row(s) removed in ${where}`);
  return dropped ? out : list;
};
