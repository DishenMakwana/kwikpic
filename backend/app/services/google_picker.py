import asyncio
import json
import os
import secrets
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

from app.config import settings

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
PICKER_API_BASE = "https://photospicker.googleapis.com/v1"
PICKER_SCOPES = "https://www.googleapis.com/auth/photospicker.mediaitems.readonly https://www.googleapis.com/auth/userinfo.email"


@dataclass
class PickerSyncStatus:
    """Progress snapshot for a Google Photos Picker download & index job."""

    status: str = "idle"
    email: str = ""
    total_items: int = 0
    downloaded: int = 0
    skipped: int = 0
    dest_path: str = ""
    current_file: str | None = None
    error: str | None = None
    started_at: str | None = None
    finished_at: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


def _http_json(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    json_body: dict | None = None,
    form_body: dict[str, str] | None = None,
) -> dict:
    req_headers = dict(headers or {})
    data: bytes | None = None
    if json_body is not None:
        data = json.dumps(json_body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    elif form_body is not None:
        data = urllib.parse.urlencode(form_body).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/x-www-form-urlencoded")

    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        err_text = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Google API HTTP {exc.code}: {err_text}") from exc


class GooglePickerService:
    """Multi-account OAuth + Google Photos Picker API sync service."""

    def __init__(self, data_dir: Path, indexer) -> None:
        self.accounts_dir = data_dir / "google_accounts"
        self.accounts_dir.mkdir(parents=True, exist_ok=True)
        self.indexer = indexer
        self._lock = threading.Lock()
        self._pending_states: set[str] = set()
        self.sync_status = PickerSyncStatus()
        self._sync_thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None

    def get_sync_status(self) -> dict:
        with self._lock:
            return self.sync_status.to_dict()

    def is_configured(self) -> bool:
        return bool(settings.google_client_id and settings.google_client_secret)

    def _account_file(self, email: str) -> Path:
        safe = "".join(c if c.isalnum() or c in ("@", ".", "-", "_") else "_" for c in email)
        return self.accounts_dir / f"{safe}.json"

    def _synced_ids_file(self, email: str) -> Path:
        safe = "".join(c if c.isalnum() or c in ("@", ".", "-", "_") else "_" for c in email)
        return self.accounts_dir / f"{safe}_synced.json"

    def create_auth_url(self, redirect_uri: str) -> dict:
        if not self.is_configured():
            raise RuntimeError(
                "Google OAuth not configured. Set KWIKPIC_GOOGLE_CLIENT_ID and KWIKPIC_GOOGLE_CLIENT_SECRET."
            )
        state = secrets.token_urlsafe(24)
        with self._lock:
            self._pending_states.add(state)
        params = urllib.parse.urlencode(
            {
                "client_id": settings.google_client_id,
                "redirect_uri": redirect_uri,
                "response_type": "code",
                "scope": PICKER_SCOPES,
                "access_type": "offline",
                "prompt": "consent select_account",
                "state": state,
            }
        )
        return {"auth_url": f"{GOOGLE_AUTH_URL}?{params}", "state": state}

    def exchange_code(self, code: str, state: str, redirect_uri: str) -> dict:
        with self._lock:
            if state not in self._pending_states:
                raise RuntimeError("Invalid or expired OAuth state.")
            self._pending_states.discard(state)

        token_res = _http_json(
            GOOGLE_TOKEN_URL,
            method="POST",
            form_body={
                "code": code,
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        access_token = token_res.get("access_token")
        if not access_token:
            raise RuntimeError("Google OAuth did not return an access_token.")

        profile = _http_json(
            GOOGLE_USERINFO_URL,
            headers={"Authorization": f"Bearer {access_token}"},
        )
        email = str(profile.get("email") or "").strip()
        if not email:
            raise RuntimeError("Could not read Google account email.")

        expires_in = int(token_res.get("expires_in") or 3600)
        record = {
            "email": email,
            "access_token": access_token,
            "refresh_token": token_res.get("refresh_token"),
            "expires_at": time.time() + expires_in - 60,
            "connected_at": datetime.now(timezone.utc).isoformat(),
        }
        self._account_file(email).write_text(json.dumps(record, indent=2), encoding="utf-8")
        return {"email": email, "connected_at": record["connected_at"]}

    def _get_valid_access_token(self, email: str) -> str:
        path = self._account_file(email)
        if not path.is_file():
            raise FileNotFoundError(f"Google account not connected: {email}")
        record = json.loads(path.read_text(encoding="utf-8"))
        if time.time() < float(record.get("expires_at") or 0):
            return str(record["access_token"])

        refresh_token = record.get("refresh_token")
        if not refresh_token:
            raise RuntimeError(f"Session expired for {email}. Please reconnect account.")
        refreshed = _http_json(
            GOOGLE_TOKEN_URL,
            method="POST",
            form_body={
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
        record["access_token"] = refreshed["access_token"]
        record["expires_at"] = time.time() + int(refreshed.get("expires_in") or 3600) - 60
        path.write_text(json.dumps(record, indent=2), encoding="utf-8")
        return str(record["access_token"])

    def list_accounts(self) -> list[dict]:
        accounts: list[dict] = []
        for path in sorted(self.accounts_dir.glob("*.json")):
            if path.name.endswith("_synced.json"):
                continue
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                email = str(data.get("email") or "")
                if not email:
                    continue
                synced_path = self._synced_ids_file(email)
                synced_count = 0
                if synced_path.is_file():
                    synced_count = len(json.loads(synced_path.read_text(encoding="utf-8")))
                accounts.append(
                    {
                        "email": email,
                        "connected_at": data.get("connected_at"),
                        "synced_count": synced_count,
                    }
                )
            except (OSError, json.JSONDecodeError):
                continue
        return accounts

    def remove_account(self, email: str) -> bool:
        path = self._account_file(email)
        if path.is_file():
            path.unlink()
            return True
        return False

    def create_picker_session(self, email: str) -> dict:
        token = self._get_valid_access_token(email)
        session = _http_json(
            f"{PICKER_API_BASE}/sessions",
            method="POST",
            headers={"Authorization": f"Bearer {token}"},
            json_body={},
        )
        return {
            "session_id": session.get("id"),
            "picker_uri": session.get("pickerUri"),
            "expire_time": session.get("expireTime"),
        }

    def start_picker_sync(self, email: str, session_id: str, dest_dir: str) -> dict:
        with self._lock:
            if self.sync_status.status == "running":
                raise RuntimeError("A Google Picker sync is already running.")

        token = self._get_valid_access_token(email)
        session = _http_json(
            f"{PICKER_API_BASE}/sessions/{urllib.parse.quote(session_id)}",
            headers={"Authorization": f"Bearer {token}"},
        )
        if not session.get("mediaItemsSet"):
            return {"status": "waiting_for_selection", "downloaded": 0, "skipped": 0}

        safe_email = "".join(c if c.isalnum() or c in ("-", "_", ".") else "_" for c in email)
        dest_root = Path(dest_dir).expanduser().resolve() / safe_email
        dest_root.mkdir(parents=True, exist_ok=True)

        with self._lock:
            self.sync_status = PickerSyncStatus(
                status="running",
                email=email,
                dest_path=str(dest_root),
                started_at=datetime.now(timezone.utc).isoformat(),
            )
            try:
                self._loop = asyncio.get_running_loop()
            except RuntimeError:
                self._loop = None

        thread = threading.Thread(
            target=self._run_picker_sync,
            args=(email, session_id, dest_root),
            daemon=True,
        )
        self._sync_thread = thread
        thread.start()
        return self.get_sync_status()

    def _run_picker_sync(self, email: str, session_id: str, dest_root: Path) -> None:
        try:
            token = self._get_valid_access_token(email)
            synced_file = self._synced_ids_file(email)
            synced_ids: set[str] = set()
            if synced_file.is_file():
                synced_ids = set(json.loads(synced_file.read_text(encoding="utf-8")))

            items_to_download: list[dict] = []
            page_token: str | None = None
            while True:
                query = {"sessionId": session_id, "pageSize": "100"}
                if page_token:
                    query["pageToken"] = page_token
                qs = urllib.parse.urlencode(query)
                listing = _http_json(
                    f"{PICKER_API_BASE}/mediaItems?{qs}",
                    headers={"Authorization": f"Bearer {token}"},
                )
                items = listing.get("mediaItems") or []
                for item in items:
                    item_id = str(item.get("id") or "")
                    media_type = str(item.get("type") or "")
                    media_file = item.get("mediaFile") or {}
                    base_url = media_file.get("baseUrl")
                    if media_type != "PHOTO" or not base_url or item_id in synced_ids:
                        with self._lock:
                            self.sync_status.skipped += 1
                            self.sync_status.total_items += 1
                        continue
                    items_to_download.append(item)
                    with self._lock:
                        self.sync_status.total_items += 1

                page_token = listing.get("nextPageToken")
                if not page_token:
                    break

            path_lock = threading.Lock()

            def _download_one(item: dict) -> tuple[str, str]:
                item_id = str(item.get("id") or "")
                media_file = item.get("mediaFile") or {}
                base_url = str(media_file.get("baseUrl") or "")
                filename = str(media_file.get("filename") or f"{item_id}.jpg")
                create_time = str(item.get("createTime") or "")
                try:
                    dt = datetime.fromisoformat(create_time.replace("Z", "+00:00"))
                except ValueError:
                    dt = datetime.now(timezone.utc)

                target_dir = dest_root / f"{dt.year:04d}" / f"{dt.month:02d}"
                with path_lock:
                    target_dir.mkdir(parents=True, exist_ok=True)
                    target_path = target_dir / filename
                    counter = 1
                    while target_path.exists():
                        target_path = (
                            target_dir
                            / f"{Path(filename).stem}_{counter}{Path(filename).suffix}"
                        )
                        counter += 1
                    # Reserve path immediately
                    target_path.touch()

                dl_req = urllib.request.Request(
                    f"{base_url}=d",
                    headers={"Authorization": f"Bearer {token}"},
                )
                with urllib.request.urlopen(dl_req, timeout=60) as resp:
                    target_path.write_bytes(resp.read())

                ts = dt.timestamp()
                os.utime(target_path, (ts, ts))
                return item_id, filename

            if items_to_download:
                with ThreadPoolExecutor(max_workers=6) as pool:
                    futures = [pool.submit(_download_one, it) for it in items_to_download]
                    for fut in as_completed(futures):
                        item_id, filename = fut.result()
                        synced_ids.add(item_id)
                        with self._lock:
                            self.sync_status.downloaded += 1
                            self.sync_status.current_file = filename

            synced_file.write_text(json.dumps(sorted(synced_ids)), encoding="utf-8")

            with self._lock:
                self.sync_status.status = "completed"
                self.sync_status.current_file = None
                self.sync_status.finished_at = datetime.now(timezone.utc).isoformat()

            if self.sync_status.downloaded > 0 and self._loop is not None:
                try:
                    fut = asyncio.run_coroutine_threadsafe(
                        self.indexer.start_scan(str(dest_root), source="google_photos"),
                        self._loop,
                    )
                    fut.result(timeout=10)
                except Exception:
                    pass
        except Exception as exc:
            with self._lock:
                self.sync_status.status = "failed"
                self.sync_status.error = str(exc) or type(exc).__name__
                self.sync_status.finished_at = datetime.now(timezone.utc).isoformat()
