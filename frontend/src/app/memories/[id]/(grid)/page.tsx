import type { JSX } from "react";
import { MemoriesClient } from "@/components/MemoriesClient";
import { getMemoriesData } from "@/lib/memoriesService";
import { getLibraryStats } from "@/lib/statsService";

export const dynamic = "force-dynamic";

export default async function MemoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  const [initialStats, initialMemories] = await Promise.all([
    getLibraryStats().catch(() => null),
    getMemoriesData().catch(() => null),
  ]);
  return (
    <MemoriesClient
      initialStats={initialStats}
      initialMemories={initialMemories}
      initialMemoryId={decodeURIComponent(id)}
    />
  );
}
