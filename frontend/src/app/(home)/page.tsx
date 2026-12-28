import type { JSX } from "react";
import { FaceSearchClient } from "@/components/FaceSearchClient";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function HomePage(): Promise<JSX.Element> {
  const initialStats = await getLibraryStats().catch(() => null);
  return <FaceSearchClient initialStats={initialStats} />;
}
