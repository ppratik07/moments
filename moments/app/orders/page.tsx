'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import axios from 'axios';
import { useAuth } from '@clerk/nextjs';
import { Header } from '@/components/landing/Header';
import { HTTP_BACKEND } from '@/utils/config';

type Purchase = { orderId: string; projectId: string; projectName: string | null; amount: number; paidAt: string };

export default function OrdersPage() {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!isSignedIn) return;
    (async () => {
      try {
        const { data } = await axios.get(`${HTTP_BACKEND}/api/purchases`, {
          headers: { Authorization: `Bearer ${await getToken()}` },
        });
        setPurchases(data.purchases);
      } catch (error) {
        console.error('Error loading purchases:', error);
        setFailed(true);
      }
    })();
  }, [isSignedIn, getToken]);

  const message =
    isLoaded && !isSignedIn
      ? 'Sign in to see the books you have bought.'
      : failed
        ? 'We could not load your books. Please try again.'
        : !purchases
          ? 'Loading…'
          : purchases.length === 0
            ? 'You have not bought any books yet. Open a project and choose View PDF to get one.'
            : null;

  return (
    <div className="min-h-screen bg-gray-50">
      <Header isSignedIn={isSignedIn ?? false} />
      <main className="mx-auto max-w-3xl px-4 pb-12 pt-28">
        <h1 className="mb-1 text-2xl font-bold">Your Books</h1>
        <p className="mb-6 text-gray-600">Books you have paid for. You can download them again at any time.</p>
        {message ? (
          <p className="rounded-lg border bg-white p-6 text-gray-600">{message}</p>
        ) : (
          <ul className="space-y-3">
            {purchases!.map(({ orderId, projectId, projectName, amount, paidAt }) => (
              <li key={orderId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-4">
                <div className="min-w-0">
                  <p className="break-words font-semibold">{projectName ?? 'Deleted book'}</p>
                  <p className="text-sm text-gray-600">
                    ₹{amount / 100} · {new Date(paidAt).toLocaleDateString()}
                  </p>
                </div>
                {projectName !== null && (
                  <Link href={`/download/${projectId}`} className="rounded-md bg-gray-900 px-4 py-2 text-sm text-white hover:bg-gray-700">
                    Download PDF
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
