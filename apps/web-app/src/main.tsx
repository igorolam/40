import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { captureLicenseFragment } from "./license/fragment.ts";
import { startNetWatch } from "./lib/netWatch.ts";
import { requestPersist } from "./lib/persist.ts";
import "./styles/app.css";

// Order matters (ADR-006): the `#license=` fragment leaves the URL before anything renders or navigates.
const hadLicenseFragment = location.hash.startsWith("#license");
const licenseToken = captureLicenseFragment(location, history);
startNetWatch(); // G4-1: observe from boot
requestPersist(); // G4-2: ask once per app open; the Vault shows the real answer

const root = document.getElementById("root");
if (!root) throw new Error("#root missing");
createRoot(root).render(
  <StrictMode>
    <App pendingLicense={hadLicenseFragment ? (licenseToken ?? "") : null} />
  </StrictMode>,
);
