import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import DriverPortal from "./driver/DriverPortal";
import CustomerPortal from "./portal/CustomerPortal";
import Intake from "./portal/Intake";
import "./index.css";

/* Hash routing so every surface works on any static host:
   #/driver — driver portal, #/portal — customer portal, #/intake — the
   public new-customer form, anything else — admin. */
const surfaceOf = () =>
  window.location.hash.startsWith("#/driver")
    ? "driver"
    : window.location.hash.startsWith("#/portal")
      ? "portal"
      : window.location.hash.startsWith("#/intake")
        ? "intake"
        : "admin";
const surface = surfaceOf();
window.addEventListener("hashchange", () => {
  if (surfaceOf() !== surface) window.location.reload();
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {surface === "driver" ? <DriverPortal /> : surface === "portal" ? <CustomerPortal /> : surface === "intake" ? <Intake /> : <App />}
  </React.StrictMode>
);
