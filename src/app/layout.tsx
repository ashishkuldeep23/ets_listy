import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Caveat, Geist, Geist_Mono, Lora, Nunito, Playfair_Display } from "next/font/google";
import Footer from "@/components/Footer";
import ServiceWorker from "@/components/ServiceWorker";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Fonts a list's owner can pick (lib/constants.ts LIST_FONTS). Not preloaded:
// the browser only downloads one when a list on screen uses it.
const lora = Lora({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-lora" });
const nunito = Nunito({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-nunito" });
const playfair = Playfair_Display({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-playfair" });
const caveat = Caveat({ subsets: ["latin"], preload: false, display: "swap", variable: "--font-caveat" });

export const metadata: Metadata = {
  title: "Listy",
  description: "Make and manage simple lists",
  // Installed on iOS (Add to Home Screen): own window and icon. The manifest covers other browsers.
  appleWebApp: { capable: true, title: "Listy", statusBarStyle: "black-translucent" },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

// Browser / app title bar colour: the surface token (header), as in app/manifest.ts.
export const viewport: Viewport = {
  themeColor: "#14171c",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${lora.variable} ${nunito.variable} ${playfair.variable} ${caveat.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Footer />
        <ServiceWorker />
      </body>
    </html>
  );
}
