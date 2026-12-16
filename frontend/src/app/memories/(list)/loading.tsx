import type { JSX } from "react";
import { MemoriesListSkeleton } from "@/components/PageSkeletons";

export default function MemoriesLoading(): JSX.Element {
  return <MemoriesListSkeleton />;
}
