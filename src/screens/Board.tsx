import React, { useMemo, useState } from "react";
import { useApp } from "../store/store";
import { useUi } from "../store/ui";
import {
  AUD,
  AUD0,
  CLASS_STYLE,
  customerClass,
  deliverySortKey,
  rangeTest,
  matchesAllTerms,
  feeOf,
  goodsOf,
  LANES,
  addDays,
  addMonths,
  businessClock,
  businessMidnight,
  monthStart,
  orderTotal,
  placedText,
  todayIso,
  qtyText,
  shortDate,
  suburbRate,
} from "../lib/domain";
import { PAYMENT_METHOD_LABEL, type Order, type OrderStatus } from "../lib/types";
import { assignCrew, moveOrder, patchOrder } from "../data/api";
import { Card, Icon, Input, Select, Switch, Tabs, Button } from "../design-system/components.js";
import BoardCard from "./BoardCard";
import DateRangeFields from "./DateRange";
import BoardList from "./BoardList";
import { dedupeById } from "../lib/domain";
import { useViewport } from "../lib/viewport";

/* Cards drawn per lane before "Show more". The stage counts in the headers are
   always the real ones — this only bounds how much of a lane becomes DOM. */
const LANE_PAGE = 100;

const PERIODS = ["Today", "Tomorrow", "This week", "This month", "All time", "Custom range"] as const;
type Period = (typeof PERIODS)[number];
const SORTS = ["Delivery time — oldest first", "Placed — newest first", "Value — highest first"] as const;
type SortBy = (typeof SORTS)[number];

const inPeriodFactory = (period: Period, range: { from: string; to: string }) => {
  if (period === "All time") return () => true;
  if (period === "Custom range") {
    const test = rangeTest(range.from, range.to);
    return (o: Order) =>
      test(o.delivery_date ? new Date(o.delivery_date + "T00:00:00").getTime() : new Date(o.placed_at).getTime());
  }
  const today = todayIso();
  let startIso = today;
  if (period === "Tomorrow") startIso = addDays(today, 1);
  if (period === "This week") startIso = addDays(today, -businessClock().dow);
  if (period === "This month") startIso = monthStart(today);
  let endIso = startIso;
  if (period === "Today" || period === "Tomorrow") endIso = addDays(startIso, 1);
  if (period === "This week") endIso = addDays(startIso, 7);
  if (period === "This month") endIso = addMonths(startIso, 1);
  const from = businessMidnight(startIso);
  const to = businessMidnight(endIso);
  return (o: Order) => {
    const t = o.delivery_date ? new Date(o.delivery_date + "T00:00:00").getTime() : new Date(o.placed_at).getTime();
    return t >= from && t < to;
  };
};

