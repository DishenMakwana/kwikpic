"use client";

import { Suspense } from "react";
import { SyncedPhotosView } from "@/components/SyncedPhotosView";

export default function FavoritesPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-zinc-950" />}>
      <SyncedPhotosView mode="favorites" />
    </Suspense>
  );
}
