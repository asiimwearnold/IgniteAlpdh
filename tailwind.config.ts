import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "#090d12",
        surface: "#10161d",
        line: "#26313b",
        muted: "#8b949e",
        accent: { DEFAULT: "#f97316", soft: "#26170f" },
        emerald: "#00ba7c",
        amber: "#ffad1f",
        rose: "#f4212e",
      },
      fontFamily: { sans: ["var(--font-geist-sans)", "Arial", "sans-serif"] },
      boxShadow: { glow: "0 0 26px rgba(249,115,22,.14)" },
    },
  },
  plugins: [],
};

export default config;
