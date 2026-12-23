const WHATSAPP_NAME_RE =
  /(^|[-_])wa\d{3,}|^(img|vid|aud|ptt)-\d{8}-wa\d+/i;

export function isWhatsAppPhoto(photo: {
  filename: string;
  path?: string;
  utility_category?: string | null;
}): boolean {
  if (photo.utility_category === "whatsapp") return true;
  const lowerName = photo.filename.trim().toLowerCase();
  if (WHATSAPP_NAME_RE.test(lowerName) || lowerName.includes("whatsapp")) {
    return true;
  }
  const normalizedPath = (photo.path ?? "").toLowerCase().replace(/\\/g, "/");
  return normalizedPath.includes("/whatsapp");
}
