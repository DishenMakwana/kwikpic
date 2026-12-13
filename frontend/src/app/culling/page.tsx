import { Suspense, type JSX } from "react";
import { CullingClient } from "@/components/CullingClient";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function CullingPage(): Promise<JSX.Element> {
  const initialStats = await getLibraryStats().catch(() => null);
  return (
    <Suspense fallback={null}>
      <CullingClient initialStats={initialStats} />
    </Suspense>
  );
}
