import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "#030405",
        surface: "#0a0c0f",
        line: "#202327",
        muted: "#8b949e",
        accent: { DEFAULT: "#1d9bf0", soft: "#071a28" },
        emerald: "#00ba7c",
        amber: "#ffad1f",
        rose: "#f4212e",
      },
      fontFamily: { sans: ["var(--font-geist-sans)", "Arial", "sans-serif"] },
      boxShadow: { glow: "0 0 28px rgba(29,155,240,.14)" },
    },
  },
  plugins: [],
};

export default config;
