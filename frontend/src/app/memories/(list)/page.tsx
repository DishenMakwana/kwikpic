import type { JSX } from "react";
import { MemoriesClient } from "@/components/MemoriesClient";
import { getMemoriesData } from "@/lib/memoriesService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function MemoriesPage(): Promise<JSX.Element> {
  const [initialStats, initialMemories] = await Promise.all([
    getLibraryStats().catch(() => null),
    getMemoriesData().catch(() => null),
  ]);
  return (
    <MemoriesClient
      initialStats={initialStats}
      initialMemories={initialMemories}
    />
  );
}
