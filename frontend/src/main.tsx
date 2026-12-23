import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// Load the foundation before component styles; CSS import order is part of the visual contract.
import "./shared/ui/feature-icon.css";
import "./styles/index.css";
import "./styles/responsive.css";
import { initializeTheme } from "./shared/theme/theme";
import { initializeLocale } from "./shared/i18n/bootstrap";

initializeTheme();

void initializeLocale().then(async () => {
  const App = (await import("./app/App")).default;
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
