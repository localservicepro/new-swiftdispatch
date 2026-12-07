import React, { useEffect, useState } from "react";
import { Input, Select, Tabs } from "../design-system/components.js";
import { AUD } from "../lib/domain";
import type { Order } from "../lib/types";

/* A discount or amendment on an order that already exists (row 201). The
   new-order screen has had this since the start; the order panel showed the
   adjustment but gave no way to put one on or take one off, so a price agreed
   after the order was taken meant deleting the order and starting again.

   Same shape as the new-order control: direction, amount, and whether the
   amount is dollars or a percentage of the goods. Written when the box is
   left or Enter is pressed, and when the direction or type changes, not on
   every keystroke. */
export default function AdjustmentEditor({
  order,
  goods,
  onSave,
}: {
  order: Pick<Order, "id" | "adjustment_type" | "adjustment_value">;
  goods: number;
  onSave: (patch: { adjustment_type: "percent" | "amount" | null; adjustment_value: number | null }) => void;
}) {
  const stored = Number(order.adjustment_value) || 0;
  const [direction, setDirection] = useState<"discount" | "surcharge">(stored > 0 ? "surcharge" : "discount");
  const [type, setType] = useState<"Amount" | "Percent">(order.adjustment_type === "percent" ? "Percent" : "Amount");
  const [value, setValue] = useState(stored ? String(Math.abs(stored)) : "");

  /* Another screen, or another person, changed it. */
  useEffect(() => {
    const v = Number(order.adjustment_value) || 0;
    setDirection(v > 0 ? "surcharge" : v < 0 ? "discount" : direction);
    setType(order.adjustment_type === "percent" ? "Percent" : "Amount");
    setValue(v ? String(Math.abs(v)) : "");
  }, [order.id, order.adjustment_type, order.adjustment_value]); // eslint-disable-line react-hooks/exhaustive-deps

  const num = parseFloat(value) || 0;
  const commit = (dir = direction, ty = type, val = num) => {
    const signed = dir === "surcharge" ? val : -val;
    const next = val > 0 ? { adjustment_type: (ty === "Percent" ? "percent" : "amount") as "percent" | "amount", adjustment_value: signed } : { adjustment_type: null, adjustment_value: null };
    if (next.adjustment_type === (order.adjustment_type || null) && (next.adjustment_value ?? null) === (stored || null)) return;
    onSave(next);
  };

  const effect = type === "Percent" ? Math.round(goods * num) / 100 : num;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <Tabs
        items={[
          { id: "discount", label: "Discount" },
          { id: "surcharge", label: "Amendment" },
        ]}
        activeId={direction}
        onSelect={(id: string) => {
          const d = id as "discount" | "surcharge";
          setDirection(d);
          commit(d);
        }}
        variant="segmented"
        fullWidth
      />
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 100 }}>
          <Input
            size="sm"
            label="Adjustment"
            aria-label="Adjustment value"
            value={value}
            placeholder="0"
            onChange={(e: any) => setValue(e.target.value.replace(/[^0-9.]/g, ""))}
            onBlur={() => commit()}
            onKeyDown={(e: any) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
          />
        </div>
        <Select
          size="sm"
          label="Type"
          options={["Amount", "Percent"]}
          value={type}
          onChange={(e: any) => {
            const next = e.target.value as "Percent" | "Amount";
            if (next === type) return;
            /* Keep the same adjustment, express it the other way. */
            let v = num;
            if (num > 0 && goods > 0) {
              v = Math.round((next === "Amount" ? (goods * num) / 100 : (num / goods) * 100) * 100) / 100;
              setValue(String(v));
            }
            setType(next);
            commit(direction, next, v);
          }}
          style={{ width: 118, flexShrink: 0 }}
        />
      </div>
      <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
        {num > 0
          ? `${direction === "discount" ? "Takes" : "Adds"} ${AUD(effect)} ${direction === "discount" ? "off" : "to"} the goods. Saved when you leave the box.`
          : "Leave at 0 for no adjustment."}
      </div>
    </div>
  );
}
