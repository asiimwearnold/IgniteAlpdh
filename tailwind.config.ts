import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        background: "#100b09",
        surface: "#18120f",
        line: "#332720",
        muted: "#a99a91",
        accent: { DEFAULT: "#a6c8e0", soft: "#17232c" },
        emerald: "#00ba7c",
        amber: "#ffad1f",
        rose: "#f4212e",
      },
      fontFamily: { sans: ["var(--font-geist-sans)", "Arial", "sans-serif"] },
      boxShadow: { glow: "0 0 26px rgba(166,200,224,.12)" },
    },
  },
  plugins: [],
};

export default config;
