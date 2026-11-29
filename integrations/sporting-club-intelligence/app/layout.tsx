import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'Sporting Club Intelligence', description: "Evidence-led intelligence for Australia's sporting clubs." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en-AU"><body>{children}</body></html>; }
