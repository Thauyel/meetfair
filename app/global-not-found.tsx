import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "404 · meetfair" };

/** For paths outside any language. Those inside one get app/[locale]/not-found.tsx. */
export default function GlobalNotFound() {
  return (
    <html lang="en">
      <body className="tb">
        <main className="tb-wrap narrow tb-stack">
          <h1 className="tb-display">404</h1>
          <p>There is nothing at this address.</p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <p><a className="tb-btn primary" href="/">meetfair</a></p>
        </main>
      </body>
    </html>
  );
}
