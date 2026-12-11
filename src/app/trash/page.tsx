import type { Metadata } from "next";
import { Suspense } from "react";
import Header from "@/components/Header";
import Loading from "@/components/Loading";
import TrashView from "@/components/TrashView";

export const metadata: Metadata = { title: "Trash · Listy" };

// Deleted lists and items, restorable for 30 days. Logged-out visitors are redirected by src/proxy.ts.
export default function TrashPage() {
  return (
    <>
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 p-6">
        {/* TrashView reads ?list= from the URL, which needs <Suspense>. */}
        <Suspense fallback={<Loading />}>
          <TrashView />
        </Suspense>
      </main>
    </>
  );
}
