'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** While the NID is being checked, refresh the page every few seconds to show the result. */
export function AutoRefresh({ every = 2000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => { const t = setInterval(() => router.refresh(), every); return () => clearInterval(t); }, [router, every]);
  return null;
}
