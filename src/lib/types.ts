/* Row types mirroring the Supabase schema (supabase/migrations). Option lists in
   the UI are generated from these unions so a select can never omit a stored
   value (§5.5 of the rebuild brief). */

export type OrderStatus =
  | "requested"
  | "preparing"
  | "loading"
  | "en_route"
  | "delivered"
  | "on_hold"
  | "cancelled"
  | "ready_for_pickup";

export type PaymentStatus = "pending" | "paid" | "invoiced" | "failed" | "refunded";

export type PaymentMethod =
  | "in_yard"
  | "card"
  | "cod"
  | "direct_deposit"
  | "on_account"
  | "account_7"
  | "card_on_file"
  | "cash"
  | "direct_debit"
  | "invoice"
  | "on_account";

export type PaymentType = "prepaid" | "account_7" | "account_14" | "account_30";
export type FulfilmentMethod = "delivery" | "pickup";
export type FeeSource = "suburb" | "manual";
export type OrderKind = "standard" | "master" | "split" | "yard_sale";
export type CustomerEntity = "Individual" | "Sole trader" | "Company";
export type CustomerTier = "Retail" | "Trade";
export type BillingType = "prepaid" | "account";
export type TeamRole = "super_admin" | "admin" | "driver";
export type TruckType = "crane" | "small" | "medium" | "large" | "semi" | "tipper" | "float";
export type TruckStatus = "Available" | "Loading" | "Assigned" | "Out of service";
export type ProductUnit = "m³" | "t" | "kg" | "bag" | "each" | "pallet";

/* What a new order can settle by. The yard asked for the list cut to how it
   actually takes money — In-yard, Card, Cash on delivery, Direct deposit — plus
   the three that follow from who the customer is: a thirty-day account, a
   seven-day account, and a card held on file. Older orders carry Cash, Direct
   debit and Invoice from the previous system; those still display (see the
   label map) but are not offered. */
export const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "in_yard", label: "In-yard" },
  { value: "card", label: "Card" },
  { value: "cod", label: "Cash on delivery" },
  { value: "direct_deposit", label: "Direct deposit" },
  { value: "on_account", label: "Account" },
  { value: "account_7", label: "7 day account" },
  { value: "card_on_file", label: "Card on file" },
];

const LEGACY_METHOD_LABEL: Partial<Record<PaymentMethod, string>> = {
  cash: "Cash",
  direct_debit: "Direct debit",
  invoice: "Invoice",
};

/* The stored value, spelt out. Derived from the list above so there is one
   source for what a method is called wherever it is printed. */
export const PAYMENT_METHOD_LABEL: Record<PaymentMethod, string> = {
  ...LEGACY_METHOD_LABEL,
  ...Object.fromEntries(PAYMENT_METHODS.map((m) => [m.value, m.label])),
} as Record<PaymentMethod, string>;

export const PAYMENT_TYPE_LABEL: Record<PaymentType, string> = {
  prepaid: "Prepaid",
  account_7: "7-day account",
  account_14: "14-day account",
  account_30: "30-day account",
};

export interface Suburb {
  id: string;
  name: string;
  postcode: string;
  state: string;
  delivery_fee: number | null;
  active: boolean;
}

export interface ProductCategory {
  id: string;
  name: string;
  sort_order: number;
  /* Hides the category and everything in it from the portal (row 240). */
  portal_hidden: boolean;
}

/* An agreed rate: what this customer pays for a product, in place of the list
   price and any special (row 229). */
export interface CustomerPrice {
  id: string;
  customer_id: string;
  product_id: string;
  price: number;
}

export interface ProductVariant {
  id: string;
  product_id: string;
  name: string;
  sku: string;
  price: number;
  stock: number;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  category_id: string | null;
  unit: ProductUnit;
  fractional: boolean | null;
  kind: "single" | "variable";
  price: number;
  stock: number;
  /* Whether `stock` is a real count. False for everything carried over from the
     old app, which seeded a round number per product and decremented it as
     things sold — so the figure is a leftover, not something to show anyone. */
  track_stock: boolean;
  image_url: string | null;
  active: boolean;
  /* Kept off the customer portal while still sold at the counter (row 240). */
  portal_hidden: boolean;
  variants?: ProductVariant[];
}

