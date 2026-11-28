import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import "./globals.css";

const plexSans = IBM_Plex_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500"],
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Pilipinas — Topographic Relief Explorer",
  description:
    "Interactive 3D topographic elevation atlas of the Philippine archipelago with Terrarium DEM relief, zoom-adaptive contour lines, and survey spot heights.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Pilipinas 3D",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: "#111110",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plexSans.variable} ${plexMono.variable} ${newsreader.variable} dark`}
    >
      <body className="bg-[#111110] font-sans text-[#ede7db] antialiased selection:bg-[#d4955a]/30 selection:text-[#f7f2e8]">
        {children}
      </body>
    </html>
  );
}
