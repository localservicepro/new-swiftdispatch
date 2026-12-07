import React from "react";
import { useApp } from "./store/store";
import { startLive, stopLive } from "./data/live";
import { SidebarNav, Icon, Button, Tabs, Toast } from "./design-system/components.js";
import { isIntakeCode } from "./data/api";
import Login from "./screens/Login";
import Dashboard from "./screens/Dashboard";
import Board from "./screens/Board";
import NewOrder from "./screens/NewOrder";
import Quotes from "./screens/Quotes";
import Orders from "./screens/Orders";
import Customers from "./screens/Customers";
import Payments from "./screens/Payments";
import Products from "./screens/Products";
import Fleet from "./screens/Fleet";
import Team from "./screens/Team";
import Suburbs from "./screens/Suburbs";
import Reports from "./screens/Reports";
import Settings from "./screens/Settings";
import OrderDrawer from "./screens/OrderDrawer";
import Docs from "./screens/Docs";
import DateWindowPicker from "./screens/DateWindowPicker";
import AppIcon from "./screens/AppIcon";
import { UiProvider, useUi } from "./store/ui";
import { printReceipt, type PrintMode } from "./data/api";
import { useViewport } from "./lib/viewport";

const SCREEN_META: Record<string, [string, string]> = {
  board: ["Dispatch board", "Six stages · sorted by delivery time, oldest booking first"],
  neworder: ["New order", "Items first, then delivery and payment"],
  quotes: ["Quotes", "Every quote written up, newest first — nothing here is booked or billed"],
  orders: ["Orders", "Click a row to open it beside the list"],
  dashboard: ["Dashboard", "Live operations overview"],
  customers: ["Customers", "People and companies, and how each one settles"],
  payments: ["Payments", "Ledger, statements and MYOB"],
  products: ["Products", "Catalogue, stock and specials"],
  fleet: ["Fleet", "Trucks and who is driving them today"],
  team: ["Team", "Who can see what, and who is driving today"],
  suburbs: ["Suburbs", "Delivery areas and the rate each one charges"],
  reports: ["Reports", "Product sales by customer"],
  settings: ["Settings", "Business details, integrations and documents"],
};

