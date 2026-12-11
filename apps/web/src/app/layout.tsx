import type { Metadata } from 'next';
import './globals.css';

// System font stack: no third-party font requests (privacy + offline builds).
// To use Inter, self-host the woff2 files under /public/fonts.
export const metadata: Metadata = { title: 'Validate — Certificate Verification', robots: { index: false, follow: false } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // Browser extensions (password managers, launchers…) add attributes to <html>/<body>
    // before React loads; ignore those so they don't show as hydration errors.
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
