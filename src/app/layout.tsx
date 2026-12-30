import type { Metadata } from "next";
import { IBM_Plex_Sans } from "next/font/google";
import "./globals.css";

import AuthProvider from "@/components/AuthProvider";
import ThemeSync from "@/components/ThemeSync";

// `latin-ext` is what holds ğ, ş, ı and İ. The rest of the app reads the variable,
// so changing the face is this one declaration.
const appSans = IBM_Plex_Sans({
  variable: "--font-app-sans",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "Field Manager",
  description: "Tarla yönetim uygulaması",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The variable goes here rather than on <body>: globals.css applies `font-sans`
    // to <html>, and a variable set further down the tree is not defined there.
    <html
      lang="tr"
      className={appSans.variable}
      suppressHydrationWarning
    >
      <body className="antialiased" suppressHydrationWarning>
        <ThemeSync />
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
