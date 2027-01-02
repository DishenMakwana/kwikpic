import type { JSX } from "react";
import { GooglePhotosPageClient } from "@/components/GooglePhotosPageClient";
import { getGoogleAccountsData } from "@/lib/googlePhotosService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function GooglePhotosPage(): Promise<JSX.Element> {
  const [initialStats, initialAccounts] = await Promise.all([
    getLibraryStats().catch(() => null),
    getGoogleAccountsData().catch(() => null),
  ]);
  return (
    <GooglePhotosPageClient
      initialStats={initialStats}
      initialAccounts={initialAccounts}
    />
  );
}
