import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SumBuck",
  alternates: { canonical: "https://sumbuck.lumbermen.org/" },
  description: "Practice hardwood log bucking with product-specific defect feedback.",
  icons: { icon: "/favicon.ico", apple: "/apple-touch-icon.png" },
  openGraph: { type: "website", title: "SumBuck", description: "Practice hardwood log bucking with product-specific defect feedback.", url: "https://sumbuck.lumbermen.org/", images: ["https://sumbuck.lumbermen.org/share-card.jpg"] },
  twitter: { card: "summary_large_image", title: "SumBuck", description: "Practice hardwood log bucking with product-specific defect feedback.", images: ["https://sumbuck.lumbermen.org/share-card.jpg"] }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
