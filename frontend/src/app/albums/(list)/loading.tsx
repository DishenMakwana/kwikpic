import type { JSX } from "react";
import { AlbumsListSkeleton } from "@/components/PageSkeletons";

export default function AlbumsLoading(): JSX.Element {
  return <AlbumsListSkeleton />;
}
