/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ink: "var(--ink)",
        sea: "var(--sea)",
        zscaler: "var(--zscaler)",
        panel: "var(--panel)",
        "panel-border": "var(--panel-border)",
      },
    },
  },
  plugins: [],
};
