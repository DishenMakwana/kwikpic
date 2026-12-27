const PHOTO_PARAM = "photo";

export function getPhotoIdFromUrl(): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get(PHOTO_PARAM);
  if (!raw) return null;
  const parsed = Number.parseInt(raw, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function setPhotoIdInUrl(photoId: number | null): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (photoId === null) {
    if (!url.searchParams.has(PHOTO_PARAM)) return;
    url.searchParams.delete(PHOTO_PARAM);
  } else {
    const next = String(photoId);
    if (url.searchParams.get(PHOTO_PARAM) === next) return;
    url.searchParams.set(PHOTO_PARAM, next);
  }
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`
  );
}