function Shell() {
  const ui = useUi();
  const user = useApp((s) => s.user);
  const theme = useApp((s) => s.theme);
  const setTheme = useApp((s) => s.setTheme);
  const live = useApp((s) => s.live);
  const business = useApp((s) => s.business);
  const toasts = useApp((s) => s.toasts);
  const dismissToast = useApp((s) => s.dismissToast);
  const boardCount = useApp(
    (s) => s.orders.filter((o) => !o.deleted_at && o.kind !== "master" && !["delivered", "cancelled"].includes(o.status)).length
  );
  const unpaidCount = useApp((s) => s.payments.filter((p) => p.status === "pending" || p.status === "failed").length);

  const nav = ui.nav;
  const [title, subtitle] = SCREEN_META[nav] || SCREEN_META.board;
  const { narrow, tight } = useViewport();

  /* Live updates for as long as someone is signed in. Shell only exists
     while there is a user, so mounting it is the sign-in and unmounting it
     the sign-out. */
  React.useEffect(() => {
    startLive();
    return () => stopLive();
  }, []);

  /* Two copies of the app side by side on one monitor is how several people
     here work, and 250px of navigation in a 680px window is a third of the
     screen spent on a menu. It folds to icons on its own below the breakpoint
     and unfolds again when there is room — and in between, whatever you last
     chose by hand is what you get, because a preference should not be undone by
     a window that never changed size. */
  const manualCollapse = React.useRef<boolean | null>(null);
  React.useEffect(() => {
    if (narrow) ui.set({ collapsed: true });
    else ui.set({ collapsed: manualCollapse.current ?? false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [narrow]);
  const toggleCollapse = () => {
    const next = !ui.collapsed;
    if (!narrow) manualCollapse.current = next;
    ui.set({ collapsed: next });
  };
  /* Lives here rather than in the ui store: nothing outside the shell opens it,
     and it should not survive a navigation the way an in-progress order does. */
  const [docsOpen, setDocsOpen] = React.useState(false);

  const navItems = [
    { section: "Operate" },
    { id: "dashboard", label: "Dashboard", icon: "layout-dashboard" },
    { id: "board", label: "Dispatch board", icon: "target", badge: boardCount || undefined },
    { id: "orders", label: "Orders", icon: "shopping-cart" },
    { id: "fleet", label: "Fleet", icon: "truck" },
    { id: "team", label: "Team", icon: "users-round" },
    { id: "suburbs", label: "Suburbs", icon: "map-pin" },
    { section: "Sell" },
    { id: "neworder", label: "New order", icon: "plus" },
    { id: "quotes", label: "Quotes", icon: "file-text" },
    { id: "customers", label: "Customers", icon: "users" },
    { id: "products", label: "Products", icon: "package" },
    { section: "Money" },
    { id: "payments", label: "Payments", icon: "credit-card", badge: unpaidCount || undefined },
    { id: "reports", label: "Reports", icon: "chart-column" },
    { section: "Setup" },
    { id: "settings", label: "Settings", icon: "settings" },
  ];

  return (
    <div
      data-theme={theme}
      style={{
        position: "relative",
        display: "flex",
        width: "100%",
        height: "100vh",
        minHeight: 600,
        overflow: "hidden",
        background: "var(--bg-app)",
        color: "var(--text-body)",
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 14,
        letterSpacing: "-0.011em",
      }}
    >
      <SidebarNav
        items={navItems}
        activeId={nav}
        onSelect={(id: string) => ui.navigateTo(id)}
        collapsed={ui.collapsed}
        brandName="SwiftDispatch Pro"
        brandSub={business?.name || "Order desk & dispatch"}
        logoSrc="/swiftdispatch-mark.png"
        style={{ flexShrink: 0, height: "100%", position: "relative", zIndex: 3 }}
      />

      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        {/* Top bar */}
        <div
          style={{
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            padding: "10px 16px",
            minHeight: 56,
            boxSizing: "border-box",
            background: "var(--om-topbar)",
            backdropFilter: "blur(10px) saturate(140%)",
            borderBottom: "1px solid var(--border-subtle)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
            <div
              onClick={toggleCollapse}
              title={ui.collapsed ? "Show the navigation labels" : "Collapse navigation"}
              style={{
                cursor: "pointer",
                width: 28,
                height: 28,
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 6,
                border: "1px solid var(--border-subtle)",
                color: "var(--text-muted)",
              }}
            >
              <Icon name="list-filter" size={14} />
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 16,
                  fontWeight: 600,
                  color: "var(--text-primary)",
                  letterSpacing: "-0.02em",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {title}
              </div>
              {!narrow && (
                <div
                  style={{
                    fontSize: 12,
                    color: "var(--text-faint)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {subtitle}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
            <div
              onClick={() => setDocsOpen(true)}
              title="Handbook — how each part of the app works"
              style={{
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
                height: 32,
                padding: "0 10px",
                flexShrink: 0,
                borderRadius: 6,
                border: "1px solid var(--border-subtle)",
                background: "var(--surface-raised)",
                color: "var(--text-muted)",
                fontSize: 12,
              }}
            >
              <AppIcon name="book-open" size={14} />
              {!narrow && "Handbook"}
            </div>
            <div
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
              title={theme === "light" ? "Switch to dark" : "Switch to light"}
              style={{
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
                height: 32,
                padding: "0 10px",
                flexShrink: 0,
                borderRadius: 6,
                border: "1px solid var(--border-subtle)",
                background: "var(--surface-raised)",
                color: "var(--text-muted)",
                fontSize: 12,
              }}
            >
              <Icon name={theme === "light" ? "sun" : "moon"} size={14} />
              {!narrow && (theme === "light" ? "Light" : "Dark")}
            </div>
            {!narrow && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  fontSize: 11,
                  textTransform: "uppercase",
                  letterSpacing: ".09em",
                  color: "var(--text-faint)",
                  paddingRight: 6,
                }}
              >
                {/* Green while the live channel is up; amber while it is
                    reconnecting. Until live updates existed this dot was
                    decoration. */}
                <span style={{ width: 6, height: 6, borderRadius: "50%", background: live ? "var(--feedback-success)" : "var(--feedback-warning)" }} />
                {live ? "Live" : "Reconnecting"}
              </div>
            )}
            <CodeEntry tight={tight} onCode={(c) => ui.startOrderFromCode(c)} />
            <Button variant="secondary" size="sm" iconLeft="zap" title="Yard sale" onClick={() => ui.startYardSale()}>
              {tight ? "" : "Yard sale"}
            </Button>
            <Button variant="primary" size="sm" iconLeft="plus" title="New order" onClick={() => ui.startOrder()}>
              {tight ? "" : "New order"}
            </Button>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                paddingLeft: 8,
                borderLeft: "1px solid var(--border-subtle)",
              }}
            >
              {!narrow && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{user?.name}</span>}
              <div
                onClick={() => useApp.getState().logout()}
                title="Sign out"
                style={{
                  cursor: "pointer",
                  width: 30,
                  height: 30,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 6,
                  border: "1px solid var(--border-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                <Icon name="log-out" size={14} />
              </div>
            </div>
          </div>
        </div>

        <div style={{ flex: 1, overflow: "auto", padding: tight ? 10 : 16 }}>
          {nav === "dashboard" && <Dashboard />}
          {nav === "board" && <Board />}
          {nav === "neworder" && <NewOrder />}
          {nav === "quotes" && <Quotes />}
          {nav === "orders" && <Orders />}
          {nav === "customers" && <Customers />}
          {nav === "payments" && <Payments />}
          {nav === "products" && <Products />}
          {nav === "fleet" && <Fleet />}
          {nav === "team" && <Team />}
          {nav === "suburbs" && <Suburbs />}
          {nav === "reports" && <Reports />}
          {nav === "settings" && <Settings />}
        </div>
      </div>

      <OrderDrawer />
      {/* One date & window picker for the whole app — the new-order screen and
          the order drawer both open this one. */}
      <DateWindowPicker />
      {docsOpen && <Docs nav={nav} onClose={() => setDocsOpen(false)} />}
      <PendingNavModal />
      <PrintPromptModal />

      {/* Toasts */}
      <div
        style={{
          position: "absolute",
          right: 16,
          bottom: 16,
          zIndex: 40,
          display: "flex",
          flexDirection: "column",
          gap: 8,
          width: 360,
          maxWidth: "calc(100% - 32px)",
        }}
      >
        {toasts.map((t) => (
          <Toast key={t.id} tone={t.tone} title={t.title} description={t.description} onDismiss={() => dismissToast(t.id)} />
        ))}
      </div>
    </div>
  );
}

/* Raised the moment an order is created, so the tax invoice can be printed
   carrying its real number rather than a "not yet created" placeholder. Skipping
   is a first-class answer — plenty of orders never need a printed docket, and
   Print receipt on the order does the same job later. */
function PrintPromptModal() {
  const ui = useUi();
  const [mode, setMode] = React.useState<PrintMode>("separate");
  const p = ui.printPrompt;
  if (!p) return null;
  const close = () => ui.set({ printPrompt: null });

  return (
    <div
      onClick={close}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 30,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "rgba(6,7,15,.72)",
        backdropFilter: "blur(10px) saturate(140%)",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(460px,100%)",
          borderRadius: 16,
          background: "var(--surface-card)",
          border: "1px solid var(--border-default)",
          boxShadow: "0 24px 64px rgba(0,0,0,.6)",
        }}
      >
        <div style={{ padding: "16px 16px 0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="badge-check" size={15} color="var(--feedback-success)" />
            <span style={{ fontFamily: "'JetBrains Mono',monospace", fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>
              {p.orderNumber}
            </span>
            <span style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>created</span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 6, textWrap: "pretty" as any }}>
            {p.splits > 1
              ? `${p.splits} deliveries under one master order. Print the tax invoice now, or skip and print it later from the order.`
              : "Print the tax invoice now, or skip and print it later from the order."}
          </div>
        </div>

        {p.splits > 1 && (
          <div style={{ padding: "14px 16px 0" }}>
            <Tabs
              items={[
                { id: "separate", label: `One per delivery — ${p.splits} pages` },
                { id: "combined", label: "One invoice for the lot" },
              ]}
              activeId={mode}
              onSelect={(id: string) => setMode(id as PrintMode)}
              variant="segmented"
              fullWidth
            />
          </div>
        )}

        <div style={{ padding: 16, display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Button variant="ghost" size="md" onClick={close}>
            Skip
          </Button>
          <Button
            variant="primary"
            size="md"
            iconLeft="printer"
            onClick={() => {
              printReceipt(p.orderId, mode);
              close();
            }}
          >
            Print tax invoice
          </Button>
        </div>
      </div>
    </div>
  );
}

function PendingNavModal() {
  const ui = useUi();
  if (!ui.pendingNav) return null;
  return (
    <div
      onClick={() => ui.set({ pendingNav: null })}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 25,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        background: "rgba(6,7,15,.72)",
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
          boxShadow: "0 24px 64px rgba(0,0,0,.6)",
        }}
      >
        <div style={{ padding: "16px 16px 0" }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)" }}>Save this order for later?</div>
          <div style={{ fontSize: 12, color: "var(--text-faint)", marginTop: 6, textWrap: "pretty" as any }}>
            You have unsaved changes. Save your progress and resume later, or discard and start fresh next time.
          </div>
        </div>
        <div style={{ padding: 16, display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <Button variant="ghost" size="md" onClick={() => ui.set({ pendingNav: null })}>
            Keep editing
          </Button>
          <Button variant="danger" size="md" onClick={() => ui.discardOrder()}>
            Discard
          </Button>
          <Button variant="primary" size="md" onClick={() => ui.saveOrderForLater()}>
            Save for later
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const user = useApp((s) => s.user);
  const theme = useApp((s) => s.theme);
  if (!user)
    return (
      <div data-theme={theme} style={{ height: "100vh", background: "var(--bg-app)" }}>
        <Login />
      </div>
    );
  return (
    <UiProvider>
      <Shell />
    </UiProvider>
  );
}


/* The reference code from the tablet, typed where the counter already is
   (the top bar) rather than under Customers. A small search-style field:
   six characters, Enter, and a new order opens with Add a customer already
   filled in. On a narrow screen it folds to a button that opens the field. */
function CodeEntry({ tight, onCode }: { tight: boolean; onCode: (code: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [focus, setFocus] = React.useState(false);
  const ref = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const ready = isIntakeCode(code);
  const go = () => {
    if (!ready) return;
    onCode(code.replace(/[-\s]/g, "").toUpperCase());
    setCode("");
    setOpen(false);
    inputRef.current?.blur();
  };
  const field = (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        height: 32,
        padding: "0 6px 0 10px",
        borderRadius: 8,
        border: `1px solid ${focus ? "var(--border-accent)" : "var(--border-default)"}`,
        background: "var(--surface-raised)",
        boxShadow: focus ? "0 0 0 3px color-mix(in srgb, var(--brand-primary) 18%, transparent)" : "none",
        width: tight ? "100%" : 176,
      }}
    >
      <Icon name="badge-check" size={14} color={ready ? "var(--brand-primary)" : "var(--text-faint)"} />
      <input
        ref={inputRef}
        autoFocus={tight}
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        onKeyDown={(e) => {
          if (e.key === "Enter") go();
          if (e.key === "Escape") setCode("");
        }}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        placeholder="Code, then Enter"
        aria-label="Reference code"
        title="The customer's reference code from the tablet — type it and press Enter to start their order"
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        style={{
          flex: 1,
          minWidth: 0,
          font: "inherit",
          fontSize: 13,
          fontFamily: code ? "'JetBrains Mono', monospace" : "inherit",
          letterSpacing: code ? ".1em" : 0,
          border: "none",
          outline: "none",
          background: "transparent",
          color: "var(--text-primary)",
          padding: 0,
        }}
      />
      <button
        type="button"
        onClick={go}
        disabled={!ready}
        title="Start their order"
        aria-label="Start their order"
        style={{
          cursor: ready ? "pointer" : "default",
          width: 22,
          height: 22,
          borderRadius: 6,
          border: "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: ready ? "var(--brand-primary)" : "transparent",
          color: ready ? "#fff" : "var(--text-faint)",
          padding: 0,
        }}
      >
        <Icon name="arrow-right" size={13} />
      </button>
    </div>
  );
  if (!tight) return field;
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <Button variant="secondary" size="sm" iconLeft="badge-check" title="Customer's reference code from the tablet" onClick={() => setOpen((o) => !o)} />
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            right: 0,
            zIndex: 40,
            width: 240,
            padding: 8,
            borderRadius: 10,
            background: "var(--surface-raised)",
            border: "1px solid var(--border-default)",
            boxShadow: "0 8px 24px rgba(0,0,0,.18)",
          }}
        >
          {field}
        </div>
      )}
    </div>
  );
}
