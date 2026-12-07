import type { JSX } from "react";
import { LibraryClient } from "@/components/LibraryClient";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function LibraryPage(): Promise<JSX.Element> {
  const initialStats = await getLibraryStats().catch(() => null);
  return <LibraryClient initialStats={initialStats} />;
}
