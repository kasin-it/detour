import type { Metadata } from "next";
import { Geist_Mono, Sofia_Sans, Sofia_Sans_Condensed } from "next/font/google";
import type { ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import "./globals.css";

// Sofia Sans is a DIN-style signage face; the condensed cut sets titles and big numerals.
const sans = Sofia_Sans({
  variable: "--font-sans",
  subsets: ["latin", "latin-ext"],
  weight: "variable",
  display: "swap",
});

const display = Sofia_Sans_Condensed({
  variable: "--font-display",
  subsets: ["latin", "latin-ext"],
  weight: "variable",
  display: "swap",
});

const mono = Geist_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: "variable",
  display: "swap",
});

// Where link previews resolve their image from: the production domain on Vercel, localhost otherwise.
const site = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: "Detour: road trips across Europe, planned from one sentence",
  description:
    "Detour is a co-driver for European road trips. Say where from, how long and who's coming: it routes the drive on real roads, prices it, finds the beds, books them with your approval, and cuts a video of the trip.",
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html className={cn(sans.variable, display.variable, mono.variable)} lang="en">
      <body>
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
