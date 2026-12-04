import React, { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Icon } from "./Icon.jsx";
import { Desk } from "./mrk/Desk.jsx";
import "../styles.css";

const themes = [
  ["light", "Светлая тема", "sun"],
  ["dark", "Тёмная тема", "moon"],
];
function App() {
  const [theme, setTheme] = useState(() => {
    const saved = localStorage.getItem("pulse.theme");
    if (saved === "light" || saved === "dark") return saved;
    return matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("pulse.theme", theme);
  }, [theme]);
  return (
    <Desk
      theme={
        <div className="theme-switch" role="group" aria-label="Тема оформления">
          {themes.map(([mode, label, icon]) => (
            <button
              key={mode}
              type="button"
              aria-label={label}
              title={label}
              aria-pressed={mode === theme}
              onClick={() => setTheme(mode)}
            >
              <Icon name={icon} />
            </button>
          ))}
        </div>
      }
    />
  );
}
createRoot(document.getElementById("root")).render(<App />);
