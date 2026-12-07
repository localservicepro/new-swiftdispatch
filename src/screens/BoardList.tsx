import React, { useState } from "react";
import { Badge, Select } from "../design-system/components.js";
import { CLASS_STYLE, LANES, qtyText, shortDate, type CustomerClass, lineName } from "../lib/domain";
import { PAYMENT_METHOD_LABEL, type Customer, type Order, type OrderItem, type OrderStatus, type Product } from "../lib/types";
import { NotesCell } from "./OrderLines";

/* The dispatch board as a list, laid out the way the office wrote it up
   (change sheet rows 203–209): Stage, Window, Truck, Goods, Address, Notes,
   Customer, Company, Settlement — in that order, because that is the order a
   dispatcher reads a run sheet in. The order number stays, as a small tag
   under the stage, because it is still what the phone call quotes.

   It is a plain table rather than the design-system DataTable because the
   rows do three things that component does not: they can be dragged to
   reorder or to change stage, the stage is a control, and the delivered run
   is hidden until asked for. The look mirrors DataTable so the two list
   screens still read as one app. */

export type ListLane = { id: OrderStatus; title: string; accent: string; cards: Order[]; total: number };

export default function BoardList({
  lanes,
  showDelivered,
  tight,
  orderItems,
  productById,
  customerOf,
  truckLabel,
  classOf,
  suburbName,
  manualOrder,
  onOpen,
  onMove,
  onPlace,
}: {
  lanes: ListLane[];
  showDelivered: boolean;
  tight: boolean;
  orderItems: Record<string, OrderItem[]>;
  productById: Map<string, Product>;
  customerOf: (o: Order) => Customer | undefined;
  truckLabel: (id: string | null) => string | undefined;
  classOf: (o: Order) => CustomerClass;
  suburbName: (id: string | null) => string;
  manualOrder: boolean;
  onOpen: (o: Order) => void;
  onMove: (id: string, status: OrderStatus) => void;
  onPlace: (laneId: OrderStatus, draggedId: string, before: string | null) => void;
}) {
  const [dragging, setDragging] = useState<{ id: string; from: OrderStatus } | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const shownLanes = lanes.filter((l) => showDelivered || l.id !== "delivered");
  /* The lane titles are written for a column header; in a 150px control
     "Confirmed & preparing" is three dots. */
  const SHORT: Partial<Record<OrderStatus, string>> = { preparing: "Preparing" };
  const stageOptions = LANES.map((l) => ({ value: l.id, label: SHORT[l.id] || l.title }));

  const pad = "8px 12px";
  const th: React.CSSProperties = {
    textAlign: "left",
    padding: pad,
    fontSize: "var(--text-2xs)",
    fontWeight: "var(--weight-semibold)" as any,
    letterSpacing: "var(--tracking-eyebrow)",
    textTransform: "uppercase",
    color: "var(--text-faint)",
    borderBottom: "1px solid var(--border-default)",
    whiteSpace: "nowrap",
  };
  const td: React.CSSProperties = {
    padding: pad,
    verticalAlign: "top",
    borderBottom: "1px solid var(--border-subtle)",
    color: "var(--text-body)",
  };
  const faint: React.CSSProperties = { fontSize: 11, color: "var(--text-faint)" };

  const cols: { key: string; header: string; width?: number }[] = [
    { key: "stage", header: "Stage", width: tight ? 150 : 170 },
    { key: "window", header: "Window", width: tight ? 110 : 130 },
    { key: "truck", header: "Truck", width: tight ? 90 : 110 },
    { key: "goods", header: "Goods", width: tight ? 190 : 240 },
    { key: "address", header: "Address", width: tight ? 160 : 200 },
    { key: "notes", header: "Notes", width: tight ? 150 : 200 },
    { key: "customer", header: "Customer", width: tight ? 140 : 170 },
    ...(tight ? [] : [{ key: "company", header: "Company", width: 170 }]),
    ...(tight ? [] : [{ key: "settlement", header: "Settlement", width: 130 }]),
  ];

  /* Who placed the order: the ordering contact where one was recorded, else
     the person the record is for, else the walk-in name. The company is its
     own column, so a contact at a business reads as the person, not the firm. */
  const whoOf = (o: Order, c: Customer | undefined) => {
    const contact = (o.contact_id && c?.contacts.find((x) => x.id === o.contact_id)) || null;
    if (contact) return contact.name;
    if (c && c.entity === "Individual") return c.name;
    if (c?.contacts[0]) return c.contacts[0].name;
    return c?.name || o.walk_in_name || "Walk-in";
  };
  const companyOf = (c: Customer | undefined, who: string) =>
    c && c.entity !== "Individual" && c.name !== who ? c.name : "";

  const rows = shownLanes.flatMap((lane) => lane.cards.map((o) => ({ lane, o })));

  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "var(--text-sm)" }}>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c.key} style={{ ...th, width: c.width }}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 && (
          <tr>
            <td colSpan={cols.length} style={{ padding: "28px 12px", textAlign: "center", color: "var(--text-faint)" }}>
              {showDelivered ? "Nothing on the board" : "Nothing on the board that is not already delivered"}
            </td>
          </tr>
        )}
        {rows.map(({ lane, o }) => {
          const c = customerOf(o);
          const items = orderItems[o.id] || [];
          const cls = classOf(o);
          const who = whoOf(o, c);
          const company = companyOf(c, who);
          const truck = truckLabel(o.truck_id);
          const settle = o.payment_method ? PAYMENT_METHOD_LABEL[o.payment_method] || o.payment_method : "—";
          const isDragged = dragging?.id === o.id;
          const delivery = o.method === "delivery";
          const suburb = delivery ? suburbName(o.suburb_id) : "";
          return (
            <tr
              key={o.id}
              draggable
              onDragStart={() => setDragging({ id: o.id, from: lane.id })}
              onDragEnd={() => {
                setDragging(null);
                setDropBefore(null);
              }}
              onDragOver={(e) => {
                if (!dragging || dragging.id === o.id) return;
                e.preventDefault();
                setDropBefore(o.id);
              }}
              onDragLeave={() => setDropBefore((d) => (d === o.id ? null : d))}
              onDrop={(e) => {
                if (!dragging || dragging.id === o.id) return;
                e.preventDefault();
                /* Dropped on a row in another stage: the order changes stage
                   and lands where it was dropped. Same stage: just the place. */
                if (dragging.from !== lane.id) onMove(dragging.id, lane.id);
                if (manualOrder) onPlace(lane.id, dragging.id, o.id);
                setDragging(null);
                setDropBefore(null);
              }}
              onClick={() => onOpen(o)}
              onMouseEnter={() => setHover(o.id)}
              onMouseLeave={() => setHover((h) => (h === o.id ? null : h))}
              style={{
                cursor: dragging ? "grabbing" : "pointer",
                opacity: isDragged ? 0.35 : 1,
                background: hover === o.id && !dragging ? "var(--surface-raised)" : "transparent",
                boxShadow: dropBefore === o.id && dragging ? "inset 0 2px 0 0 var(--brand-primary)" : undefined,
                transition: "background-color var(--duration-fast) var(--ease-standard)",
              }}
            >
              {/* Stage — a control, so the row click stays out of it. */}
              <td style={td} onClick={(e) => e.stopPropagation()}>
                <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                  <span title={lane.title} style={{ width: 8, height: 8, borderRadius: 99, flexShrink: 0, background: lane.accent }} />
                  <Select
                    size="sm"
                    options={stageOptions}
                    value={lane.id}
                    onChange={(e: any) => {
                      const next = e.target.value as OrderStatus;
                      if (next !== lane.id) onMove(o.id, next);
                    }}
                    style={{ flex: 1, minWidth: 0 }}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4, paddingLeft: 15 }}>
                  <span
                    className="tabular"
                    title="Order number"
                    style={{
                      fontFamily: "var(--font-numeric)",
                      fontSize: 10.5,
                      whiteSpace: "nowrap",
                      color: "var(--text-faint)",
                      background: "var(--surface-raised)",
                      border: "1px solid var(--border-subtle)",
                      borderRadius: 4,
                      padding: "0 5px",
                      lineHeight: "16px",
                    }}
                  >
                    {o.order_number}
                  </span>
                  {o.status === "requested" && (
                    <Badge tone="warning" size="sm">
                      Unconfirmed
                    </Badge>
                  )}
                </div>
              </td>

              <td style={td}>
                <div style={{ color: "var(--text-primary)", whiteSpace: "nowrap" }}>{o.delivery_window || "—"}</div>
                <div style={{ ...faint, whiteSpace: "nowrap", marginTop: 2 }}>{shortDate(o.delivery_date) || "No date"}</div>
              </td>

              <td style={{ ...td, color: truck ? "var(--text-body)" : "var(--text-faint)", whiteSpace: "nowrap" }}>
                {truck || "Unassigned"}
              </td>

              {/* Goods — one line per item, bold: the truck is chosen off this. */}
              <td style={{ ...td, fontWeight: 600, color: "var(--text-primary)", lineHeight: 1.45 }}>
                {items.length === 0 && <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>No items</span>}
                {items.map((i) => {
                  const p = i.product_id ? productById.get(i.product_id) : undefined;
                  return (
                    <div key={i.id} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: tight ? 190 : 260 }}>
                      {qtyText(Number(i.qty), p?.unit || "each")} {lineName(p, i.variant_id, i.description)}
                      {i.backordered ? " (backorder)" : ""}
                    </div>
                  );
                })}
              </td>

              {/* Address — street then suburb, no postcode; drivers know the suburb. */}
              <td style={{ ...td, fontWeight: 600, color: "var(--text-primary)", lineHeight: 1.45 }}>
                {delivery ? (
                  <>
                    <div title={o.street || undefined} style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: tight ? 160 : 220 }}>
                      {o.street || <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>No street</span>}
                    </div>
                    {suburb && <div>{suburb}</div>}
                  </>
                ) : (
                  <span style={{ fontWeight: 400, color: "var(--text-faint)" }}>Yard collection</span>
                )}
              </td>

              <td style={{ ...td, whiteSpace: "normal" }}>
                <NotesCell delivery={o.delivery_notes} order={o.order_notes} />
              </td>

              <td style={td}>
                <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                  <span
                    title={`${CLASS_STYLE[cls].label} customer`}
                    style={{ width: 3, alignSelf: "stretch", minHeight: 14, borderRadius: 2, flexShrink: 0, background: CLASS_STYLE[cls].colour }}
                  />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{who}</span>
                </span>
                {tight && company && <div style={{ ...faint, marginTop: 2, paddingLeft: 9 }}>{company}</div>}
              </td>

              {!tight && <td style={{ ...td, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 170 }}>{company}</td>}

              {!tight && (
                <td style={{ ...td, whiteSpace: "nowrap" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <span style={{ color: o.payment_method ? "var(--text-body)" : "var(--text-faint)" }}>{settle}</span>
                    {o.payment_status === "paid" && (
                      <Badge tone="success" size="sm">
                        Paid
                      </Badge>
                    )}
                  </span>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
