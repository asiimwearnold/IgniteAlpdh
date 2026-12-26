import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "#090a0c",
        surface: "#101215",
        line: "#22252a",
        muted: "#858a93",
        orange: { DEFAULT: "#ff6b35", soft: "#291711" },
        emerald: "#43d9a3",
        amber: "#f1b95b",
        rose: "#f47783",
      },
      fontFamily: { sans: ["var(--font-geist-sans)", "Arial", "sans-serif"] },
      boxShadow: { glow: "0 0 28px rgba(255,107,53,.12)" },
    },
  },
  plugins: [],
};

export default config;
