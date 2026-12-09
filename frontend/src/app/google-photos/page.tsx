import type { JSX } from "react";
import { GooglePhotosPageClient } from "@/components/GooglePhotosPageClient";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function GooglePhotosPage(): Promise<JSX.Element> {
  const initialStats = await getLibraryStats().catch(() => null);
  return <GooglePhotosPageClient initialStats={initialStats} />;
}
