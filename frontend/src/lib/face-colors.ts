import type { FaceColorStyle } from "@/types/face-search";

export const PASTEL_FACE_COLORS: readonly string[] = [
  "#93C5FD", // 1. Pastel Blue
  "#FDA4AF", // 2. Pastel Rose
  "#FDE68A", // 3. Pastel Butter
  "#C4B5FD", // 4. Pastel Lavender
  "#FDBA74", // 5. Pastel Peach
  "#99F6E4", // 6. Pastel Aqua
  "#F9A8D4", // 7. Pastel Pink
  "#A5B4FC", // 8. Pastel Periwinkle
  "#FCA5A5", // 9. Pastel Coral
  "#D8B4FE", // 10. Pastel Lilac
];

const SINGLE_FACE_HEX = "#34D399";

export function getFaceColor(
  refIndex: number,
  isMultiFace: boolean
): FaceColorStyle {
  if (!isMultiFace) {
    return { hex: SINGLE_FACE_HEX };
  }
  return { hex: PASTEL_FACE_COLORS[refIndex % PASTEL_FACE_COLORS.length] };
}