export interface Special {
  id: string;
  name: string;
  kind: "percent" | "amount";
  value: number;
  scope: "all" | "category" | "products";
  category_id: string | null;
  from_date: string | null;
  to_date: string | null;
  active: boolean;
  product_ids?: string[];
}

export interface TeamMember {
  id: string;
  name: string;
  role: TeamRole;
  email: string | null;
  phone: string | null;
  active: boolean;
  pin: string | null;
  is_owner: boolean;
  /* Opening an account is an office decision (row 193): only someone with
     this on can put a customer on account terms. Super admins always can. */
  can_open_accounts: boolean;
}

/* What a customer typed about themselves on the intake page (#/intake),
   waiting for the desk to pull it up by its code. */
export interface CustomerIntake {
  id: string;
  code: string;
  kind: "person" | "company";
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  trading_as: string | null;
  abn: string | null;
  street: string | null;
  suburb: string | null;
  notes: string | null;
  language: string | null;
  created_at: string;
  used_at: string | null;
  customer_id: string | null;
}

export interface Truck {
  id: string;
  rego: string;
  type: TruckType;
  status: TruckStatus;
  capacity_tonnes: number | null;
  fuel: string | null;
  year: number | null;
  last_maintenance: string | null;
  next_maintenance: string | null;
  notes: string | null;
}

export interface CustomerContact {
  id: string;
  customer_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  roles: string[];
}

export interface CustomerSite {
  id: string;
  customer_id: string;
  label: string;
  street: string;
  suburb_id: string | null;
  is_default: boolean;
  /* When an order last went here. The new-order screen offers the six most
     recent per customer, newest first. */
  last_used_at: string | null;
  created_at?: string;
  /* Recorded by the app when an order was delivered here, rather than typed in
     by hand. Only these are trimmed to six; naming one claims it. */
  auto_captured: boolean;
}

export interface Customer {
  id: string;
  account_number: string;
  name: string;
  entity: CustomerEntity;
  abn: string | null;
  tier: CustomerTier;
  billing: BillingType;
  terms_days: number | null;
  credit_limit: number;
  balance: number;
  stop_credit: boolean;
  /* The yard holds a card and charges it after delivery. Not an account —
     no terms, no statement — but a new order defaults to settling by it. */
  card_on_file: boolean;
  /* They pay the driver in cash at the door, every time. A new order settles
     cash on delivery unless changed (row 233). */
  cod_default: boolean;
  /* The name a business trades under when it differs from the one on the
     invoice. Searchable wherever a customer is looked up (row 230). */
  trading_as: string | null;
  /* They refuse invoices with no purchase order on them, so Create order asks
     for a PO before it goes through (row 237). */
  po_required: boolean;
  /* A flat delivery fee agreed with this customer, charged in place of the
     suburb rate on every delivery. Null means the suburb rate (row 229). */
  delivery_fee_override: number | null;
  /* The invoice is emailed to the accounts contact when the order is finished
     (row 238). */
  email_invoices: boolean;
  customer_since: string;
  billing_street: string | null;
  billing_suburb_id: string | null;
  portal_enabled: boolean;
  portal_pin: string | null;
  myob_uid: string | null;
  /* Set when a customer with order history is removed from the book. The row
     stays — statements, invoices and four years of orders read through it —
     but every picker and the customer list filter it out. */
  archived_at: string | null;
  /* Where this record went when it was merged into another customer. Set
     together with archived_at; everything it owned now belongs to that id. */
  merged_into?: string | null;
  contacts: CustomerContact[];
  sites: CustomerSite[];
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  variant_id: string | null;
  description: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
  /* Held for a later delivery. The line stays on the order and in its total;
     the run sheet lists it as not on this load. */
  backordered: boolean;
}

