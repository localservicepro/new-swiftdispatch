import React, { useEffect, useMemo, useState } from "react";
import { useApp } from "../store/store";
import { useUi } from "../store/ui";
import { AUD, dmy, quoteState, QUOTE_STATE_LABEL, localIso, matchesAllTerms, type QuoteState } from "../lib/domain";
import { QuoteDetail } from "./CustomerQuotes";
import { Button, Card, DataTable, Input, Select } from "../design-system/components.js";

/* Every quote, in one place (row 183).

   Quotes lived under the customer, which is where you look for one customer's
   quotes and nowhere to look for "what did we quote this week". This is the
   same list format as Orders — newest first, search across number, customer
   and PO, narrowed to the ones still standing by default — and New quote
   opens the New order screen in quote mode. Nothing on this screen is booked,
   on the board, or on a statement. */

const FILTERS = ["Still standing", "All", "Open", "Sent", "Accepted", "Converted", "Declined", "Expired"] as const;
type Filter = (typeof FILTERS)[number];
const STANDING: QuoteState[] = ["open", "sent", "accepted"];

export default function Quotes() {
  const ui = useUi();
  const app = useApp();
  const { quotes, customers, suburbs } = app;
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("Still standing");
  /* Arriving from Save quote lands on the quote just written. */
  const [selectedId, setSelectedId] = useState<string | null>(ui.quoteId);
  useEffect(() => {
    if (ui.quoteId) ui.set({ quoteId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const custById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const all = useMemo(
    () => quotes.filter((q) => !q.deleted_at).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [quotes]
  );

  const matched = useMemo(() => {
    const q = query.trim();
    return all.filter((quote) => {
      const st = quoteState(quote);
      if (filter === "Still standing" && !STANDING.includes(st)) return false;
      if (filter !== "All" && filter !== "Still standing" && QUOTE_STATE_LABEL[st] !== filter) return false;
      if (!q) return true;
      const c = custById.get(quote.customer_id);
      const hay = [
        quote.quote_number,
        c?.name,
        quote.po_number,
        ...(c?.contacts || []).map((x) => `${x.name} ${x.phone || ""}`),
        ...(quote.deliveries || []).map((d) => `${d.street || ""} ${suburbs.find((s) => s.id === d.suburbId)?.name || ""}`),
      ]
        .filter(Boolean)
        .join(" ");
      return matchesAllTerms(hay, q);
    });
  }, [all, filter, query, custById, suburbs]);

  const sel = selectedId ? matched.find((q) => q.id === selectedId) || all.find((q) => q.id === selectedId) || null : null;

  const rows = matched.map((q) => {
    const c = custById.get(q.customer_id);
    const where =
      q.method !== "delivery"
        ? "Pickup"
        : [...new Set((q.deliveries || []).map((d) => suburbs.find((s) => s.id === d.suburbId)?.name).filter(Boolean))].join(", ") || "Address TBC";
    return {
      id: q.id,
      number: q.quote_number + (q.revision > 1 ? ` r${q.revision}` : ""),
      date: dmy(localIso(new Date(q.created_at))),
      until: dmy(q.valid_until),
      customer: c?.name || "—",
      where,
      state: QUOTE_STATE_LABEL[quoteState(q)],
      total: AUD(Number(q.quoted_total)),
    };
  });

  const standing = all.filter((q) => STANDING.includes(quoteState(q))).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 240px", minWidth: 0 }}>
          <Input size="sm" icon="search" placeholder="Quote no, customer, PO, address" value={query} onChange={(e: any) => setQuery(e.target.value)} />
        </div>
        <Select size="sm" options={FILTERS as unknown as string[]} value={filter} onChange={(e: any) => setFilter(e.target.value as Filter)} style={{ width: 150, flexShrink: 0 }} />
        <span style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>
          <span className="tabular" style={{ color: "var(--text-primary)", fontWeight: 600 }}>{standing}</span> still standing of{" "}
          <span className="tabular" style={{ color: "var(--text-primary)", fontWeight: 600 }}>{all.length}</span>
        </span>
        <div style={{ flex: 1 }} />
        <Button variant="primary" size="sm" iconLeft="plus" onClick={() => ui.startQuote()}>
          New quote
        </Button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: sel ? "repeat(auto-fit, minmax(380px, 1fr))" : "1fr", gap: 12, alignItems: "start" }}>
        <Card padding="none">
          <div style={{ overflowX: "auto" }}>
            <DataTable
              columns={[
                { key: "number", header: "Quote", mono: true, width: 110 },
                { key: "date", header: "Written", muted: true, width: 100 },
                { key: "until", header: "Valid until", muted: true, width: 100 },
                { key: "customer", header: "Customer" },
                { key: "where", header: "Delivery", muted: true, width: 150 },
                { key: "state", header: "Status", width: 110 },
                { key: "total", header: "Quoted", numeric: true, align: "right", width: 100 },
              ]}
              rows={rows}
              dense
              emptyMessage={all.length ? "No quote matches" : "No quotes yet — press New quote"}
              onRowClick={(row: any) => setSelectedId(row.id === selectedId ? null : row.id)}
            />
          </div>
        </Card>

        {sel && (
          <QuoteDetail
            quote={sel}
            customer={custById.get(sel.customer_id) || null}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}
