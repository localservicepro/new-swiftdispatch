import React, { useEffect, useState } from "react";
import { useApp } from "../store/store";
import { AUD, canOpenAccounts, suburbRate } from "../lib/domain";
import AddressSearch from "./AddressSearch";
import SuburbSearch from "./SuburbSearch";
import { createCustomer, findIntake, isIntakeCode, openIntakes, showIntakeCode } from "../data/api";
import type { Customer, CustomerIntake } from "../lib/types";
import { Button, Icon, Input, Select, Switch, Tabs } from "../design-system/components.js";

/* Adding a customer.

   It lived inside the Customers screen, which meant the only way to put a new
   name on an order was to leave the order, go to Customers, add them, and come
   back — and most orders at this yard are for someone not yet on file. It is
   the same form either way; it just needed to be openable from both places.

   The form used to start with "person, sole trader or company?", and the
   fields changed under you when you changed your mind: a business name typed
   under Company vanished when you switched to Person. Now the details come
   first — who to call, the business if there is one, where deliveries go —
   and who they are is settled at the end (the 24 Nov meeting). Nothing is
   thrown away by switching.

   The same details can arrive already typed: a customer who filled in the
   intake page (#/intake) has a short code, and typing it here fills the form. */

/* What was typed into the customer search before "Add them as a new
   customer" was pressed: an intake code looks itself up, a phone number lands
   in the phone field, anything else in the name (row 190). */
export type NewCustomerSeed = { name?: string; phone?: string; code?: string };
export const seedFromSearch = (typed: string): NewCustomerSeed => {
  const t = typed.trim();
  if (!t) return {};
  if (/[A-Za-z]/.test(t) && isIntakeCode(t)) return { code: t };
  return /^[\d\s()+-]{6,}$/.test(t) ? { phone: t } : { name: t };
};

type Kind = "Individual" | "Company";
type Settle = "Prepaid" | "C.O.D" | "Card On File" | "Account" | "7 Day Account";

const ago = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};

