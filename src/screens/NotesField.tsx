import React, { useMemo } from "react";
import { Textarea } from "../design-system/components.js";
import { useApp } from "../store/store";

/* A notes box that offers the yard's own stock phrases.

   The same handful of lines go on order after order — "Small truck", "Leave
   at the gate", "Call on approach" — and row 239 asked for them to be offered
   as you type, the way a browser offers what you typed before. The browser's
   own autofill was taken off these fields on purpose (it clutters the screen
   and offers addresses), so the suggestions come from the notes already on
   the orders in the store: a line that has been written more than once is a
   phrase worth offering.

   The chips under the box show the most-used phrases, narrowed by whatever is
   on the line being typed. Clicking one finishes that line. Nothing pops over
   the field, so nothing gets in the way of just typing. */
export default function NotesField({
  value,
  onChange,
  field,
  ...rest
}: {
  value: string;
  onChange: (v: string) => void;
  /* Which note the phrases are drawn from. */
  field: "order_notes" | "delivery_notes";
  [k: string]: any;
}) {
  const orders = useApp((s) => s.orders);

  const phrases = useMemo(() => {
    const counts = new Map<string, { text: string; n: number }>();
    for (const o of orders) {
      const text = o[field];
      if (!text) continue;
      for (const raw of String(text).split(/\r?\n/)) {
        const line = raw.trim().replace(/\s+/g, " ");
        if (line.length < 3 || line.length > 60) continue;
        /* System-written lines are not phrases anyone types. */
        if (/^(placed over stop credit|yard sale|taken from quote)/i.test(line)) continue;
        const key = line.toLowerCase();
        const hit = counts.get(key);
        if (hit) hit.n += 1;
        else counts.set(key, { text: line, n: 1 });
      }
    }
    return [...counts.values()].filter((p) => p.n >= 2).sort((a, b) => b.n - a.n || a.text.localeCompare(b.text));
  }, [orders, field]);

  /* The line the cursor is on is the one being completed. */
  const lines = value.split("\n");
  const fragment = (lines[lines.length - 1] || "").trim().toLowerCase();
  const offered = useMemo(() => {
    const pool = fragment ? phrases.filter((p) => p.text.toLowerCase().includes(fragment) && p.text.toLowerCase() !== fragment) : phrases;
    return pool.slice(0, 6);
  }, [phrases, fragment]);

  const use = (text: string) => {
    const next = [...lines];
    next[next.length - 1] = text;
    onChange(next.join("\n"));
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <Textarea {...rest} value={value} onChange={(v: any) => onChange(typeof v === "string" ? v : v.target.value)} />
      {offered.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }} aria-label="Suggested notes">
          {offered.map((p) => (
            <button
              key={p.text}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => use(p.text)}
              title={`Used on ${p.n} orders`}
              style={{
                cursor: "pointer",
                font: "inherit",
                fontSize: 11,
                lineHeight: 1,
                padding: "5px 8px",
                borderRadius: 999,
                border: "1px solid var(--border-subtle)",
                background: "var(--surface-raised)",
                color: "var(--text-muted)",
                maxWidth: 220,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {p.text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
