/* UI/session state for the shell: navigation, the in-progress order, drawers and
   modals. Kept separate from the data store so screen state never masquerades as
   database state. */

import React, { useEffect, createContext, useContext, useMemo, useState } from "react";
import { blankDraft, useApp, type CartLine, type DeliveryDraft } from "./store";
import type { OrderStatus, Quote, QuoteItem } from "../lib/types";
import { BUSINESS_TZ } from "../lib/domain";

/* Raised after an order is created so the tax invoice can be printed with its
   real number on it. Lives here, not in the new-order screen, because a
   standard order navigates to the board the moment it is created. */
export interface PrintPrompt {
  orderId: string;
  orderNumber: string;
  splits: number;
}

export interface PickerState {
  kind: "date" | "window";
  current?: string;
  onPick: (v: string) => void;
}

/* Standard is a delivery or pickup, yard sale is rung up at the counter, and
   a quote is the same screen with Save quote where Create order would be:
   nothing booked, nothing charged, a QTE number instead of an ORD one. */
export type OrderMode = "standard" | "yardsale" | "quote";

export interface SavedDraft {
  cart: CartLine[];
  customerId: string | null;
  orderMode: OrderMode;
  orderStep: number;
  drafts: DeliveryDraft[];
  yardCustomer: boolean;
  savedAt: string;
  fromQuoteId?: string | null;
}

interface UiState {
  nav: string;
  collapsed: boolean;
  pendingNav: string | null;

  // new order flow
  orderMode: OrderMode;
  orderStep: number;
  cart: CartLine[];
  drafts: DeliveryDraft[];
  activeDraft: string;
  customerId: string | null;
  yardCustomer: boolean;
  yardWalkInName: string;
  orderContact: string | null;
  fulfilMethod: "delivery" | "pickup";
  adjustType: "Percent" | "Amount";
  adjustDirection: "discount" | "surcharge";
  settleMethod: string | null;
  /* Whether the settlement method above was filled in by the app rather than
     chosen by hand. An automatic answer is the app's to withdraw when the
     customer changes; one somebody typed is theirs and is left alone. */
  settleMethodAuto: boolean;
  poNumber: string;
  orderNotesDraft: string;
  deliveryNotesDraft: string;
  /* The quote the order in progress was taken from, if any. Stamped on the
     order when it is created, and the quote is marked as taken. */
  fromQuoteId: string | null;
  /* The quote's adjustment, handed to the New order screen once (its
     adjustment box is screen state) and cleared when picked up. */
  pendingAdjust: string | null;
  savedDraft: SavedDraft | null;

  // pickers & drawers
  printPrompt: PrintPrompt | null;
  picker: PickerState | null;
  drawerOpen: boolean;
  selectedOrderId: string | null; // null while drawer open = master group view
  drawerMasterId: string | null;
  drawerTab: string;
  assignFor: string | null;
  /* An intake code typed into the top bar: the New order screen picks it up,
     opens Add a customer filled from the form, and puts them on the order. */
  intakeCode: string | null;
  custId: string | null;
  custTab: string;
  /* A quote to open on arrival at the Quotes screen or a customer's Quotes
     tab — set by whatever just saved it, read once. */
  quoteId: string | null;
  lastOpenedOrder: string | null;

  set: (patch: Partial<UiState>) => void;
  navigateTo: (id: string) => void;
  startOrder: (customerId?: string | null) => void;
  startOrderFromCode: (code: string) => void;
  /* New order in quote mode: the same screen, saving a quote at the end. */
  startQuote: (customerId?: string | null) => void;
  /* Puts a saved quote back on the New order screen — customer, lines at
     the quoted prices, deliveries, settlement, notes — ready to be created
     through the same checks as any order. */
  useQuoteForOrder: (quote: Quote, items: QuoteItem[]) => void;
  startYardSale: () => void;
  discardOrder: () => void;
  saveOrderForLater: () => void;
  resumeSavedOrder: () => void;
  discardSavedOrder: () => void;
  openOrderDrawer: (orderId: string | null, masterId: string | null, tab?: string) => void;
}

/* The screen survives a reload. The yard refreshes often — until live updates
   landed it was the only way to see a colleague's change — and every refresh
   dropped them on the dashboard. New order included (row 223): the people who
   take most of the orders idle there waiting for the next customer, and being
   bounced to Orders on every refresh was one more thing in the way. An order
   that was in progress is put aside on the way out and offered back. */
const SCREENS = ["dashboard", "board", "neworder", "quotes", "orders", "customers", "payments", "products", "fleet", "team", "suburbs", "reports", "settings", "docs"];
const readNav = (): string => {
  try {
    const v = localStorage.getItem("sdp_nav") || "";
    return SCREENS.includes(v) ? v : "dashboard";
  } catch {
    return "dashboard";
  }
};

const UiCtx = createContext<UiState | null>(null);

