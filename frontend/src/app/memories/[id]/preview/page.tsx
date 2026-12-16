import type { JSX } from "react";
import { MemoriesClient } from "@/components/MemoriesClient";

export default async function MemoryPreviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<JSX.Element> {
  const { id } = await params;
  return (
    <MemoriesClient
      initialStats={null}
      initialMemoryId={decodeURIComponent(id)}
      initialView="preview"
    />
  );
}
