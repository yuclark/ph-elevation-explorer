import type { Metadata, Viewport } from "next";
import { DM_Mono, Lora, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-sans",
  display: "swap",
});

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
  preload: false,
});

const lora = Lora({
  subsets: ["latin"],
  weight: ["500"],
  style: ["normal"],
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mga Lupain — Philippine 3D Relief & Boundary Atlas",
  description:
    "Interactive 3D topographic elevation and official PSA administrative boundary atlas of the Philippines, featuring Terrarium DEM relief, zoom-adaptive contours, nearest-coast distance, 3D buildings, and live GPS tracking.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Mga Lupain",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#071c2b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${dmMono.variable} ${lora.variable} dark`}
    >
      <head>
        <link rel="preconnect" href="https://server.arcgisonline.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://server.arcgisonline.com" />
        <link rel="preconnect" href="https://s3.amazonaws.com" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://s3.amazonaws.com" />
        <link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />
        <link rel="dns-prefetch" href="https://tiles.openfreemap.org" />
        <link rel="preload" as="image" href="/archipelago.png" />
        <link rel="modulepreload" href="/maplibre-gl-worker.mjs" />
      </head>
      <body className="bg-[#071c2b] font-sans text-[#ede7db] antialiased selection:bg-[#d4955a]/30 selection:text-[#f7f2e8]">
        {children}
      </body>
    </html>
  );
}