export default function NewCustomerModal({ onClose, onCreated, seed }: { onClose: () => void; onCreated: (c: Customer) => void; seed?: NewCustomerSeed }) {
  const app = useApp();
  const mayOpen = canOpenAccounts(app.user, app.team);
  const [n2, setN2] = useState({
    name: seed?.name || "",
    phone: seed?.phone || "",
    email: "",
    company: "",
    tradingAs: "",
    abn: "",
    street: "",
    suburbId: "",
    kind: "Individual" as Kind,
    /* Set once someone has chosen explicitly; until then a business name
       typed in makes it a company. */
    kindChosen: false,
    /* Prepaid for everyone until someone says otherwise (row 191): an
       account is approved, not defaulted into. */
    billing: "Prepaid" as Settle,
    terms: "30",
    limit: "10000",
    poRequired: false,
  });
  const patch = (p: Partial<typeof n2>) => setN2((s) => ({ ...s, ...p }));
  const suburbName = (id: string) => app.suburbs.find((s) => s.id === id)?.name || "";

  /* Intake lookup. */
  const [code, setCode] = useState(seed?.code || "");
  const [intake, setIntake] = useState<CustomerIntake | null>(null);
  const [codeState, setCodeState] = useState<"" | "looking" | "missing" | "used">("");
  const [waiting, setWaiting] = useState<CustomerIntake[]>([]);

  const applyIntake = (it: CustomerIntake) => {
    const suburb = it.suburb ? app.suburbs.find((s) => s.name.toLowerCase() === it.suburb!.trim().toLowerCase() || s.postcode === it.suburb!.trim()) : undefined;
    setIntake(it);
    setCode(showIntakeCode(it.code));
    setCodeState(it.used_at ? "used" : "");
    patch({
      name: it.name,
      phone: it.phone || "",
      email: it.email || "",
      company: it.company || "",
      tradingAs: it.trading_as || "",
      abn: it.abn || "",
      street: it.street || "",
      suburbId: suburb?.id || "",
      kind: it.kind === "company" || it.company ? "Company" : "Individual",
      kindChosen: true,
    });
  };

  const lookUp = async (typed: string) => {
    if (!isIntakeCode(typed)) return;
    setCodeState("looking");
    const it = await findIntake(typed);
    if (!it) {
      setIntake(null);
      setCodeState("missing");
      return;
    }
    applyIntake(it);
  };

  useEffect(() => {
    void openIntakes().then(setWaiting);
    if (seed?.code) void lookUp(seed.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Escape closes; a click on the backdrop does not (row 192). The card is
     narrow and a stray click beside it threw away a half-filled form. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const isCompany = n2.kind === "Company";
  const onAccount = n2.billing === "Account" || n2.billing === "7 Day Account";
  /* Only a company can be put on account, and only by someone allowed to open
     one (row 193). Switching to a person drops an account choice. */
  const accountsOffered = isCompany && mayOpen;
  const settleOptions: Settle[] = accountsOffered ? ["Prepaid", "C.O.D", "Card On File", "Account", "7 Day Account"] : ["Prepaid", "C.O.D", "Card On File"];
  const chooseKind = (kind: Kind) => patch({ kind, kindChosen: true, billing: kind === "Individual" && onAccount ? "Prepaid" : n2.billing });

  const canSave = isCompany ? !!n2.company.trim() : !!n2.name.trim();
  const intakeLink = `${window.location.origin}${window.location.pathname}#/intake`;

  const save = () => {
    void createCustomer({
      kind: n2.kind,
      name: (isCompany ? n2.company : n2.name).trim(),
      abn: isCompany ? n2.abn.trim() : "",
      tradingAs: isCompany ? n2.tradingAs.trim() : "",
      contact: n2.name.trim(),
      phone: n2.phone.trim(),
      email: n2.email.trim(),
      billing: onAccount ? "Account" : "Prepaid",
      termsDays: n2.billing === "7 Day Account" ? 7 : Number(n2.terms),
      cardOnFile: n2.billing === "Card On File",
      codDefault: n2.billing === "C.O.D",
      poRequired: isCompany && n2.poRequired,
      limit: Number(n2.limit) || 0,
      street: n2.street.trim(),
      suburbId: n2.suburbId || null,
      intakeId: intake && !intake.used_at ? intake.id : null,
    }).then((c) => {
      if (c) onCreated(c);
    });
    onClose();
  };

  const section = (title: string, hint?: string) => (
    <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 2 }}>
      <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".08em", color: "var(--text-faint)" }}>{title}</div>
      {hint && <div style={{ fontSize: 11, color: "var(--text-faint)" }}>{hint}</div>}
    </div>
  );

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 26, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: 24, overflowY: "auto", background: "var(--om-scrim)", backdropFilter: "blur(10px) saturate(140%)" }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(600px,100%)", borderRadius: 16, background: "var(--surface-card)", border: "1px solid var(--border-default)", boxShadow: "var(--om-overlay-shadow)", overflow: "hidden" }}>
        <div style={{ padding: 16, borderBottom: "1px solid var(--border-subtle)" }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>Add a customer</div>
          <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 3 }}>Their details first; whether they are a person or a company comes at the end.</div>
        </div>

        {/* Already filled in on the intake page? */}
        <div style={{ padding: "10px 16px", borderBottom: "1px solid var(--border-subtle)", background: "var(--bg-sunken)", display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 160px" }}>
              <Input
                size="sm"
                label="Reference code from the intake form"
                mono
                value={code}
                onChange={(e: any) => {
                  setCode(e.target.value.toUpperCase());
                  setCodeState("");
                }}
                onKeyDown={(e: any) => e.key === "Enter" && void lookUp(code)}
                placeholder="e.g. K7P-4QX"
                error={codeState === "missing" ? "No form with that code." : codeState === "used" ? "That form was already turned into a customer — check they are not on file twice." : undefined}
              />
            </div>
            <Button variant="outline" size="sm" iconLeft="search" disabled={!isIntakeCode(code) || codeState === "looking"} onClick={() => void lookUp(code)}>
              {codeState === "looking" ? "Looking…" : "Fill in"}
            </Button>
          </div>
          {intake && codeState !== "used" && (
            <div style={{ fontSize: 11, color: "var(--feedback-success)" }}>
              Filled from what {intake.name} typed {ago(intake.created_at)}{intake.language && intake.language !== "en" ? ` (in ${intake.language})` : ""}. Check it over, then add them.
            </div>
          )}
          {!intake && waiting.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Filled in and waiting:</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {waiting.slice(0, 6).map((it) => (
                  <div
                    key={it.id}
                    onClick={() => applyIntake(it)}
                    title={`Code ${showIntakeCode(it.code)}`}
                    style={{ cursor: "pointer", fontSize: 11, padding: "4px 8px", borderRadius: 999, border: "1px solid var(--border-subtle)", background: "var(--surface-raised)", color: "var(--text-muted)" }}
                  >
                    {it.company ? `${it.name} · ${it.company}` : it.name} <span style={{ color: "var(--text-faint)" }}>· {ago(it.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div style={{ fontSize: 11, color: "var(--text-faint)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span>Customers can type their own details, in their own language, at</span>
            <span className="tabular" style={{ color: "var(--text-muted)" }}>{intakeLink}</span>
            <span
              onClick={() => {
                void navigator.clipboard?.writeText(intakeLink);
                app.toast({ tone: "success", title: "Link copied", description: "Text it to them, or open it on the counter tablet." });
              }}
              style={{ cursor: "pointer", color: "var(--brand-primary)", display: "inline-flex", alignItems: "center", gap: 3 }}
            >
              <Icon name="link" size={11} /> Copy link
            </span>
          </div>
        </div>

        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          {section("Who to call")}
          <Input size="md" label="Full name" value={n2.name} onChange={(e: any) => patch({ name: e.target.value })} placeholder="e.g. Dean Pearce" />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10 }}>
            <Input size="sm" label="Phone (optional)" value={n2.phone} onChange={(e: any) => patch({ phone: e.target.value })} placeholder="0412 000 000" />
            <Input size="sm" label="Email (optional)" value={n2.email} onChange={(e: any) => patch({ email: e.target.value })} placeholder="name@example.com.au" />
          </div>

          {section("Their business", "leave blank for a person")}
          <Input
            size="sm"
            label="Business name"
            value={n2.company}
            onChange={(e: any) => {
              const company = e.target.value;
              /* A business name typed in is as good as choosing Company,
                 until someone says otherwise at the bottom. */
              patch({ company, kind: n2.kindChosen ? n2.kind : company.trim() ? "Company" : "Individual" });
            }}
            placeholder="e.g. Barwon Building Supplies"
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10 }}>
            <Input size="sm" label="Trading as (if different)" value={n2.tradingAs} onChange={(e: any) => patch({ tradingAs: e.target.value })} placeholder="The name on the ute" />
            <Input size="sm" label="ABN (optional)" value={n2.abn} onChange={(e: any) => patch({ abn: e.target.value })} placeholder="00 000 000 000" />
          </div>

          {section("Delivery address", "optional now")}
          <div style={{ display: "flex", flexDirection: "column", gap: 9, padding: 10, borderRadius: 10, border: "1px solid var(--border-subtle)", background: "var(--bg-sunken)" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 8, alignItems: "start" }}>
              {/* The same lookup the order screen uses: type the street then
                  the suburb and it is picked for you. */}
              <AddressSearch
                street={n2.street}
                suburbName={suburbName(n2.suburbId)}
                suburbs={app.suburbs}
                onStreet={(v) => patch({ street: v })}
                onResolved={({ street, suburb }) => patch({ street, suburbId: suburb?.id || "" })}
              />
              <SuburbSearch value={n2.suburbId} suburbs={app.suburbs} onChange={(id) => patch({ suburbId: id || "" })} />
            </div>
            <div style={{ fontSize: 11, color: "var(--text-faint)" }}>
              {n2.suburbId
                ? `Deliveries to ${suburbName(n2.suburbId)} cost ${AUD(suburbRate(n2.suburbId, app.suburbs).fee)}.`
                : intake?.suburb && !n2.suburbId
                  ? `They wrote "${intake.suburb}", which is not a suburb on file — pick the right one.`
                  : "Until a suburb is on file no delivery fee can be worked out, so orders will ask for one."}
            </div>
          </div>

          {section("Set them up as")}
          <Tabs
            items={[
              { id: "Individual", label: "A person", icon: "user" },
              { id: "Company", label: "A company", icon: "building-2" },
            ]}
            activeId={n2.kind}
            onSelect={(id: string) => chooseKind(id as Kind)}
            variant="segmented"
            fullWidth
          />
          <div style={{ fontSize: 11, color: "var(--text-faint)", textWrap: "pretty" as any }}>
            {isCompany
              ? `Invoices go to ${n2.company.trim() || "the business"}; ${n2.name.trim() || "the person above"} is the first contact on it. A company can hold an account.`
              : `${n2.name.trim() || "They"} are the customer. More contacts can be added later. Only a company can be put on account.`}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 10 }}>
            <Select size="sm" label="How they settle" options={settleOptions} value={n2.billing} onChange={(e: any) => patch({ billing: e.target.value })} />
            {onAccount && (
              <Select
                size="sm"
                label="Terms"
                disabled={n2.billing === "7 Day Account"}
                options={[
                  { value: "7", label: "7 days" },
                  { value: "14", label: "14 days" },
                  { value: "30", label: "30 days" },
                ]}
                value={n2.billing === "7 Day Account" ? "7" : n2.terms}
                onChange={(e: any) => patch({ terms: e.target.value })}
              />
            )}
            {onAccount && <Input size="sm" label="Credit limit" value={n2.limit} onChange={(e: any) => patch({ limit: e.target.value.replace(/[^0-9.]/g, "") })} suffix="AUD" />}
          </div>
          {n2.billing === "C.O.D" && (
            <div style={{ fontSize: 11, color: "var(--text-faint)", textWrap: "pretty" as any }}>They pay the driver in cash at the door. New orders will settle cash on delivery unless changed.</div>
          )}
          {n2.billing === "Card On File" && (
            <div style={{ fontSize: 11, color: "var(--text-faint)", textWrap: "pretty" as any }}>You hold a card for them and charge it after delivery. New orders will settle by card on file unless changed.</div>
          )}
          {isCompany && !mayOpen && (
            <div style={{ fontSize: 11, color: "var(--text-faint)", textWrap: "pretty" as any }}>
              Only the office opens accounts. Add them as prepaid; someone with "Can open accounts" on the Team screen can move them onto terms.
            </div>
          )}
          {isCompany && (
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <div style={{ fontSize: 12, color: "var(--text-primary)" }}>
                Requires a purchase order on every order
                <div style={{ fontSize: 11, color: "var(--text-faint)" }}>Create order will ask for a PO before it goes through.</div>
              </div>
              <Switch checked={n2.poRequired} onChange={(v: boolean) => patch({ poRequired: v })} />
            </div>
          )}
        </div>

        <div style={{ padding: "12px 16px", borderTop: "1px solid var(--border-subtle)", display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Button variant="ghost" size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" size="md" iconLeft="check" disabled={!canSave} title={!canSave ? (isCompany ? "A company needs a business name" : "A person needs a name") : undefined} onClick={save}>
            {isCompany ? "Add company" : "Add person"}
          </Button>
        </div>
      </div>
    </div>
  );
}