export interface Order {
  id: string;
  order_number: string;
  kind: OrderKind;
  parent_order_id: string | null;
  customer_id: string | null;
  contact_id: string | null;
  walk_in_name: string | null;
  customer_override: Record<string, string> | null;
  status: OrderStatus;
  method: FulfilmentMethod;
  street: string | null;
  suburb_id: string | null;
  delivery_fee: number | null;
  fee_source: FeeSource;
  delivery_date: string | null;
  delivery_window: string | null;
  placed_at: string;
  truck_id: string | null;
  driver_id: string | null;
  payment_type: PaymentType | null;
  payment_type_overridden: boolean;
  payment_method: PaymentMethod | null;
  /* Manual position within its board column, lowest first. Null means the
     delivery time decides. Cleared when the order changes stage. */
  board_rank: number | null;
  /* When someone marked it paid (or a payment landed). Null while unpaid. */
  paid_at: string | null;
  /* The total when the order was taken, so an edit afterwards can show
     "was / now / difference". Not used for billing. */
  booked_total: number | null;
  payment_status: PaymentStatus;
  po_number: string | null;
  order_notes: string | null;
  delivery_notes: string | null;
  adjustment_type: "percent" | "amount" | null;
  adjustment_value: number | null;
  processed_at: string | null;
  /* When the invoice was last emailed to the customer, if ever. */
  invoice_emailed_at?: string | null;
  overrides: Record<string, boolean>;
  fuel_surcharge: number;
  pod_photo_url: string | null;
  pod_at: string | null;
  myob_uid: string | null;
  myob_doc_type: "order" | "invoice" | null;
  myob_number: string | null;
  myob_pushed_at: string | null;
  myob_error: string | null;
  /* The quote this order was raised from, if any. The invoice prints it. */
  quote_id?: string | null;
  deleted_at: string | null;
}

export type QuoteStatus = "open" | "sent" | "accepted" | "declined" | "converted";

/* A priced offer written up on the New order screen and saved against the
   customer instead of being created. Its own record, never a kind of order:
   nothing here reaches the board, reports, payments or statements. */
export interface Quote {
  id: string;
  quote_number: string;
  revision: number;
  status: QuoteStatus;
  customer_id: string;
  contact_id: string | null;
  method: FulfilmentMethod;
  /* The delivery drafts as the New order screen holds them, so the quote can
     be put back on that screen and taken as an order. */
  deliveries: QuoteDelivery[];
  settle_method: PaymentMethod | null;
  po_number: string | null;
  order_notes: string | null;
  delivery_notes: string | null;
  adjustment_type: "percent" | "amount" | null;
  adjustment_value: number | null;
  fuel_surcharge: number;
  /* Locked as written — what the customer was told. */
  quoted_total: number;
  valid_until: string;
  sent_at: string | null;
  accepted_at: string | null;
  declined_at: string | null;
  declined_reason: string | null;
  converted_at: string | null;
  order_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at?: string;
  deleted_at: string | null;
}

export interface QuoteDelivery {
  letter: string;
  dateIso: string;
  window: string;
  street: string;
  suburbId: string | null;
  fee: number;
  feeSource: FeeSource;
  truckId: string | null;
}

export interface QuoteItem {
  id: string;
  quote_id: string;
  product_id: string | null;
  variant_id: string | null;
  description: string | null;
  qty: number;
  unit_price: number;
  line_total: number;
  delivery_letter: string;
}

export interface Payment {
  id: string;
  order_id: string | null;
  customer_id: string | null;
  amount: number;
  method: PaymentMethod | null;
  status: PaymentStatus;
  reference: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface Statement {
  id: string;
  customer_id: string;
  ref: string;
  period_start: string;
  period_end: string;
  scope: "all" | "delivered";
  status: PaymentStatus;
  amount: number;
  generated_at: string;
}

export interface BusinessSettings {
  name: string;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: string | null;
  abn: string | null;
  hours: string | null;
  doc_format: string;
  master_prefix: string;
  print_delivery_notes: boolean;
  /* Printed at the foot of a statement so customers know where to pay. */
  bank_name: string | null;
  bank_account_name: string | null;
  bank_bsb: string | null;
  bank_account_no: string | null;
  payment_reference_note: string | null;
  card_surcharge_note: string | null;
  /* How long a quote stands, and the terms printed at its foot. */
  quote_valid_days: number;
  quote_terms: string | null;
}

export interface PaymentSettings {
  gst_on: boolean;
  gst_rate: number;
  gst_label: string;
  gst_inclusive: boolean;
  card_surcharge: number;
  markup_type: "percent" | "fixed";
  markup_value: number;
  fuel_surcharge: number;
  currency: string;
  default_fee: number;
}

export interface IntegrationSettings {
  key: "myob" | "mycrmsim" | "sheets";
  connected: boolean;
  account: string | null;
  field_a: string | null;
  field_b: string | null;
  auto_sync: boolean;
  last_synced: string | null;
}

export interface EmailSetting {
  key: "confirm" | "status" | "receipt" | "pin" | "statement" | "invoice";
  enabled: boolean;
}
