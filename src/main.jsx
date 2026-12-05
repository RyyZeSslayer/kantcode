import React, { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Icon } from "./Icon.jsx";
import { Desk } from "./mrk/Desk.jsx";
import "./styles.css";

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
        <button type="button" className="theme-switch"
          aria-label="Тёмная тема" aria-pressed={theme === "dark"}
          title={theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"}
          onClick={() => setTheme(current => current === "dark" ? "light" : "dark")}>
          <Icon name={theme === "dark" ? "sun" : "moon"} />
        </button>
      }
    />
  );
}
createRoot(document.getElementById("root")).render(<App />);
