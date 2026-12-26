import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ignite Alpha · Command center",
  description: "Your autonomous AI team, working in sync.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={GeistSans.variable}><body className="font-sans antialiased">{children}</body></html>;
}
