import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import MainSiteWrapper from "@/components/MainSiteWrapper";
import { ThemeProvider, themeInitScript } from "@/lib/theme";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Realtime Clients Support - Human-friendly AI",
  description:
    "Instantly resolve customer questions with an assistant that reads your docs and speaks with empathy.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Apply the saved theme before first paint to avoid a flash. */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body
        className={`${inter.variable} min-h-screen flex flex-col p-0 antialiased font-sans`}
      >
        <ThemeProvider>
          <MainSiteWrapper>{children}</MainSiteWrapper>
        </ThemeProvider>
      </body>
    </html>
  );
}
