import React, { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../design-system/components.js";
import AnchoredPopover from "./AnchoredPopover";
import { pickableSuburbs } from "../lib/domain";
import type { Suburb } from "../lib/types";

/* A suburb field you type into.

   The suburb was a dropdown of several hundred names, and the only way to
   move through a native dropdown is one letter at a time — press B and you
   are at Balwyn, press it again and you are at Bayswater, and Box Hill is a
   dozen presses away. Row 182 asked for a field that searches instead.

   Type any part of the name or the postcode and the list narrows; Enter or a
   click picks. The box always shows the suburb that is actually set, so a
   half-typed search that is abandoned falls back to what it was. Clearing the
   box and leaving it clears the suburb. */
export default function SuburbSearch({
  label = "Suburb",
  value,
  suburbs,
  onChange,
  placeholder = "Type a suburb or postcode",
}: {
  label?: string;
  value: string | null | undefined;
  suburbs: Suburb[];
  onChange: (id: string | null) => void;
  placeholder?: string;
}) {
  const pickable = useMemo(() => pickableSuburbs(suburbs), [suburbs]);
  const current = useMemo(() => suburbs.find((s) => s.id === value) || null, [suburbs, value]);
  const [typed, setTyped] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const shown = typed ?? current?.name ?? "";
  const q = (typed || "").trim().toLowerCase();
  const items = useMemo(() => {
    if (!q) return pickable.slice(0, 60);
    const hits = pickable.filter((s) => s.name.toLowerCase().includes(q) || String(s.postcode || "").startsWith(q));
    hits.sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
    return hits.slice(0, 60);
  }, [pickable, q]);

  useEffect(() => setActive(0), [q]);

  const choose = (s: Suburb) => {
    onChange(s.id);
    setTyped(null);
    setOpen(false);
  };

  /* Leaving the field: a cleared box clears the suburb, a box that exactly
     names one picks it, anything else goes back to what was set. */
  const settle = () => {
    if (typed === null) return;
    const t = typed.trim().toLowerCase();
    if (!t) {
      if (value) onChange(null);
    } else {
      const exact = pickable.find((s) => s.name.toLowerCase() === t);
      if (exact && exact.id !== value) onChange(exact.id);
    }
    setTyped(null);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      const hit = items[active];
      if (open && hit) choose(hit);
      else settle();
    } else if (e.key === "Escape") {
      setTyped(null);
      setOpen(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label style={{ fontSize: 12, fontWeight: 500, color: "var(--text-muted)" }}>{label}</label>
      <div style={{ position: "relative" }}>
        <input
          ref={inputRef}
          value={shown}
          onChange={(e) => {
            setTyped(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setFocus(true);
            setOpen(true);
            /* Select the current name so the first keystroke replaces it. */
            requestAnimationFrame(() => inputRef.current?.select());
          }}
          onBlur={() => {
            setFocus(false);
            settle();
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          aria-label={label}
          style={{
            width: "100%",
            height: 32,
            padding: "0 28px 0 10px",
            borderRadius: 6,
            border: `1px solid ${focus ? "var(--border-accent)" : "var(--border-default)"}`,
            outline: "none",
            background: "var(--surface-input)",
            fontFamily: "inherit",
            fontSize: 13,
            color: "var(--text-primary)",
            boxShadow: focus ? "0 0 0 2px rgba(59,130,246,.25)" : "none",
          }}
        />
        <span style={{ position: "absolute", right: 9, top: 9, pointerEvents: "none", color: "var(--text-faint)" }}>
          <Icon name="search" size={13} />
        </span>
      </div>

      <AnchoredPopover anchorRef={inputRef} open={open && focus && items.length > 0} onClose={() => setOpen(false)} maxHeight={280} role="listbox">
        <div style={{ padding: "4px 0" }}>
          {items.map((s, i) => (
            <div
              key={s.id}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(s);
              }}
              onMouseEnter={() => setActive(i)}
              style={{
                padding: "7px 12px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                background: i === active ? "var(--surface-active)" : "transparent",
              }}
            >
              <span style={{ fontSize: 13, color: s.id === value ? "var(--brand-primary)" : "var(--text-primary)", fontWeight: s.id === value ? 600 : 400 }}>{s.name}</span>
              <span className="tabular" style={{ fontSize: 11, color: "var(--text-faint)" }}>{s.postcode || ""}</span>
            </div>
          ))}
        </div>
      </AnchoredPopover>
      {focus && q && items.length === 0 && (
        <div style={{ fontSize: 11, color: "var(--attention)" }}>No suburb on file matches "{typed?.trim()}". Add it under Suburbs.</div>
      )}
    </div>
  );
}