export default function Board() {
  const ui = useUi();
  const { tight } = useViewport();
  const { orders, orderItems, suburbs, customers, trucks, team, products, paySettings } = useApp();
  const [view, setView] = useState<"kanban" | "list">("kanban");
  /* The list hides the delivered run by default: it is a work list, and a
     finished job on it is a row someone has to read past (row 208). */
  const [showDelivered, setShowDelivered] = useState(false);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<{ id: string; from: OrderStatus } | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null>(null);
  /* Column widths the yard has set by dragging a column edge, by lane id,
     kept per browser. A column with no width set shares the screen equally
     with the others (row 172); one with a width keeps it (rows 132, 151).
     Double-click the edge to let it share again. */
  const [laneWidths, setLaneWidths] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem("sdp_board_lane_widths") || "{}");
    } catch {
      return {};
    }
  });
  const setLaneWidth = (id: string, w: number | null) =>
    setLaneWidths((prev) => {
      const next = { ...prev };
      if (w === null) delete next[id];
      else next[id] = Math.round(w);
      try {
        localStorage.setItem("sdp_board_lane_widths", JSON.stringify(next));
      } catch {
        /* private window — the width just does not survive the tab */
      }
      return next;
    });
  /* Folded stages. An empty stage folds to a strip on its own so five
     "Nothing in this stage" columns do not take the width a busy one needs;
     the yard can fold a full stage too, or hold an empty one open. A stage
     opens itself again the moment a card lands in it unless it was folded
     by hand. Kept per browser like the widths. */
  const [folded, setFolded] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("sdp_board_lane_folded") || "{}");
    } catch {
      return {};
    }
  });
  const setFold = (id: string, v: boolean | null) =>
    setFolded((prev) => {
      const next = { ...prev };
      if (v === null) delete next[id];
      else next[id] = v;
      try {
        localStorage.setItem("sdp_board_lane_folded", JSON.stringify(next));
      } catch {
        /* private window */
      }
      return next;
    });
  const isFolded = (id: string, total: number) => (folded[id] !== undefined ? folded[id] : total === 0);
  const startLaneResize = (id: string, e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const lane = (e.currentTarget.parentElement as HTMLElement) || null;
    if (!lane) return;
    const startX = e.clientX;
    const startW = lane.getBoundingClientRect().width;
    const min = tight ? 240 : 280;
    const onMove = (ev: PointerEvent) => setLaneWidth(id, Math.max(min, startW + (ev.clientX - startX)));
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  /* How many cards each lane is currently drawing. A busy Monday can put a few
     hundred orders in one stage, and every card is a fair amount of DOM. */
  const [shown, setShown] = useState<Partial<Record<OrderStatus, number>>>({});
  const [assignTruck, setAssignTruck] = useState<string>("");
  const [assignDriver, setAssignDriver] = useState<string>("");
  /* These two controls had been on the screen since the first build with
     handlers that did nothing. Wired now: the period narrows by delivery date
     (an order with no date yet goes under the day it was placed), the sort
     reorders every lane. */
  const [period, setPeriod] = useState<Period>("All time");
  const [range, setRange] = useState({ from: "", to: "" });
  const [sortBy, setSortBy] = useState<SortBy>(SORTS[0]);

  const live = useMemo(
    () =>
      /* Belt and braces against the "every order shows twice" report (row
         236): the store already de-duplicates on every load, this makes sure
         the board can never draw one order as two cards even if a path is
         missed. */
      dedupeById(orders, "board").filter(
        (o) =>
          !o.deleted_at &&
          o.kind !== "master" &&
          /* A yard sale is rung up and walked out; it was never going on a
             truck. Filtering on status alone let the few that had been moved
             to another stage by hand leak onto the board. */
          o.kind !== "yard_sale" &&
          o.status !== "cancelled" &&
          o.status !== "ready_for_pickup"
      ),
    [orders]
  );

  const masters = useMemo(() => new Map(orders.filter((o) => o.kind === "master").map((o) => [o.id, o])), [orders]);
  const custById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);
  const customerOf = (o: Order) => (o.customer_id ? custById.get(o.customer_id) : undefined);
  const truckLabel = (id: string | null) => {
    const t = trucks.find((x) => x.id === id);
    return t ? `${t.rego}` : undefined;
  };
  const driverLabel = (id: string | null) => team.find((x) => x.id === id)?.name;

  /* Who can be put on a run. Not only the drivers: several people at the yard
     work the office as an admin and take a truck out when it is busy, and the
     list that left them off meant those jobs showed as unassigned all day. A
     driver is still listed as a driver — the role is what they mostly do, not a
     rule about who may hold a delivery. */
  const crewOptions = useMemo(
    () =>
      team
        .filter((t) => t.active && t.role !== "super_admin")
        .concat(team.filter((t) => t.active && t.role === "super_admin"))
        .map((t) => ({ value: t.id, label: t.role === "driver" ? t.name : `${t.name} — ${t.role === "admin" ? "admin" : "super admin"}` })),
    [team]
  );

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const classOf = (o: Order) => customerClass(customerOf(o));

  const q = query.trim().toLowerCase();
  const matches = (o: Order) => {
    if (!q) return true;
    const c = customerOf(o);
    const hay = [
      o.order_number,
      c?.name,
      o.walk_in_name,
      o.po_number,
      /* Dispatch knows a job by where it is going at least as often as by who
         ordered it, so the street and suburb are searchable too. */
      o.street,
      suburbs.find((s) => s.id === o.suburb_id)?.name,
      ...(c?.contacts.map((ct) => `${ct.name} ${ct.phone || ""} ${ct.email || ""}`) || []),
      AUD(totalOf(o)),
      totalOf(o).toFixed(2),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return matchesAllTerms(hay, q);
  };

  const totalOf = (o: Order) => orderTotal(o, orderItems[o.id] || [], suburbs, paySettings);

  let boardCount = 0;
  let boardValue = 0;

  const inPeriod = useMemo(() => inPeriodFactory(period, range), [period, range]);
  /* A card someone has dragged into place keeps that place. Ranked cards lead
     the column in rank order; the rest follow by delivery time as before. The
     other two sorts are explicit requests and ignore the hand ordering. */
  const rankOf = (o: Order) => (o.board_rank === null || o.board_rank === undefined ? Infinity : Number(o.board_rank));
  const compare = (a: Order, b: Order) => {
    if (sortBy === "Placed — newest first") return Date.parse(b.placed_at) - Date.parse(a.placed_at);
    if (sortBy === "Value — highest first") return totalOf(b) - totalOf(a);
    const ra = rankOf(a);
    const rb = rankOf(b);
    if (ra !== rb) return ra < rb ? -1 : 1;
    return deliverySortKey(a) - deliverySortKey(b);
  };
  const manualOrder = sortBy !== "Placed — newest first" && sortBy !== "Value — highest first";

  /* Put the dragged card just before `before` in its lane (or at the end when
     before is null). If every other card in the lane already carries a rank
     the dragged one takes the midpoint and a single row is written; the first
     move in a lane ranks the whole column as it stands, so what was on screen
     stays where it was and only the moved card changes place. */
  const placeInLane = (laneId: OrderStatus, draggedId: string, before: string | null) => {
    const lane = lanes.find((l) => l.id === laneId);
    if (!lane) return;
    const dragged = orders.find((o) => o.id === draggedId);
    if (!dragged) return;
    const rest = lane.cards.filter((c) => c.id !== draggedId);
    const at = before ? rest.findIndex((c) => c.id === before) : rest.length;
    if (at < 0) return;
    const allRanked = rest.every((c) => rankOf(c) !== Infinity);
    if (allRanked) {
      const prev = at > 0 ? rankOf(rest[at - 1]) : null;
      const next = at < rest.length ? rankOf(rest[at]) : null;
      const rank = prev === null && next === null ? 1000 : prev === null ? next! - 1000 : next === null ? prev + 1000 : (prev + next) / 2;
      patchOrder(draggedId, { board_rank: rank });
      return;
    }
    const list = [...rest.slice(0, at), dragged, ...rest.slice(at)];
    list.forEach((c, i) => {
      const rank = (i + 1) * 1000;
      if (rankOf(c) !== rank) patchOrder(c.id, { board_rank: rank });
    });
  };

  const lanes = LANES.map((lane) => {
    const all = live
      .filter((o) => lane.statuses.includes(o.status) && inPeriod(o) && matches(o))
      .sort(compare);
    const value = all.reduce((s, c) => s + totalOf(c), 0);
    boardCount += all.length;
    boardValue += value;
    const unassigned = lane.id === "loading" ? all.filter((c) => !(c.truck_id && c.driver_id)).length : 0;
    /* The lane header still counts the whole stage — what is capped is how much
       of it gets built into cards. A column is worked from the top, so the
       oldest delivery window is what wants to be on screen. */
    const cards = all.slice(0, shown[lane.id] || LANE_PAGE);
    return { ...lane, cards, total: all.length, value, unassigned };
  });

  const assignTarget = ui.assignFor ? orders.find((o) => o.id === ui.assignFor) : null;

  const addressOf = (o: Order) => {
    if (o.method !== "delivery") return o.street || "Yard collection";
    const r = suburbRate(o.suburb_id, suburbs);
    const suburbName = suburbs.find((s) => s.id === o.suburb_id)?.name || "";
    return `${o.street || ""}${suburbName ? ", " + suburbName + " " + r.state + " " + r.postcode : ""}`;
  };

  const cardProps = (o: Order, lane: OrderStatus) => {
    const c = customerOf(o);
    const items = orderItems[o.id] || [];
    const master = o.parent_order_id ? masters.get(o.parent_order_id) : null;
    return {
      orderNumber: o.order_number,
      isSplit: o.kind === "split",
      customerName: c?.name || o.walk_in_name || "Walk-in",
      contactName: undefined,
      status: lane,
      paymentStatus: o.payment_status,
      method: o.method,
      address: addressOf(o),
      window: `${shortDate(o.delivery_date)} · ${o.delivery_window || ""}`,
      total: AUD(totalOf(o)),
      /* One line per product, quantity first — what the loader reads. */
      goods: items.map((i) => {
        const prod = productById.get(i.product_id || "");
        return `${qtyText(Number(i.qty), prod?.unit || "each")} ${prod?.name || i.description || "Item"}${i.backordered ? " (backorder)" : ""}`;
      }),
      truck: truckLabel(o.truck_id),
      driver: driverLabel(o.driver_id),
      notes: o.delivery_notes || undefined,
      stopCredit: c ? c.stop_credit || Number(c.balance) > Number(c.credit_limit) && c.billing === "account" : false,
      processed: !!o.processed_at,
      assignable: lane === "loading" && !(o.truck_id && o.driver_id),
      onAssign: () => {
        ui.set({ assignFor: o.id });
        setAssignTruck(o.truck_id || "");
        setAssignDriver(o.driver_id || "");
      },
      onClick: () =>
        ui.openOrderDrawer(o.kind === "split" ? null : o.id, o.kind === "split" ? o.parent_order_id : null),
      _master: master,
    };
  };

  /* Dispatch works accounts first, then trade — a card's colour is who it is
     for, which is the thing the column cannot tell you. */
  const legend = (
    <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      {(Object.keys(CLASS_STYLE) as (keyof typeof CLASS_STYLE)[]).map((k) => (
        <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11, color: "var(--text-faint)" }}>
          <span style={{ width: 9, height: 3, borderRadius: 2, background: CLASS_STYLE[k].colour }} />
          {CLASS_STYLE[k].label}
        </span>
      ))}
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%", minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Tabs
          items={[
            { id: "kanban", label: "Board", icon: "target" },
            { id: "list", label: "List", icon: "list-filter" },
          ]}
          activeId={view}
          onSelect={setView}
          variant="segmented"
          style={{ width: 160, flexShrink: 0 }}
        />
        <div style={{ flex: "1 1 220px", minWidth: 200 }}>
          <Input
            size="sm"
            icon="search"
            placeholder="Order no, customer, address, PO, phone"
            value={query}
            onChange={(e: any) => setQuery(e.target.value)}
          />
        </div>
        <Select
          size="sm"
          options={PERIODS as unknown as string[]}
          value={period}
          onChange={(e: any) => setPeriod(e.target.value as Period)}
          style={{ width: 130, flexShrink: 0 }}
        />
        {period === "Custom range" && <DateRangeFields from={range.from} to={range.to} onChange={setRange} />}
        <Select
          size="sm"
          options={SORTS as unknown as string[]}
          value={sortBy}
          onChange={(e: any) => setSortBy(e.target.value as SortBy)}
          style={{ width: 240, flexShrink: 0 }}
        />
        {view === "list" && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <Switch checked={showDelivered} onChange={(v: boolean) => setShowDelivered(v)} />
            <span onClick={() => setShowDelivered((v) => !v)} style={{ fontSize: 12, color: "var(--text-muted)", cursor: "pointer", userSelect: "none" }}>
              Show delivered
            </span>
          </span>
        )}
        {legend}
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 12, color: "var(--text-muted)", marginLeft: "auto" }}>
          <span>
            <span className="tabular" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
              {boardCount}
            </span>{" "}
            orders
          </span>
          <span>
            <span className="tabular" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
              {AUD0(boardValue)}
            </span>
          </span>
        </div>
      </div>

      {view === "kanban" && (
        <div style={{ flex: 1, minHeight: 420, display: "flex", gap: 12, overflowX: "auto", overflowY: "hidden", paddingBottom: 8 }}>
          {lanes.map((lane) => {
            const over = dragging && dragging.from !== lane.id;
            if (isFolded(lane.id, lane.total)) {
              return (
                <div
                  key={lane.id}
                  data-lane-folded={lane.id}
                  title={`${lane.title} — click to open`}
                  onClick={() => setFold(lane.id, false)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (!dragging) return;
                    if (dragging.from !== lane.id) moveOrder(dragging.id, lane.id);
                    setDragging(null);
                    /* A card dropped on a folded stage opens it, so the move
                       is seen rather than vanishing into a strip. */
                    setFold(lane.id, null);
                  }}
                  style={{
                    flex: "0 0 44px",
                    width: 44,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 0",
                    borderRadius: 12,
                    cursor: "pointer",
                    background: over ? "var(--om-drop-bg)" : "var(--bg-sunken)",
                    border: `1px dashed ${over ? "var(--border-accent)" : "transparent"}`,
                    color: "var(--text-muted)",
                  }}
                >
                  <Icon name="chevron-right" size={14} />
                  <span style={{ width: 8, height: 8, borderRadius: 2, flexShrink: 0, background: lane.accent }} />
                  <span
                    className="tabular"
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      minWidth: 22,
                      textAlign: "center",
                      color: lane.total ? "var(--text-primary)" : "var(--text-faint)",
                      background: "var(--surface-raised)",
                      borderRadius: 9999,
                      padding: "1px 6px",
                    }}
                  >
                    {lane.total}
                  </span>
                  <span
                    style={{
                      writingMode: "vertical-rl",
                      fontSize: 12,
                      fontWeight: 600,
                      letterSpacing: 0.2,
                      whiteSpace: "nowrap",
                      color: "var(--text-primary)",
                    }}
                  >
                    {lane.title}
                  </span>
                  {lane.unassigned > 0 && (
                    <span title={`${lane.unassigned} need a crew`} style={{ color: "var(--feedback-warning)", display: "flex" }}>
                      <Icon name="triangle-alert" size={12} />
                    </span>
                  )}
                </div>
              );
            }
            return (
              <div
                key={lane.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!dragging) return;
                  if (dragging.from !== lane.id) moveOrder(dragging.id, lane.id);
                  /* Dropped on the column itself rather than on a card: it
                     goes to the bottom of the hand-ordered run. */
                  else if (manualOrder) placeInLane(lane.id, dragging.id, null);
                  const moved = orders.find((o) => o.id === dragging.id);
                  setDragging(null);
                  if (lane.id === "loading" && moved && !(moved.truck_id && moved.driver_id)) {
                    ui.set({ assignFor: dragging.id });
                    setAssignTruck(moved.truck_id || "");
                    setAssignDriver(moved.driver_id || "");
                  }
                }}
                style={{
                  /* No maximum: the columns share whatever the window gives
                     them, so a wide or zoomed-out screen is filled rather
                     than leaving a gutter on the right. The minimum keeps a
                     card readable; past it the board scrolls sideways. */
                  flex: laneWidths[lane.id] ? `0 0 ${laneWidths[lane.id]}px` : tight ? "1 1 265px" : "1 1 320px",
                  minWidth: laneWidths[lane.id] ? undefined : tight ? 240 : 280,
                  display: "flex",
                  flexDirection: "column",
                  minHeight: 0,
                  position: "relative",
                }}
              >
                <div
                  onPointerDown={(e) => startLaneResize(lane.id, e)}
                  onDoubleClick={() => setLaneWidth(lane.id, null)}
                  title={laneWidths[lane.id] ? "Drag to resize · double-click to share the screen again" : "Drag to resize this column"}
                  className="board-lane-handle"
                  style={{ position: "absolute", top: 0, bottom: 8, right: -7, width: 12, cursor: "col-resize", zIndex: 2 }}
                />
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "0 4px 8px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, flexShrink: 0, background: lane.accent }} />
                    <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {lane.title}
                    </span>
                    <span className="tabular" style={{ fontSize: 11, color: "var(--text-faint)", background: "var(--surface-raised)", borderRadius: 9999, padding: "1px 7px" }}>
                      {lane.cards.length}
                    </span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    {lane.unassigned > 0 && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "2px 7px",
                          borderRadius: 9999,
                          whiteSpace: "nowrap",
                          background: "color-mix(in srgb, var(--feedback-warning) 12%, transparent)",
                          color: "var(--feedback-warning)",
                        }}
                      >
                        <Icon name="triangle-alert" size={10} />
                        {lane.unassigned} need a crew
                      </span>
                    )}
                    <span className="tabular" style={{ fontSize: 11, color: "var(--text-faint)" }}>
                      {AUD0(lane.value)}
                    </span>
                    <span
                      role="button"
                      title={`Fold ${lane.title}`}
                      onClick={() => setFold(lane.id, true)}
                      style={{ display: "flex", cursor: "pointer", color: "var(--text-faint)", padding: 2, borderRadius: 4 }}
                    >
                      <Icon name="chevron-down" size={13} style={{ transform: "rotate(90deg)" }} />
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    flex: 1,
                    minHeight: 0,
                    overflowY: "auto",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                    padding: 8,
                    borderRadius: 12,
                    background: over ? "var(--om-drop-bg)" : "var(--bg-sunken)",
                    border: `1px dashed ${over ? "var(--border-accent)" : "transparent"}`,
                  }}
                >
                  {over && (
                    <div
                      style={{
                        padding: 9,
                        borderRadius: 8,
                        border: "1px dashed var(--border-accent)",
                        background: "var(--om-drop-bg)",
                        fontSize: 11,
                        fontWeight: 600,
                        textAlign: "center",
                        color: "var(--brand-primary)",
                      }}
                    >
                      Drop to move to {lane.title}
                    </div>
                  )}
                  {lane.cards.map((o) => {
                    const p = cardProps(o, lane.id);
                    const isSplit = o.kind === "split";
                    const master = p._master;
                    const siblings = master ? live.filter((x) => x.parent_order_id === master.id) : [];
                    const combined = master
                      ? siblings.reduce((s, x) => s + totalOf(x), 0) +
                        goodsOf(orderItems[master.id] || [])
                      : 0;
                    const cls = classOf(o);
                    const rail = CLASS_STYLE[cls].colour;
                    const unconfirmed = o.status === "requested";
                    return (
                      <div
                        key={o.id}
                        draggable
                        onDragStart={() => setDragging({ id: o.id, from: lane.id })}
                        onDragEnd={() => setDragging(null)}
                        onDragOver={(e) => {
                          if (!dragging || dragging.id === o.id) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setDropBefore(o.id);
                        }}
                        onDragLeave={() => setDropBefore((d) => (d === o.id ? null : d))}
                        onDrop={(e) => {
                          if (!dragging || dragging.id === o.id) return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (dragging.from !== lane.id) moveOrder(dragging.id, lane.id);
                          if (manualOrder) placeInLane(lane.id, dragging.id, o.id);
                          setDragging(null);
                          setDropBefore(null);
                        }}
                        title={`${CLASS_STYLE[cls].label} customer`}
                        style={{
                          cursor: "grab",
                          opacity: dragging && dragging.id === o.id ? 0.35 : 1,
                          /* Where it will land. */
                          boxShadow: dropBefore === o.id && dragging ? "0 -2px 0 0 var(--brand-primary)" : undefined,
                          borderRadius: 10,
                          /* The colour is who the order is for. The lane already
                             says what stage it is at, so the one thing a column
                             cannot tell you is the one the card is coloured by:
                             accounts go out first, then trade. */
                          borderLeft: `3px solid ${rail}`,
                          paddingLeft: 5,
                          padding: isSplit ? "8px 0 0 5px" : "0 0 0 5px",
                          background: isSplit ? "var(--om-split-bg)" : "transparent",
                          borderTop: `1px solid ${isSplit ? "var(--om-split-border)" : "transparent"}`,
                          borderBottom: `1px solid ${isSplit ? "var(--om-split-border)" : "transparent"}`,
                        }}
                      >
                        {unconfirmed && (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 5,
                              padding: "0 10px 6px",
                              fontSize: 11,
                              color: "var(--attention)",
                            }}
                          >
                            <Icon name="circle-alert" size={11} />
                            Raised by the customer — not confirmed yet
                          </div>
                        )}
                        {isSplit && master && (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              ui.openOrderDrawer(null, master.id, "splits");
                            }}
                            style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 6, padding: "0 10px 7px" }}
                          >
                            <Icon name="git-branch" size={12} color="var(--brand-secondary)" />
                            <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 12, fontWeight: 600, color: "var(--brand-secondary)" }}>
                              {o.order_number.slice(-1)}
                            </span>
                            <span style={{ fontSize: 12, color: "var(--text-faint)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              of MO — {master.order_number}
                            </span>
                            <span className="tabular" style={{ marginLeft: "auto", fontSize: 12, color: "var(--text-faint)" }}>
                              {AUD(combined)}
                            </span>
                          </div>
                        )}
                        <BoardCard
                          {...p}
                          classLabel={CLASS_STYLE[cls].label}
                          classColour={rail}
                          settles={o.payment_method ? PAYMENT_METHOD_LABEL[o.payment_method] || o.payment_method : undefined}
                          backordered={(orderItems[o.id] || []).filter((i) => i.backordered).length}
                        />
                      </div>
                    );
                  })}
                  {lane.cards.length === 0 && (
                    <div style={{ padding: "28px 12px", textAlign: "center", fontSize: 12, color: "var(--text-faint)" }}>
                      Nothing in this stage. Drag a card here, or{" "}
                      <span onClick={() => setFold(lane.id, null)} style={{ cursor: "pointer", color: "var(--brand-primary)", fontWeight: 600 }}>
                        fold it away
                      </span>
                      .
                    </div>
                  )}
                  {lane.total > lane.cards.length && (
                    <div style={{ padding: "4px 10px 10px" }}>
                      <Button
                        variant="ghost"
                        size="sm"
                        fullWidth
                        iconLeft="chevron-down"
                        onClick={() => setShown((s) => ({ ...s, [lane.id]: lane.cards.length + LANE_PAGE }))}
                      >
                        Show {Math.min(LANE_PAGE, lane.total - lane.cards.length)} more of {lane.total}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {view === "list" && (
        /* The board is a fixed-height workspace — the kanban needs that, so the
           root is height:100%. A Card dropped into it is a flex item with the
           usual flex-shrink of 1, so it shrank to whatever space was left and
           its own overflow:hidden quietly cut the table off: the rows were
           there, drawn, and unreachable.

           It now takes the leftover height deliberately and scrolls inside it,
           which also keeps the search and the stage counts above it on screen
           instead of scrolling them away. minHeight:0 is the part that makes a
           flex child allowed to be shorter than its contents at all. */
        <Card
          padding="none"
          className="board-list-card"
          style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}
        >
          <div className="table-scroll" style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
            <BoardList
              lanes={lanes}
              showDelivered={showDelivered}
              tight={tight}
              orderItems={orderItems}
              productById={productById}
              customerOf={customerOf}
              truckLabel={truckLabel}
              classOf={classOf}
              suburbName={(id) => suburbs.find((s) => s.id === id)?.name || ""}
              manualOrder={manualOrder}
              onOpen={(o) => ui.openOrderDrawer(o.kind === "split" ? null : o.id, o.kind === "split" ? o.parent_order_id : null)}
              onMove={(id, status) => void moveOrder(id, status)}
              onPlace={placeInLane}
            />
          </div>
        </Card>
      )}

      {/* Assign truck & driver — explicit, Loading lane only; never a drag side effect */}
      {ui.assignFor && assignTarget && (
        <div
          onClick={() => ui.set({ assignFor: null })}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 26,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
            background: "var(--om-scrim)",
            backdropFilter: "blur(10px) saturate(140%)",
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(440px,100%)",
              borderRadius: 16,
              background: "var(--surface-card)",
              border: "1px solid var(--border-default)",
              boxShadow: "var(--om-overlay-shadow)",
              overflow: "hidden",
            }}
          >
            <div style={{ padding: 16, borderBottom: "1px solid var(--border-subtle)" }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
                Assign a crew to {assignTarget.order_number}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 3 }}>
                {customerOf(assignTarget)?.name || assignTarget.walk_in_name} · {shortDate(assignTarget.delivery_date)} ·{" "}
                {assignTarget.delivery_window}
              </div>
            </div>
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <Select
                size="md"
                label="Truck"
                options={trucks.map((t) => ({ value: t.id, label: `${t.rego} — ${t.type}` }))}
                value={assignTruck}
                onChange={(e: any) => setAssignTruck(e.target.value)}
                allowUnset
                required
              />
              <Select
                size="md"
                label="Driver"
                options={crewOptions}
                value={assignDriver}
                onChange={(e: any) => setAssignDriver(e.target.value)}
                allowUnset
                required
              />
              <div style={{ fontSize: 11, color: "var(--text-faint)", textWrap: "pretty" as any }}>
                Moving a card never assigns a crew on its own. Nothing is written until you confirm here.
              </div>
            </div>
            <div style={{ padding: "12px 16px", borderTop: "1px solid var(--border-subtle)", display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="ghost" size="md" onClick={() => ui.set({ assignFor: null })}>
                Not yet
              </Button>
              <Button
                variant="primary"
                size="md"
                iconLeft="check"
                disabled={!(assignTruck && assignDriver)}
                onClick={() => {
                  assignCrew(ui.assignFor!, assignTruck, assignDriver);
                  ui.set({ assignFor: null });
                }}
              >
                Assign crew
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

void feeOf;