export function UiProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState(() => ({
    nav: readNav(),
    collapsed: false,
    pendingNav: null as string | null,
    orderMode: "standard" as OrderMode,
    orderStep: 1,
    cart: [] as CartLine[],
    drafts: [blankDraft("A")],
    activeDraft: "A",
    customerId: null as string | null,
    yardCustomer: false,
    yardWalkInName: "",
    orderContact: null as string | null,
    fulfilMethod: "delivery" as "delivery" | "pickup",
    /* An amount, not a percentage. The yard prices a discount as "take five
       dollars off", not "take five percent off", and the field was asking them
       to convert every time. */
    adjustType: "Amount" as "Percent" | "Amount",
    adjustDirection: "discount" as "discount" | "surcharge",
    settleMethod: null as string | null,
    settleMethodAuto: false,
    poNumber: "",
    orderNotesDraft: "",
    deliveryNotesDraft: "",
    fromQuoteId: null as string | null,
    pendingAdjust: null as string | null,
    savedDraft: readSavedDraft(),
    printPrompt: null as PrintPrompt | null,
    picker: null as PickerState | null,
    drawerOpen: false,
    selectedOrderId: null as string | null,
    drawerMasterId: null as string | null,
    drawerTab: "items",
    assignFor: null as string | null,
    intakeCode: null as string | null,
    custId: null as string | null,
    custTab: "overview",
    quoteId: null as string | null,
    lastOpenedOrder: null as string | null,
  }));
  const stateRef = React.useRef(state);
  stateRef.current = state;

  /* A refresh with goods in the cart keeps them: the order is written down as
     "saved from earlier" on the way out, the same prompt Save for later
     leaves, so there is nothing new to learn. */
  useEffect(() => {
    const onUnload = () => {
      const s = stateRef.current;
      const unsaved = s.cart.length > 0 || (s.orderMode === "yardsale" && s.yardCustomer);
      if (!unsaved) return;
      const snapshot: SavedDraft = {
        cart: s.cart,
        customerId: s.customerId,
        orderMode: s.orderMode,
        orderStep: s.orderStep,
        drafts: s.drafts,
        yardCustomer: s.yardCustomer,
        fromQuoteId: s.fromQuoteId,
        savedAt: new Date().toLocaleString("en-AU", { hour: "numeric", minute: "2-digit", day: "2-digit", month: "2-digit", timeZone: BUSINESS_TZ }),
      };
      try {
        localStorage.setItem("sdp_saved_order", JSON.stringify(snapshot));
      } catch {}
    };
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("sdp_nav", state.nav);
    } catch {
      /* private window — the screen just is not remembered */
    }
  }, [state.nav]);

  const api = useMemo<UiState>(() => {
    const set = (patch: Partial<UiState>) => setState((s) => ({ ...s, ...patch }) as any);
    const hasUnsavedOrder = (s: typeof state) =>
      s.nav === "neworder" && (s.cart.length > 0 || (s.orderMode === "yardsale" && s.yardCustomer));
    return {
      ...state,
      set,
      navigateTo: (id) => {
        setState((s) => {
          if (id === "neworder" || !hasUnsavedOrder(s)) return { ...s, nav: id, drawerOpen: false };
          return { ...s, pendingNav: id };
        });
      },
      /* Starting an order starts it empty. It used to keep whoever the last
         order was for, which reads as a convenience and is not one: the same
         customer rarely orders twice in a row, the name sits in a corner of the
         screen where nobody rereads it, and the result was goods billed to the
         wrong account. Customers › New order still passes one in deliberately. */
      startOrder: (customerId) =>
        setState((s) => ({
          ...s,
          nav: "neworder",
          orderStep: 1,
          orderMode: "standard",
          drawerOpen: false,
          custId: null,
          customerId: customerId ?? null,
          orderContact: null,
          settleMethod: customerId ? s.settleMethod : null,
          settleMethodAuto: customerId ? s.settleMethodAuto : false,
          fromQuoteId: null,
        })),
      startOrderFromCode: (code) =>
        setState((s) => ({
          ...s,
          nav: "neworder",
          orderStep: 1,
          orderMode: "standard",
          drawerOpen: false,
          custId: null,
          customerId: null,
          orderContact: null,
          settleMethod: null,
          settleMethodAuto: false,
          fromQuoteId: null,
          intakeCode: code.trim(),
        })),
      startQuote: (customerId) =>
        setState((s) => ({
          ...s,
          nav: "neworder",
          orderStep: 1,
          orderMode: "quote",
          drawerOpen: false,
          custId: null,
          yardCustomer: false,
          customerId: customerId ?? null,
          orderContact: null,
          settleMethod: customerId ? s.settleMethod : null,
          settleMethodAuto: customerId ? s.settleMethodAuto : false,
          fromQuoteId: null,
        })),
      useQuoteForOrder: (quote, items) =>
        setState((s) => ({
          ...s,
          nav: "neworder",
          pendingNav: null,
          drawerOpen: false,
          custId: null,
          orderMode: "standard",
          /* Straight to the delivery and payment step: the lines are what was
             quoted, and Back to items is one click if they have changed. */
          orderStep: 2,
          cart: items.map((i) => ({
            productId: i.product_id || "",
            variantId: i.variant_id || null,
            qty: Number(i.qty),
            to: i.delivery_letter || "A",
            typed: null,
            quotedPrice: Number(i.unit_price),
          })).filter((l) => l.productId),
          drafts: (quote.deliveries || []).length
            ? (quote.deliveries || []).map((d) => ({ ...blankDraft(d.letter), ...d, truckId: d.truckId ?? null }))
            : [blankDraft("A")],
          activeDraft: quote.deliveries?.[0]?.letter || "A",
          customerId: quote.customer_id,
          yardCustomer: false,
          yardWalkInName: "",
          orderContact: quote.contact_id,
          fulfilMethod: quote.method,
          settleMethod: quote.settle_method,
          settleMethodAuto: false,
          poNumber: quote.po_number || "",
          orderNotesDraft: quote.order_notes || "",
          deliveryNotesDraft: quote.delivery_notes || "",
          adjustType: quote.adjustment_type === "percent" ? "Percent" : "Amount",
          adjustDirection: Number(quote.adjustment_value || 0) > 0 ? "surcharge" : "discount",
          pendingAdjust: quote.adjustment_type && Number(quote.adjustment_value) ? String(Math.abs(Number(quote.adjustment_value))) : "",
          fromQuoteId: quote.id,
        })),
      /* Switching to the counter keeps whatever is already on the order.
         Half-written orders do turn into counter sales — the customer rings,
         then turns up — and this used to empty the cart without asking, while
         the New order button beside it kept everything. A customer already
         chosen comes across as the account the sale goes on. */
      startYardSale: () =>
        setState((s) => ({
          ...s,
          nav: "neworder",
          orderStep: 1,
          orderMode: "yardsale",
          drawerOpen: false,
          yardCustomer: !!s.customerId,
          yardWalkInName: s.yardWalkInName,
        })),
      discardOrder: () =>
        setState((s) => ({
          ...s,
          nav: s.pendingNav || s.nav,
          pendingNav: null,
          drawerOpen: false,
          cart: [],
          drafts: [blankDraft("A")],
          activeDraft: "A",
          orderStep: 1,
          yardCustomer: false,
          poNumber: "",
          orderNotesDraft: "",
          deliveryNotesDraft: "",
          fromQuoteId: null,
        })),
      saveOrderForLater: () =>
        setState((s) => {
          const snapshot: SavedDraft = {
            cart: s.cart,
            customerId: s.customerId,
            orderMode: s.orderMode,
            orderStep: s.orderStep,
            drafts: s.drafts,
            yardCustomer: s.yardCustomer,
            fromQuoteId: s.fromQuoteId,
            savedAt: new Date().toLocaleString("en-AU", {
              hour: "numeric",
              minute: "2-digit",
              day: "2-digit",
              month: "2-digit",
              timeZone: BUSINESS_TZ,
            }),
          };
          try {
            localStorage.setItem("sdp_saved_order", JSON.stringify(snapshot));
          } catch {}
          return {
            ...s,
            nav: s.pendingNav || s.nav,
            pendingNav: null,
            drawerOpen: false,
            savedDraft: snapshot,
            cart: [],
            drafts: [blankDraft("A")],
            activeDraft: "A",
            orderStep: 1,
            yardCustomer: false,
            fromQuoteId: null,
          };
        }),
      resumeSavedOrder: () =>
        setState((s) => {
          const d = s.savedDraft;
          if (!d) return s;
          try {
            localStorage.removeItem("sdp_saved_order");
          } catch {}
          return {
            ...s,
            nav: "neworder",
            savedDraft: null,
            cart: d.cart,
            customerId: d.customerId,
            orderMode: d.orderMode,
            orderStep: d.orderStep,
            drafts: d.drafts,
            activeDraft: d.drafts[0]?.letter || "A",
            yardCustomer: d.yardCustomer,
            fromQuoteId: d.fromQuoteId || null,
          };
        }),
      discardSavedOrder: () => {
        try {
          localStorage.removeItem("sdp_saved_order");
        } catch {}
        set({ savedDraft: null });
      },
      openOrderDrawer: (orderId, masterId, tab) =>
        set({
          drawerOpen: true,
          selectedOrderId: orderId,
          drawerMasterId: masterId,
          drawerTab: tab || (masterId && !orderId ? "splits" : "items"),
        }),
    };
  }, [state]);

  return <UiCtx.Provider value={api}>{children}</UiCtx.Provider>;
}

function readSavedDraft(): SavedDraft | null {
  try {
    const raw = localStorage.getItem("sdp_saved_order");
    return raw ? (JSON.parse(raw) as SavedDraft) : null;
  } catch {
    return null;
  }
}

export function useUi(): UiState {
  const v = useContext(UiCtx);
  if (!v) throw new Error("useUi outside provider");
  return v;
}

export const nextStatusOptions: { value: OrderStatus; label: string }[] = [
  { value: "requested", label: "Requested" },
  { value: "preparing", label: "Confirmed & preparing" },
  { value: "loading", label: "Loading" },
  { value: "en_route", label: "En route" },
  { value: "delivered", label: "Delivered" },
  { value: "on_hold", label: "On hold" },
];

void useApp;
