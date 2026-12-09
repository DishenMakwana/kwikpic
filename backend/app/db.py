import json
import re
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import numpy as np
import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool


def _sanitize_conninfo(database_url: str) -> tuple[str, str | None]:
    """Remove non-libpq `schema` query parameter and return (clean_url, schema_in_url)."""
    parsed = urlparse(database_url)
    query_pairs = parse_qsl(parsed.query, keep_blank_values=True)
    schema_in_url: str | None = None
    filtered: list[tuple[str, str]] = []
    for k, v in query_pairs:
        if k == "schema":
            schema_in_url = v
        else:
            filtered.append((k, v))
    clean_url = urlunparse(parsed._replace(query=urlencode(filtered)))
    return clean_url, schema_in_url


def _validate_schema_name(schema: str) -> str:
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", schema):
        raise ValueError(f"Invalid PostgreSQL schema name: {schema!r}")
    return schema


class Database:
    """PostgreSQL persistence for indexed photos, synced folders, and face embeddings."""

    def __init__(self, database_url: str, schema: str = "kwikpic") -> None:
        clean_url, schema_in_url = _sanitize_conninfo(database_url)
        self.database_url = clean_url
        self.schema = _validate_schema_name(schema or schema_in_url or "kwikpic")
        self._init_schema()
        self.pool = ConnectionPool(
            conninfo=self.database_url,
            min_size=1,
            max_size=10,
            open=True,
            kwargs={
                "row_factory": dict_row,
                "options": f"-c search_path={self.schema},public",
            },
        )
        self._cache_lock = threading.Lock()
        self._records_cache: list[dict] | None = None
        self._matrix_cache: np.ndarray | None = None

    def invalidate_face_cache(self) -> None:
        with self._cache_lock:
            self._records_cache = None
            self._matrix_cache = None

    def close(self) -> None:
        self.invalidate_face_cache()
        self.pool.close()

    @contextmanager
    def _connect(self) -> Iterator[psycopg.Connection]:
        with self.pool.connection() as conn:
            with conn.transaction():
                yield conn

    def _init_schema(self) -> None:
        with psycopg.connect(self.database_url, row_factory=dict_row) as conn:
            with conn.transaction():
                conn.execute(
                    sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(
                        sql.Identifier(self.schema)
                    )
                )
                conn.execute(
                    sql.SQL("SET LOCAL search_path TO {}, public").format(
                        sql.Identifier(self.schema)
                    )
                )
                # If migrating from legacy float8 date columns, recreate tables cleanly
                legacy = conn.execute(
                    """
                    SELECT data_type
                    FROM information_schema.columns
                    WHERE table_schema = %s
                      AND table_name = 'synced_folders'
                      AND column_name = 'last_synced_at'
                    """,
                    (self.schema,),
                ).fetchone()
                if legacy and legacy["data_type"] != "timestamp with time zone":
                    conn.execute("DROP TABLE IF EXISTS faces, photos, synced_folders CASCADE")

                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS synced_folders (
                        id SERIAL PRIMARY KEY,
                        folder_path TEXT NOT NULL UNIQUE,
                        display_name TEXT,
                        photo_count INTEGER NOT NULL DEFAULT 0,
                        face_count INTEGER NOT NULL DEFAULT 0,
                        last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
                conn.execute(
                    """
                    ALTER TABLE synced_folders
                    ADD COLUMN IF NOT EXISTS display_name TEXT,
                    ADD COLUMN IF NOT EXISTS storage_type TEXT NOT NULL DEFAULT 'internal',
                    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    """
                )
                conn.execute(
                    """
                    UPDATE synced_folders
                    SET storage_type = CASE
                        WHEN folder_path LIKE '/Volumes/%%' THEN 'external'
                        ELSE 'internal'
                    END
                    WHERE storage_type IS DISTINCT FROM CASE
                        WHEN folder_path LIKE '/Volumes/%%' THEN 'external'
                        ELSE 'internal'
                    END
                    """
                )
                null_folders = conn.execute(
                    "SELECT id, folder_path FROM synced_folders WHERE display_name IS NULL OR BTRIM(display_name) = ''"
                ).fetchall()
                for folder in null_folders:
                    conn.execute(
                        "UPDATE synced_folders SET display_name = %s WHERE id = %s",
                        (
                            self._default_folder_display_name(str(folder["folder_path"])),
                            int(folder["id"]),
                        ),
                    )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS photos (
                        id SERIAL PRIMARY KEY,
                        folder_id INTEGER REFERENCES synced_folders(id) ON DELETE CASCADE,
                        path TEXT NOT NULL UNIQUE,
                        filename TEXT NOT NULL,
                        width INTEGER NOT NULL,
                        height INTEGER NOT NULL,
                        mtime DOUBLE PRECISION NOT NULL,
                        taken_at TIMESTAMPTZ,
                        file_size BIGINT NOT NULL DEFAULT 0,
                        camera_make TEXT,
                        camera_model TEXT,
                        format TEXT,
                        lens_make TEXT,
                        lens_model TEXT,
                        focal_length DOUBLE PRECISION,
                        focal_length_35mm INTEGER,
                        f_number DOUBLE PRECISION,
                        exposure_time TEXT,
                        iso INTEGER,
                        flash TEXT,
                        white_balance TEXT,
                        gps_latitude DOUBLE PRECISION,
                        gps_longitude DOUBLE PRECISION,
                        gps_altitude DOUBLE PRECISION,
                        offset_time TEXT,
                        software TEXT,
                        artist TEXT,
                        copyright TEXT,
                        description TEXT,
                        color_space TEXT,
                        dpi_x DOUBLE PRECISION,
                        dpi_y DOUBLE PRECISION,
                        orientation INTEGER,
                        face_count INTEGER NOT NULL DEFAULT 0,
                        indexed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
                conn.execute(
                    """
                    ALTER TABLE photos
                    ADD COLUMN IF NOT EXISTS folder_id INTEGER REFERENCES synced_folders(id) ON DELETE CASCADE,
                    ADD COLUMN IF NOT EXISTS taken_at TIMESTAMPTZ,
                    ADD COLUMN IF NOT EXISTS file_size BIGINT NOT NULL DEFAULT 0,
                    ADD COLUMN IF NOT EXISTS camera_make TEXT,
                    ADD COLUMN IF NOT EXISTS camera_model TEXT,
                    ADD COLUMN IF NOT EXISTS format TEXT,
                    ADD COLUMN IF NOT EXISTS lens_make TEXT,
                    ADD COLUMN IF NOT EXISTS lens_model TEXT,
                    ADD COLUMN IF NOT EXISTS focal_length DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS focal_length_35mm INTEGER,
                    ADD COLUMN IF NOT EXISTS f_number DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS exposure_time TEXT,
                    ADD COLUMN IF NOT EXISTS iso INTEGER,
                    ADD COLUMN IF NOT EXISTS flash TEXT,
                    ADD COLUMN IF NOT EXISTS white_balance TEXT,
                    ADD COLUMN IF NOT EXISTS gps_latitude DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS gps_longitude DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS gps_altitude DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS offset_time TEXT,
                    ADD COLUMN IF NOT EXISTS software TEXT,
                    ADD COLUMN IF NOT EXISTS artist TEXT,
                    ADD COLUMN IF NOT EXISTS copyright TEXT,
                    ADD COLUMN IF NOT EXISTS description TEXT,
                    ADD COLUMN IF NOT EXISTS color_space TEXT,
                    ADD COLUMN IF NOT EXISTS dpi_x DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS dpi_y DOUBLE PRECISION,
                    ADD COLUMN IF NOT EXISTS orientation INTEGER,
                    ADD COLUMN IF NOT EXISTS is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
                    ADD COLUMN IF NOT EXISTS storage_type TEXT NOT NULL DEFAULT 'internal',
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    """
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS faces (
                        id SERIAL PRIMARY KEY,
                        photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
                        bbox_json TEXT NOT NULL,
                        det_score DOUBLE PRECISION NOT NULL,
                        embedding BYTEA NOT NULL
                    )
                    """
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_faces_photo_id ON faces(photo_id)"
                )
                conn.execute(
                    "ALTER TABLE faces ADD COLUMN IF NOT EXISTS blur_score DOUBLE PRECISION"
                )
                conn.execute(
                    "ALTER TABLE faces ADD COLUMN IF NOT EXISTS yaw_ratio DOUBLE PRECISION"
                )
                conn.execute(
                    "ALTER TABLE faces ADD COLUMN IF NOT EXISTS eye_span_ratio DOUBLE PRECISION"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_photos_path ON photos(path)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_photos_folder_id ON photos(folder_id)"
                )
                conn.execute(
                    """
                    UPDATE photos
                    SET storage_type = CASE
                        WHEN path LIKE '/Volumes/%%' THEN 'external'
                        ELSE 'internal'
                    END
                    WHERE storage_type IS DISTINCT FROM CASE
                        WHEN path LIKE '/Volumes/%%' THEN 'external'
                        ELSE 'internal'
                    END
                    """
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_photos_is_favorite ON photos(is_favorite) WHERE is_favorite = TRUE"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_photos_storage_type ON photos(storage_type)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_photos_taken_at ON photos(taken_at DESC)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_synced_folders_last_synced ON synced_folders(last_synced_at DESC)"
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS people (
                        id SERIAL PRIMARY KEY,
                        name TEXT NOT NULL,
                        avatar_path TEXT,
                        is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
                        default_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.55,
                        embedding BYTEA NOT NULL,
                        created_at TIMESTAMPTZ NOT NULL,
                        updated_at TIMESTAMPTZ NOT NULL
                    )
                    """
                )
                conn.execute(
                    "ALTER TABLE people ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE"
                )
                conn.execute(
                    "ALTER TABLE people ADD COLUMN IF NOT EXISTS default_threshold DOUBLE PRECISION NOT NULL DEFAULT 0.55"
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS person_references (
                        id SERIAL PRIMARY KEY,
                        person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
                        avatar_path TEXT,
                        embedding BYTEA NOT NULL,
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                    """
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_person_references_person_id ON person_references(person_id)"
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS person_photo_matches (
                        person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
                        photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
                        face_id INTEGER NOT NULL REFERENCES faces(id) ON DELETE CASCADE,
                        similarity DOUBLE PRECISION NOT NULL,
                        bbox_json TEXT NOT NULL,
                        PRIMARY KEY (person_id, face_id)
                    )
                    """
                )
                conn.execute(
                    "DROP INDEX IF EXISTS idx_ppm_person_sim"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_ppm_person_sim_photo ON person_photo_matches(person_id, similarity DESC, photo_id)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_ppm_photo_id ON person_photo_matches(photo_id)"
                )
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_ppm_face_id ON person_photo_matches(face_id)"
                )
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS person_members (
                        group_person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
                        member_person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
                        PRIMARY KEY (group_person_id, member_person_id)
                    )
                    """
                )
                conn.execute(
                    """
                    INSERT INTO person_references (person_id, avatar_path, embedding, created_at)
                    SELECT p.id, p.avatar_path, p.embedding, p.created_at
                    FROM people p
                    WHERE NOT EXISTS (
                        SELECT 1 FROM person_references pr WHERE pr.person_id = p.id
                    )
                    AND NOT EXISTS (
                        SELECT 1 FROM person_members pm WHERE pm.group_person_id = p.id
                    )
                    """
                )
                conn.execute("DROP TABLE IF EXISTS settings")

    @staticmethod
    def _to_iso(dt: datetime | None) -> str | None:
        return dt.isoformat() if isinstance(dt, datetime) else None

    @staticmethod
    def _default_folder_display_name(folder_path: str) -> str:
        cleaned = folder_path.rstrip("/\\")
        if not cleaned:
            return folder_path
        name = cleaned.replace("\\", "/").rsplit("/", 1)[-1].strip()
        return name or folder_path

    @staticmethod
    def _detect_storage_type(path_str: str) -> str:
        return "external" if path_str.startswith("/Volumes/") else "internal"

    def get_or_create_synced_folder(
        self, folder_path: str, now: datetime | None = None
    ) -> int:
        ts = now or datetime.now(timezone.utc)
        default_name = self._default_folder_display_name(folder_path)
        storage_type = self._detect_storage_type(folder_path)
        with self._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO synced_folders (folder_path, display_name, storage_type, last_synced_at, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, %s)
                ON CONFLICT (folder_path) DO UPDATE SET
                    display_name = COALESCE(NULLIF(BTRIM(synced_folders.display_name), ''), excluded.display_name),
                    storage_type = excluded.storage_type,
                    last_synced_at = excluded.last_synced_at,
                    updated_at = excluded.updated_at
                RETURNING id
                """,
                (folder_path, default_name, storage_type, ts, ts, ts),
            ).fetchone()
            return int(row["id"])

    def update_synced_folder_counts(
        self, folder_id: int, now: datetime | None = None
    ) -> None:
        ts = now or datetime.now(timezone.utc)
        with self._connect() as conn:
            counts = conn.execute(
                """
                SELECT
                    COUNT(*)::INTEGER AS photo_count,
                    COALESCE(SUM(face_count), 0)::INTEGER AS face_count
                FROM photos
                WHERE folder_id = %s
                """,
                (folder_id,),
            ).fetchone()
            conn.execute(
                """
                UPDATE synced_folders
                SET photo_count = %s, face_count = %s, last_synced_at = %s, updated_at = %s
                WHERE id = %s
                """,
                (int(counts["photo_count"]), int(counts["face_count"]), ts, ts, folder_id),
            )

    def get_synced_folders(self) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, folder_path, display_name, storage_type, photo_count, face_count, last_synced_at, created_at, updated_at
                FROM synced_folders
                ORDER BY last_synced_at DESC
                """
            ).fetchall()
            result = []
            for r in rows:
                d = dict(r)
                d["storage_type"] = d.get("storage_type") or self._detect_storage_type(
                    str(d["folder_path"])
                )
                d["is_connected"] = Path(str(d["folder_path"])).exists()
                d["last_synced_at"] = self._to_iso(d["last_synced_at"])
                d["created_at"] = self._to_iso(d["created_at"])
                d["updated_at"] = self._to_iso(d["updated_at"])
                result.append(d)
            return result

    def get_synced_folder(self, folder_id: int) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT id, folder_path, display_name, storage_type, photo_count, face_count, last_synced_at, created_at, updated_at
                FROM synced_folders
                WHERE id = %s
                """,
                (folder_id,),
            ).fetchone()
            if not row:
                return None
            d = dict(row)
            d["storage_type"] = d.get("storage_type") or self._detect_storage_type(
                str(d["folder_path"])
            )
            d["is_connected"] = Path(str(d["folder_path"])).exists()
            d["last_synced_at"] = self._to_iso(d["last_synced_at"])
            d["created_at"] = self._to_iso(d["created_at"])
            d["updated_at"] = self._to_iso(d["updated_at"])
            return d

    def rename_synced_folder(self, folder_id: int, display_name: str) -> dict | None:
        cleaned = display_name.strip()
        if not cleaned:
            raise ValueError("Folder name cannot be empty.")
        with self._connect() as conn:
            row = conn.execute(
                """
                UPDATE synced_folders
                SET display_name = %s, updated_at = NOW()
                WHERE id = %s
                RETURNING id, folder_path, display_name, photo_count, face_count, last_synced_at, created_at, updated_at
                """,
                (cleaned, folder_id),
            ).fetchone()
            if not row:
                return None
            d = dict(row)
            d["last_synced_at"] = self._to_iso(d["last_synced_at"])
            d["created_at"] = self._to_iso(d["created_at"])
            d["updated_at"] = self._to_iso(d["updated_at"])
            return d

    def delete_synced_folder(self, folder_id: int) -> list[int] | None:
        with self._connect() as conn:
            exists = conn.execute(
                "SELECT id FROM synced_folders WHERE id = %s", (folder_id,)
            ).fetchone()
            if not exists:
                return None
            photo_rows = conn.execute(
                "SELECT id FROM photos WHERE folder_id = %s", (folder_id,)
            ).fetchall()
            photo_ids = [int(r["id"]) for r in photo_rows]
            conn.execute("DELETE FROM synced_folders WHERE id = %s", (folder_id,))
        self.invalidate_face_cache()
        return photo_ids

    def get_all_photo_mtimes(self) -> dict[str, tuple[int, float]]:
        with self._connect() as conn:
            rows = conn.execute("SELECT id, path, mtime FROM photos").fetchall()
            return {str(r["path"]): (int(r["id"]), float(r["mtime"])) for r in rows}

    def get_synced_paths_under(self, folder_prefix: str) -> set[str]:
        clean = folder_prefix.rstrip("/")
        like_pattern = f"{clean}/%" if clean else "%"
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT path FROM photos WHERE path = %s OR path LIKE %s",
                (clean, like_pattern),
            ).fetchall()
            return {str(r["path"]) for r in rows}

    def batch_upsert_photo_faces(
        self,
        items: list[dict],
        folder_id: int | None = None,
    ) -> list[int]:
        """Upsert a batch of photos and their face embeddings in a single transaction."""
        if not items:
            return []
        photo_ids: list[int] = []
        with self._connect() as conn:
            for item in items:
                faces = item["faces"]
                row = conn.execute(
                    """
                    INSERT INTO photos (
                        folder_id, path, filename, width, height, mtime,
                        taken_at, file_size, camera_make, camera_model, format,
                        lens_make, lens_model, focal_length, focal_length_35mm,
                        f_number, exposure_time, iso, flash, white_balance,
                        gps_latitude, gps_longitude, gps_altitude,
                        offset_time, software, artist, copyright, description,
                        color_space, dpi_x, dpi_y, orientation,
                        storage_type, face_count, indexed_at, created_at, updated_at
                    )
                    VALUES (
                        %s, %s, %s, %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s, %s, %s
                    )
                    ON CONFLICT (path) DO UPDATE SET
                        folder_id = COALESCE(excluded.folder_id, photos.folder_id),
                        storage_type = excluded.storage_type,
                        filename = excluded.filename,
                        width = excluded.width,
                        height = excluded.height,
                        mtime = excluded.mtime,
                        taken_at = excluded.taken_at,
                        file_size = excluded.file_size,
                        camera_make = excluded.camera_make,
                        camera_model = excluded.camera_model,
                        format = excluded.format,
                        lens_make = excluded.lens_make,
                        lens_model = excluded.lens_model,
                        focal_length = excluded.focal_length,
                        focal_length_35mm = excluded.focal_length_35mm,
                        f_number = excluded.f_number,
                        exposure_time = excluded.exposure_time,
                        iso = excluded.iso,
                        flash = excluded.flash,
                        white_balance = excluded.white_balance,
                        gps_latitude = excluded.gps_latitude,
                        gps_longitude = excluded.gps_longitude,
                        gps_altitude = excluded.gps_altitude,
                        offset_time = excluded.offset_time,
                        software = excluded.software,
                        artist = excluded.artist,
                        copyright = excluded.copyright,
                        description = excluded.description,
                        color_space = excluded.color_space,
                        dpi_x = excluded.dpi_x,
                        dpi_y = excluded.dpi_y,
                        orientation = excluded.orientation,
                        face_count = excluded.face_count,
                        indexed_at = excluded.indexed_at,
                        updated_at = excluded.updated_at
                    RETURNING id
                    """,
                    (
                        folder_id,
                        item["path"],
                        item["filename"],
                        item["width"],
                        item["height"],
                        item["mtime"],
                        item["taken_at"],
                        item["file_size"],
                        item.get("camera_make"),
                        item.get("camera_model"),
                        item.get("format") or item.get("photo_format"),
                        item.get("lens_make"),
                        item.get("lens_model"),
                        item.get("focal_length"),
                        item.get("focal_length_35mm"),
                        item.get("f_number"),
                        item.get("exposure_time"),
                        item.get("iso"),
                        item.get("flash"),
                        item.get("white_balance"),
                        item.get("gps_latitude"),
                        item.get("gps_longitude"),
                        item.get("gps_altitude"),
                        item.get("offset_time"),
                        item.get("software"),
                        item.get("artist"),
                        item.get("copyright"),
                        item.get("description"),
                        item.get("color_space"),
                        item.get("dpi_x"),
                        item.get("dpi_y"),
                        item.get("orientation"),
                        self._detect_storage_type(str(item["path"])),
                        len(faces),
                        item["indexed_at"],
                        item["indexed_at"],
                        item["indexed_at"],
                    ),
                ).fetchone()
                photo_id = int(row["id"])
                photo_ids.append(photo_id)
                conn.execute("DELETE FROM faces WHERE photo_id = %s", (photo_id,))
                if faces:
                    with conn.cursor() as cur:
                        cur.executemany(
                            """
                            INSERT INTO faces (
                                photo_id,
                                bbox_json,
                                det_score,
                                embedding,
                                blur_score,
                                yaw_ratio,
                                eye_span_ratio
                            )
                            VALUES (%s, %s, %s, %s, %s, %s, %s)
                            """,
                            [
                                (
                                    photo_id,
                                    json.dumps(item[0]),
                                    float(item[1]),
                                    np.asarray(item[2], dtype=np.float32).tobytes(),
                                    float(item[3]) if len(item) > 3 and item[3] is not None else None,
                                    float(item[4]) if len(item) > 4 and item[4] is not None else None,
                                    float(item[5]) if len(item) > 5 and item[5] is not None else None,
                                )
                                for item in faces
                            ],
                        )
        self.invalidate_face_cache()
        return photo_ids

    def delete_photos_by_ids(self, photo_ids: list[int]) -> list[int]:
        if not photo_ids:
            return []
        with self._connect() as conn:
            folder_rows = conn.execute(
                "SELECT DISTINCT folder_id FROM photos WHERE id = ANY(%s) AND folder_id IS NOT NULL",
                (photo_ids,),
            ).fetchall()
            deleted_rows = conn.execute(
                "DELETE FROM photos WHERE id = ANY(%s) RETURNING id",
                (photo_ids,),
            ).fetchall()
            for fr in folder_rows:
                fid = int(fr["folder_id"])
                counts = conn.execute(
                    """
                    SELECT
                        COUNT(*)::INTEGER AS photo_count,
                        COALESCE(SUM(face_count), 0)::INTEGER AS face_count
                    FROM photos
                    WHERE folder_id = %s
                    """,
                    (fid,),
                ).fetchone()
                conn.execute(
                    """
                    UPDATE synced_folders
                    SET photo_count = %s, face_count = %s, updated_at = NOW()
                    WHERE id = %s
                    """,
                    (int(counts["photo_count"]), int(counts["face_count"]), fid),
                )
        self.invalidate_face_cache()
        return [int(r["id"]) for r in deleted_rows]

    def get_photos_by_ids(self, photo_ids: list[int]) -> list[dict]:
        if not photo_ids:
            return []
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT id, path, filename, folder_id, storage_type FROM photos WHERE id = ANY(%s)",
                (photo_ids,),
            ).fetchall()
            return [dict(r) for r in rows]

    def set_photo_favorite(self, photo_id: int, is_favorite: bool) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                """
                UPDATE photos
                SET is_favorite = %s, updated_at = NOW()
                WHERE id = %s
                RETURNING id, is_favorite
                """,
                (bool(is_favorite), photo_id),
            ).fetchone()
            return {"photo_id": int(row["id"]), "is_favorite": bool(row["is_favorite"])} if row else None

    def set_photos_favorite(self, photo_ids: list[int], is_favorite: bool) -> int:
        if not photo_ids:
            return 0
        with self._connect() as conn:
            res = conn.execute(
                "UPDATE photos SET is_favorite = %s, updated_at = NOW() WHERE id = ANY(%s)",
                (bool(is_favorite), photo_ids),
            )
            return int(res.rowcount or 0)

    def get_photo(self, photo_id: int) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT id, path, filename, width, height, mtime, face_count FROM photos WHERE id = %s",
                (photo_id,),
            ).fetchone()
            return dict(row) if row else None

    def get_all_photo_ids(self) -> list[int]:
        with self._connect() as conn:
            rows = conn.execute("SELECT id FROM photos").fetchall()
            return [int(r["id"]) for r in rows]

    def get_photos_for_preview_backfill(self, folder_id: int | None = None) -> list[dict]:
        with self._connect() as conn:
            if folder_id is not None:
                rows = conn.execute(
                    "SELECT id, path, filename, storage_type FROM photos WHERE folder_id = %s ORDER BY id ASC",
                    (folder_id,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT id, path, filename, storage_type FROM photos ORDER BY id ASC"
                ).fetchall()
            return [
                {
                    "id": int(r["id"]),
                    "path": str(r["path"]),
                    "filename": str(r["filename"]),
                    "storage_type": str(r["storage_type"] or "internal"),
                }
                for r in rows
            ]

    def get_summary_counts(self) -> dict:
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT
                    (SELECT COUNT(*)::INTEGER FROM photos) AS photo_count,
                    (SELECT COUNT(*)::INTEGER FROM faces) AS face_count
                """
            ).fetchone()
            return {
                "photo_count": int(row["photo_count"] or 0),
                "face_count": int(row["face_count"] or 0),
            }

    def load_all_face_records(self) -> tuple[list[dict], np.ndarray]:
        with self._cache_lock:
            if self._records_cache is not None and self._matrix_cache is not None:
                return self._records_cache, self._matrix_cache

        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    f.id AS face_id,
                    f.photo_id,
                    f.bbox_json,
                    f.det_score,
                    f.embedding,
                    p.path,
                    p.filename,
                    p.width,
                    p.height,
                    COALESCE(p.taken_at, to_timestamp(p.mtime)) AS taken_at,
                    p.file_size,
                    p.camera_make,
                    p.camera_model,
                    p.format,
                    p.lens_make,
                    p.lens_model,
                    p.focal_length,
                    p.focal_length_35mm,
                    p.f_number,
                    p.exposure_time,
                    p.iso,
                    p.flash,
                    p.white_balance,
                    p.gps_latitude,
                    p.gps_longitude,
                    p.gps_altitude,
                    p.offset_time,
                    p.software,
                    p.artist,
                    p.copyright,
                    p.description,
                    p.color_space,
                    p.dpi_x,
                    p.dpi_y,
                    p.orientation,
                    p.is_favorite
                FROM faces f
                JOIN photos p ON p.id = f.photo_id
                ORDER BY COALESCE(p.taken_at, to_timestamp(p.mtime)) DESC, f.id ASC
                """
            ).fetchall()

        if not rows:
            empty_matrix = np.empty((0, 512), dtype=np.float32)
            with self._cache_lock:
                self._records_cache = []
                self._matrix_cache = empty_matrix
            return [], empty_matrix

        records: list[dict] = []
        vectors: list[np.ndarray] = []
        for row in rows:
            vec = np.frombuffer(bytes(row["embedding"]), dtype=np.float32)
            vectors.append(vec)
            records.append(
                {
                    "face_id": int(row["face_id"]),
                    "photo_id": int(row["photo_id"]),
                    "path": str(row["path"]),
                    "filename": str(row["filename"]),
                    "width": int(row["width"]),
                    "height": int(row["height"]),
                    "taken_at": self._to_iso(row["taken_at"]),
                    "file_size": int(row["file_size"] or 0),
                    "camera_make": row["camera_make"],
                    "camera_model": row["camera_model"],
                    "format": row["format"],
                    "lens_make": row["lens_make"],
                    "lens_model": row["lens_model"],
                    "focal_length": row["focal_length"],
                    "focal_length_35mm": row["focal_length_35mm"],
                    "f_number": row["f_number"],
                    "exposure_time": row["exposure_time"],
                    "iso": row["iso"],
                    "flash": row["flash"],
                    "white_balance": row["white_balance"],
                    "gps_latitude": row["gps_latitude"],
                    "gps_longitude": row["gps_longitude"],
                    "gps_altitude": row["gps_altitude"],
                    "offset_time": row["offset_time"],
                    "software": row["software"],
                    "artist": row["artist"],
                    "copyright": row["copyright"],
                    "description": row["description"],
                    "color_space": row["color_space"],
                    "dpi_x": row["dpi_x"],
                    "dpi_y": row["dpi_y"],
                    "orientation": row["orientation"],
                    "is_favorite": bool(row["is_favorite"]),
                    "bbox": json.loads(row["bbox_json"]),
                    "det_score": float(row["det_score"]),
                }
            )
        matrix = np.vstack(vectors)
        with self._cache_lock:
            self._records_cache = records
            self._matrix_cache = matrix
        return records, matrix

    def create_person(
        self,
        name: str,
        embedding: np.ndarray,
        avatar_path: str | None = None,
        default_threshold: float = 0.55,
    ) -> dict:
        now = datetime.now(timezone.utc)
        vec = embedding.astype(np.float32)
        norm = float(np.linalg.norm(vec))
        if norm > 0:
            vec = vec / norm
        emb_bytes = vec.tobytes()
        thresh = max(0.20, min(0.80, float(default_threshold)))
        with self._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO people (name, avatar_path, is_pinned, default_threshold, embedding, created_at, updated_at)
                VALUES (%s, %s, FALSE, %s, %s, %s, %s)
                RETURNING id, name, avatar_path, is_pinned, default_threshold, created_at, updated_at
                """,
                (name.strip(), avatar_path, thresh, emb_bytes, now, now),
            ).fetchone()
            pid = int(row["id"])
            conn.execute(
                """
                INSERT INTO person_references (person_id, avatar_path, embedding, created_at)
                VALUES (%s, %s, %s, %s)
                """,
                (pid, avatar_path, emb_bytes, now),
            )
        return {
            "id": pid,
            "name": str(row["name"]),
            "avatar_path": row["avatar_path"],
            "is_pinned": bool(row["is_pinned"]),
            "default_threshold": float(row["default_threshold"]),
            "reference_count": 1,
            "photo_count": 0,
            "created_at": self._to_iso(row["created_at"]),
            "updated_at": self._to_iso(row["updated_at"]),
        }

    def add_person_reference(
        self,
        person_id: int,
        embedding: np.ndarray,
        avatar_path: str | None = None,
    ) -> tuple[np.ndarray, int] | None:
        """Add a reference embedding for a person and recompute their normalized average embedding."""
        now = datetime.now(timezone.utc)
        vec = embedding.astype(np.float32)
        norm = float(np.linalg.norm(vec))
        if norm > 0:
            vec = vec / norm
        emb_bytes = vec.tobytes()
        with self._connect() as conn:
            exists = conn.execute(
                "SELECT id FROM people WHERE id = %s", (person_id,)
            ).fetchone()
            if not exists:
                return None
            conn.execute(
                """
                INSERT INTO person_references (person_id, avatar_path, embedding, created_at)
                VALUES (%s, %s, %s, %s)
                """,
                (person_id, avatar_path, emb_bytes, now),
            )
            ref_rows = conn.execute(
                "SELECT embedding FROM person_references WHERE person_id = %s ORDER BY id ASC",
                (person_id,),
            ).fetchall()
            vecs = []
            for rr in ref_rows:
                rv = np.frombuffer(bytes(rr["embedding"]), dtype=np.float32).copy()
                rn = float(np.linalg.norm(rv))
                if rn > 0:
                    rv = rv / rn
                vecs.append(rv)
            mean_vec = np.mean(np.vstack(vecs), axis=0).astype(np.float32)
            mean_norm = float(np.linalg.norm(mean_vec))
            if mean_norm > 0:
                mean_vec = mean_vec / mean_norm
            conn.execute(
                "UPDATE people SET embedding = %s, updated_at = %s WHERE id = %s",
                (mean_vec.tobytes(), now, person_id),
            )
            return mean_vec, len(vecs)

    def update_person_avatar(self, person_id: int, avatar_path: str) -> None:
        now = datetime.now(timezone.utc)
        with self._connect() as conn:
            conn.execute(
                "UPDATE people SET avatar_path = %s, updated_at = %s WHERE id = %s",
                (avatar_path, now, person_id),
            )

    def get_person_embedding_data(self, person_id: int) -> tuple[str | None, np.ndarray] | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT avatar_path, embedding FROM people WHERE id = %s",
                (person_id,),
            ).fetchone()
        if not row:
            return None
        vec = np.frombuffer(bytes(row["embedding"]), dtype=np.float32).copy()
        norm = float(np.linalg.norm(vec))
        if norm > 0:
            vec = vec / norm
        return row["avatar_path"], vec

    def update_person_embedding(self, person_id: int, embedding: np.ndarray) -> None:
        now = datetime.now(timezone.utc)
        emb_bytes = embedding.astype(np.float32).tobytes()
        with self._connect() as conn:
            conn.execute(
                "UPDATE people SET embedding = %s, updated_at = %s WHERE id = %s",
                (emb_bytes, now, person_id),
            )

    def clear_person_matches(self, person_id: int) -> None:
        with self._connect() as conn:
            conn.execute(
                "DELETE FROM person_photo_matches WHERE person_id = %s",
                (person_id,),
            )

    def create_group_person(
        self,
        name: str,
        member_ids: list[int],
        avatar_path: str | None = None,
    ) -> dict:
        now = datetime.now(timezone.utc)
        empty_emb = np.zeros(512, dtype=np.float32).tobytes()
        clean_members = list(dict.fromkeys(int(mid) for mid in member_ids))
        with self._connect() as conn:
            row = conn.execute(
                """
                INSERT INTO people (name, avatar_path, is_pinned, embedding, created_at, updated_at)
                VALUES (%s, %s, FALSE, %s, %s, %s)
                RETURNING id
                """,
                (name.strip(), avatar_path, empty_emb, now, now),
            ).fetchone()
            group_id = int(row["id"])
            with conn.cursor() as cur:
                cur.executemany(
                    """
                    INSERT INTO person_members (group_person_id, member_person_id)
                    VALUES (%s, %s)
                    ON CONFLICT DO NOTHING
                    """,
                    [(group_id, mid) for mid in clean_members],
                )
        return self.get_person(group_id) or {"id": group_id, "name": name.strip()}

    def get_group_member_ids(self, person_id: int) -> list[int]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT member_person_id FROM person_members WHERE group_person_id = %s ORDER BY member_person_id ASC",
                (person_id,),
            ).fetchall()
        return [int(r["member_person_id"]) for r in rows]

    def _count_group_photos(self, member_ids: list[int], min_similarity: float) -> int:
        if not member_ids:
            return 0
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT COUNT(*) AS cnt
                FROM (
                    SELECT photo_id
                    FROM person_photo_matches
                    WHERE person_id = ANY(%s) AND similarity >= %s
                    GROUP BY photo_id
                    HAVING COUNT(DISTINCT person_id) = %s
                ) sub
                """,
                (member_ids, float(min_similarity), len(member_ids)),
            ).fetchone()
        return int(row["cnt"] or 0) if row else 0

    def list_people(self, min_similarity: float | None = None) -> list[dict]:
        with self._connect() as conn:
            if min_similarity is None:
                rows = conn.execute(
                    """
                    SELECT
                        pe.id,
                        pe.name,
                        pe.avatar_path,
                        pe.is_pinned,
                        pe.default_threshold,
                        pe.created_at,
                        pe.updated_at,
                        COUNT(DISTINCT CASE WHEN m.similarity >= pe.default_threshold THEN m.photo_id END) AS photo_count,
                        (SELECT COUNT(*)::INTEGER FROM person_references pr WHERE pr.person_id = pe.id) AS reference_count
                    FROM people pe
                    LEFT JOIN person_photo_matches m ON m.person_id = pe.id
                    GROUP BY pe.id
                    """
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT
                        pe.id,
                        pe.name,
                        pe.avatar_path,
                        pe.is_pinned,
                        pe.default_threshold,
                        pe.created_at,
                        pe.updated_at,
                        COUNT(DISTINCT CASE WHEN m.similarity >= %s THEN m.photo_id END) AS photo_count,
                        (SELECT COUNT(*)::INTEGER FROM person_references pr WHERE pr.person_id = pe.id) AS reference_count
                    FROM people pe
                    LEFT JOIN person_photo_matches m ON m.person_id = pe.id
                    GROUP BY pe.id
                    """,
                    (float(min_similarity),),
                ).fetchall()
            member_rows = conn.execute(
                "SELECT group_person_id, member_person_id FROM person_members ORDER BY member_person_id ASC"
            ).fetchall()

        members_by_group: dict[int, list[int]] = {}
        for mr in member_rows:
            members_by_group.setdefault(int(mr["group_person_id"]), []).append(
                int(mr["member_person_id"])
            )

        people: list[dict] = []
        for r in rows:
            pid = int(r["id"])
            m_ids = members_by_group.get(pid, [])
            person_thresh = float(r["default_threshold"] or 0.55)
            eff_thresh = float(min_similarity) if min_similarity is not None else person_thresh
            count = (
                self._count_group_photos(m_ids, eff_thresh)
                if m_ids
                else int(r["photo_count"] or 0)
            )
            people.append(
                {
                    "id": pid,
                    "name": str(r["name"]),
                    "avatar_path": r["avatar_path"],
                    "is_pinned": bool(r["is_pinned"]),
                    "default_threshold": person_thresh,
                    "reference_count": int(r["reference_count"] or 0),
                    "member_ids": m_ids,
                    "photo_count": count,
                    "created_at": self._to_iso(r["created_at"]),
                    "updated_at": self._to_iso(r["updated_at"]),
                }
            )

        people.sort(
            key=lambda p: (
                not p["is_pinned"],
                -p["photo_count"],
                p["name"].lower(),
            )
        )
        return people

    def get_person(self, person_id: int, min_similarity: float | None = None) -> dict | None:
        with self._connect() as conn:
            if min_similarity is None:
                row = conn.execute(
                    """
                    SELECT
                        pe.id,
                        pe.name,
                        pe.avatar_path,
                        pe.is_pinned,
                        pe.default_threshold,
                        pe.created_at,
                        pe.updated_at,
                        COUNT(DISTINCT CASE WHEN m.similarity >= pe.default_threshold THEN m.photo_id END) AS photo_count,
                        (SELECT COUNT(*)::INTEGER FROM person_references pr WHERE pr.person_id = pe.id) AS reference_count
                    FROM people pe
                    LEFT JOIN person_photo_matches m ON m.person_id = pe.id
                    WHERE pe.id = %s
                    GROUP BY pe.id
                    """,
                    (person_id,),
                ).fetchone()
            else:
                row = conn.execute(
                    """
                    SELECT
                        pe.id,
                        pe.name,
                        pe.avatar_path,
                        pe.is_pinned,
                        pe.default_threshold,
                        pe.created_at,
                        pe.updated_at,
                        COUNT(DISTINCT CASE WHEN m.similarity >= %s THEN m.photo_id END) AS photo_count,
                        (SELECT COUNT(*)::INTEGER FROM person_references pr WHERE pr.person_id = pe.id) AS reference_count
                    FROM people pe
                    LEFT JOIN person_photo_matches m ON m.person_id = pe.id
                    WHERE pe.id = %s
                    GROUP BY pe.id
                    """,
                    (float(min_similarity), person_id),
                ).fetchone()
        if not row:
            return None
        m_ids = self.get_group_member_ids(person_id)
        person_thresh = float(row["default_threshold"] or 0.55)
        eff_thresh = float(min_similarity) if min_similarity is not None else person_thresh
        count = (
            self._count_group_photos(m_ids, eff_thresh)
            if m_ids
            else int(row["photo_count"] or 0)
        )
        return {
            "id": int(row["id"]),
            "name": str(row["name"]),
            "avatar_path": row["avatar_path"],
            "is_pinned": bool(row["is_pinned"]),
            "default_threshold": person_thresh,
            "reference_count": int(row["reference_count"] or 0),
            "member_ids": m_ids,
            "photo_count": count,
            "created_at": self._to_iso(row["created_at"]),
            "updated_at": self._to_iso(row["updated_at"]),
        }

    def update_person(
        self,
        person_id: int,
        name: str | None = None,
        is_pinned: bool | None = None,
        default_threshold: float | None = None,
    ) -> dict | None:
        updates: list[str] = []
        params: list = []
        if name is not None:
            updates.append("name = %s")
            params.append(name.strip())
        if is_pinned is not None:
            updates.append("is_pinned = %s")
            params.append(bool(is_pinned))
        if default_threshold is not None:
            updates.append("default_threshold = %s")
            params.append(max(0.20, min(0.80, float(default_threshold))))
        if not updates:
            return self.get_person(person_id)
        now = datetime.now(timezone.utc)
        updates.append("updated_at = %s")
        params.append(now)
        params.append(person_id)
        with self._connect() as conn:
            row = conn.execute(
                f"""
                UPDATE people
                SET {", ".join(updates)}
                WHERE id = %s
                RETURNING id
                """,
                params,
            ).fetchone()
        if not row:
            return None
        return self.get_person(person_id)

    def delete_person(self, person_id: int) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                "DELETE FROM people WHERE id = %s RETURNING id, avatar_path",
                (person_id,),
            ).fetchone()
        if not row:
            return None
        return {"id": int(row["id"]), "avatar_path": row["avatar_path"]}

    def load_people_embeddings(self) -> list[tuple[int, str, str | None, float, np.ndarray]]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, name, avatar_path, default_threshold, embedding
                FROM people
                WHERE NOT EXISTS (
                    SELECT 1 FROM person_members pm WHERE pm.group_person_id = people.id
                )
                ORDER BY id ASC
                """
            ).fetchall()
        result: list[tuple[int, str, str | None, float, np.ndarray]] = []
        for r in rows:
            vec = np.frombuffer(bytes(r["embedding"]), dtype=np.float32).copy()
            norm = float(np.linalg.norm(vec))
            if norm > 0:
                vec = vec / norm
            result.append(
                (
                    int(r["id"]),
                    str(r["name"]),
                    r["avatar_path"],
                    float(r["default_threshold"] or 0.55),
                    vec,
                )
            )
        return result

    def find_matching_saved_person(
        self,
        query_embedding: np.ndarray,
        identity_threshold: float = 0.70,
    ) -> dict | None:
        people = self.load_people_embeddings()
        if not people:
            return None
        q = query_embedding.astype(np.float32)
        q_norm = float(np.linalg.norm(q))
        if q_norm > 0:
            q = q / q_norm
        best: dict | None = None
        best_sim = -1.0
        for pid, name, avatar_path, _thresh, vec in people:
            sim = float(np.dot(vec, q))
            if sim >= identity_threshold and sim > best_sim:
                best_sim = sim
                best = {
                    "id": pid,
                    "name": name,
                    "avatar_path": avatar_path,
                    "similarity": round(sim, 4),
                }
        return best

    def upsert_person_matches(self, rows: list[tuple[int, int, int, float, list[int]]]) -> int:
        """Bulk upsert (person_id, photo_id, face_id, similarity, bbox) rows."""
        if not rows:
            return 0
        params = [
            (int(pid), int(photo_id), int(face_id), float(sim), json.dumps(bbox))
            for pid, photo_id, face_id, sim, bbox in rows
        ]
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.executemany(
                    """
                    INSERT INTO person_photo_matches (person_id, photo_id, face_id, similarity, bbox_json)
                    VALUES (%s, %s, %s, %s, %s)
                    ON CONFLICT (person_id, face_id) DO UPDATE SET
                        similarity = EXCLUDED.similarity,
                        bbox_json = EXCLUDED.bbox_json
                    """,
                    params,
                )
        return len(params)

    def get_person_timeline(
        self,
        person_id: int,
        min_similarity: float = 0.40,
        order: str = "desc",
    ) -> list[dict]:
        """Return precomputed matching photos for a person (or group of members) sorted by taken_at."""
        order_dir = "ASC" if str(order).lower() == "asc" else "DESC"
        member_ids = self.get_group_member_ids(person_id)
        with self._connect() as conn:
            if member_ids:
                rows = conn.execute(
                    f"""
                    SELECT
                        m.photo_id,
                        m.face_id,
                        m.similarity,
                        m.bbox_json,
                        p.path,
                        p.filename,
                        p.width,
                        p.height,
                        p.taken_at,
                        p.file_size,
                        p.camera_make,
                        p.camera_model,
                        p.format,
                        p.lens_make,
                        p.lens_model,
                        p.focal_length,
                        p.focal_length_35mm,
                        p.f_number,
                        p.exposure_time,
                        p.iso,
                        p.flash,
                        p.white_balance,
                        p.gps_latitude,
                        p.gps_longitude,
                        p.gps_altitude,
                        p.offset_time,
                        p.software,
                        p.artist,
                        p.copyright,
                        p.description,
                        p.color_space,
                        p.dpi_x,
                        p.dpi_y,
                        p.orientation,
                        p.is_favorite
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = ANY(%s)
                      AND m.similarity >= %s
                      AND m.photo_id IN (
                          SELECT photo_id
                          FROM person_photo_matches
                          WHERE person_id = ANY(%s) AND similarity >= %s
                          GROUP BY photo_id
                          HAVING COUNT(DISTINCT person_id) = %s
                      )
                    ORDER BY p.taken_at {order_dir} NULLS LAST, p.id {order_dir}, m.similarity DESC
                    """,
                    (
                        member_ids,
                        float(min_similarity),
                        member_ids,
                        float(min_similarity),
                        len(member_ids),
                    ),
                ).fetchall()
            else:
                rows = conn.execute(
                    f"""
                    SELECT
                        m.photo_id,
                        m.face_id,
                        m.similarity,
                        m.bbox_json,
                        p.path,
                        p.filename,
                        p.width,
                        p.height,
                        p.taken_at,
                        p.file_size,
                        p.camera_make,
                        p.camera_model,
                        p.format,
                        p.lens_make,
                        p.lens_model,
                        p.focal_length,
                        p.focal_length_35mm,
                        p.f_number,
                        p.exposure_time,
                        p.iso,
                        p.flash,
                        p.white_balance,
                        p.gps_latitude,
                        p.gps_longitude,
                        p.gps_altitude,
                        p.offset_time,
                        p.software,
                        p.artist,
                        p.copyright,
                        p.description,
                        p.color_space,
                        p.dpi_x,
                        p.dpi_y,
                        p.orientation,
                        p.is_favorite
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = %s AND m.similarity >= %s
                    ORDER BY p.taken_at {order_dir} NULLS LAST, p.id {order_dir}, m.similarity DESC
                    """,
                    (person_id, float(min_similarity)),
                ).fetchall()

        grouped: dict[int, dict] = {}
        ordered_ids: list[int] = []
        for r in rows:
            pid = int(r["photo_id"])
            bbox = json.loads(r["bbox_json"])
            sim = round(float(r["similarity"]), 4)
            if pid not in grouped:
                ordered_ids.append(pid)
                grouped[pid] = {
                    "photo_id": pid,
                    "path": str(r["path"]),
                    "filename": str(r["filename"]),
                    "width": int(r["width"]),
                    "height": int(r["height"]),
                    "taken_at": self._to_iso(r["taken_at"]),
                    "file_size": int(r["file_size"] or 0),
                    "camera_make": r["camera_make"],
                    "camera_model": r["camera_model"],
                    "format": r["format"],
                    "lens_make": r["lens_make"],
                    "lens_model": r["lens_model"],
                    "focal_length": r["focal_length"],
                    "focal_length_35mm": r["focal_length_35mm"],
                    "f_number": r["f_number"],
                    "exposure_time": r["exposure_time"],
                    "iso": r["iso"],
                    "flash": r["flash"],
                    "white_balance": r["white_balance"],
                    "gps_latitude": r["gps_latitude"],
                    "gps_longitude": r["gps_longitude"],
                    "gps_altitude": r["gps_altitude"],
                    "offset_time": r["offset_time"],
                    "software": r["software"],
                    "artist": r["artist"],
                    "copyright": r["copyright"],
                    "description": r["description"],
                    "color_space": r["color_space"],
                    "dpi_x": r["dpi_x"],
                    "dpi_y": r["dpi_y"],
                    "orientation": r["orientation"],
                    "is_favorite": bool(r["is_favorite"]),
                    "bbox": bbox,
                    "bboxes": [bbox],
                    "matched_faces": [{"bbox": bbox, "similarity": sim}],
                    "similarity": sim,
                    "_face_ids": [int(r["face_id"])],
                }
            else:
                entry = grouped[pid]
                fid = int(r["face_id"])
                if fid not in entry["_face_ids"]:
                    entry["_face_ids"].append(fid)
                    entry["bboxes"].append(bbox)
                    entry["matched_faces"].append({"bbox": bbox, "similarity": sim})
                if sim > entry["similarity"]:
                    entry["similarity"] = sim
                    entry["bbox"] = bbox

        for pid in ordered_ids:
            grouped[pid].pop("_face_ids", None)
        return [grouped[pid] for pid in ordered_ids]

    def get_person_timeline_page(
        self,
        person_id: int,
        min_similarity: float = 0.40,
        order: str = "desc",
        limit: int = 100,
        offset: int = 0,
        folder_id: int | None = None,
    ) -> tuple[list[dict], int, bool]:
        """Return a SQL-paginated slice of a person's timeline plus total count and has_more."""
        order_dir = "ASC" if str(order).lower() == "asc" else "DESC"
        member_ids = self.get_group_member_ids(person_id)
        folder_clause = " AND p.folder_id = %s" if folder_id is not None else ""
        folder_params = (int(folder_id),) if folder_id is not None else ()

        with self._connect() as conn:
            if member_ids:
                total_row = conn.execute(
                    f"""
                    SELECT COUNT(*) AS total FROM (
                        SELECT m.photo_id
                        FROM person_photo_matches m
                        JOIN photos p ON p.id = m.photo_id
                        WHERE m.person_id = ANY(%s) AND m.similarity >= %s{folder_clause}
                        GROUP BY m.photo_id
                        HAVING COUNT(DISTINCT m.person_id) = %s
                    ) sub
                    """,
                    (member_ids, float(min_similarity), *folder_params, len(member_ids)),
                ).fetchone()
                total = int(total_row["total"]) if total_row else 0
                if total == 0 or offset >= total:
                    return [], total, False

                pid_rows = conn.execute(
                    f"""
                    SELECT m.photo_id
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = ANY(%s) AND m.similarity >= %s{folder_clause}
                    GROUP BY m.photo_id, p.taken_at, p.id
                    HAVING COUNT(DISTINCT m.person_id) = %s
                    ORDER BY p.taken_at {order_dir} NULLS LAST, p.id {order_dir}
                    LIMIT %s OFFSET %s
                    """,
                    (
                        member_ids,
                        float(min_similarity),
                        *folder_params,
                        len(member_ids),
                        int(limit),
                        int(offset),
                    ),
                ).fetchall()
                page_ids = [int(r["photo_id"]) for r in pid_rows]
                if not page_ids:
                    return [], total, False

                rows = conn.execute(
                    f"""
                    SELECT
                        m.photo_id, m.face_id, m.similarity, m.bbox_json,
                        p.path, p.filename, p.width, p.height, p.taken_at, p.file_size,
                        p.camera_make, p.camera_model, p.format, p.lens_make, p.lens_model,
                        p.focal_length, p.focal_length_35mm, p.f_number, p.exposure_time,
                        p.iso, p.flash, p.white_balance, p.gps_latitude, p.gps_longitude,
                        p.gps_altitude, p.offset_time, p.software, p.artist, p.copyright,
                        p.description, p.color_space, p.dpi_x, p.dpi_y, p.orientation, p.is_favorite
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = ANY(%s) AND m.similarity >= %s AND m.photo_id = ANY(%s)
                    ORDER BY p.taken_at {order_dir} NULLS LAST, p.id {order_dir}, m.similarity DESC
                    """,
                    (member_ids, float(min_similarity), page_ids),
                ).fetchall()
            else:
                total_row = conn.execute(
                    f"""
                    SELECT COUNT(DISTINCT m.photo_id) AS total
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = %s AND m.similarity >= %s{folder_clause}
                    """,
                    (person_id, float(min_similarity), *folder_params),
                ).fetchone()
                total = int(total_row["total"]) if total_row else 0
                if total == 0 or offset >= total:
                    return [], total, False

                pid_rows = conn.execute(
                    f"""
                    SELECT m.photo_id
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = %s AND m.similarity >= %s{folder_clause}
                    GROUP BY m.photo_id, p.taken_at, p.id
                    ORDER BY p.taken_at {order_dir} NULLS LAST, p.id {order_dir}
                    LIMIT %s OFFSET %s
                    """,
                    (person_id, float(min_similarity), *folder_params, int(limit), int(offset)),
                ).fetchall()
                page_ids = [int(r["photo_id"]) for r in pid_rows]
                if not page_ids:
                    return [], total, False

                rows = conn.execute(
                    f"""
                    SELECT
                        m.photo_id, m.face_id, m.similarity, m.bbox_json,
                        p.path, p.filename, p.width, p.height, p.taken_at, p.file_size,
                        p.camera_make, p.camera_model, p.format, p.lens_make, p.lens_model,
                        p.focal_length, p.focal_length_35mm, p.f_number, p.exposure_time,
                        p.iso, p.flash, p.white_balance, p.gps_latitude, p.gps_longitude,
                        p.gps_altitude, p.offset_time, p.software, p.artist, p.copyright,
                        p.description, p.color_space, p.dpi_x, p.dpi_y, p.orientation, p.is_favorite
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    WHERE m.person_id = %s AND m.similarity >= %s AND m.photo_id = ANY(%s)
                    ORDER BY p.taken_at {order_dir} NULLS LAST, p.id {order_dir}, m.similarity DESC
                    """,
                    (person_id, float(min_similarity), page_ids),
                ).fetchall()

        grouped: dict[int, dict] = {}
        ordered_ids: list[int] = []
        for r in rows:
            pid = int(r["photo_id"])
            bbox = json.loads(r["bbox_json"])
            sim = round(float(r["similarity"]), 4)
            if pid not in grouped:
                ordered_ids.append(pid)
                grouped[pid] = {
                    "photo_id": pid,
                    "path": str(r["path"]),
                    "filename": str(r["filename"]),
                    "width": int(r["width"]),
                    "height": int(r["height"]),
                    "taken_at": self._to_iso(r["taken_at"]),
                    "file_size": int(r["file_size"] or 0),
                    "camera_make": r["camera_make"],
                    "camera_model": r["camera_model"],
                    "format": r["format"],
                    "lens_make": r["lens_make"],
                    "lens_model": r["lens_model"],
                    "focal_length": r["focal_length"],
                    "focal_length_35mm": r["focal_length_35mm"],
                    "f_number": r["f_number"],
                    "exposure_time": r["exposure_time"],
                    "iso": r["iso"],
                    "flash": r["flash"],
                    "white_balance": r["white_balance"],
                    "gps_latitude": r["gps_latitude"],
                    "gps_longitude": r["gps_longitude"],
                    "gps_altitude": r["gps_altitude"],
                    "offset_time": r["offset_time"],
                    "software": r["software"],
                    "artist": r["artist"],
                    "copyright": r["copyright"],
                    "description": r["description"],
                    "color_space": r["color_space"],
                    "dpi_x": r["dpi_x"],
                    "dpi_y": r["dpi_y"],
                    "orientation": r["orientation"],
                    "is_favorite": bool(r["is_favorite"]),
                    "bbox": bbox,
                    "bboxes": [bbox],
                    "matched_faces": [{"bbox": bbox, "similarity": sim}],
                    "similarity": sim,
                    "_face_ids": [int(r["face_id"])],
                }
            else:
                entry = grouped[pid]
                fid = int(r["face_id"])
                if fid not in entry["_face_ids"]:
                    entry["_face_ids"].append(fid)
                    entry["bboxes"].append(bbox)
                    entry["matched_faces"].append({"bbox": bbox, "similarity": sim})
                if sim > entry["similarity"]:
                    entry["similarity"] = sim
                    entry["bbox"] = bbox

        for pid in ordered_ids:
            grouped[pid].pop("_face_ids", None)
        page_matches = [grouped[pid] for pid in ordered_ids]
        has_more = (offset + len(page_matches)) < total
        return page_matches, total, has_more

    def get_person_folder_counts(
        self,
        person_id: int,
        min_similarity: float = 0.40,
    ) -> list[dict]:
        """Return folders that contain >= 1 matching photo for this person, with match counts."""
        member_ids = self.get_group_member_ids(person_id)
        with self._connect() as conn:
            if member_ids:
                rows = conn.execute(
                    """
                    WITH matched_photos AS (
                        SELECT m.photo_id
                        FROM person_photo_matches m
                        WHERE m.person_id = ANY(%s) AND m.similarity >= %s
                        GROUP BY m.photo_id
                        HAVING COUNT(DISTINCT m.person_id) = %s
                    )
                    SELECT
                        sf.id,
                        sf.folder_path,
                        sf.display_name,
                        COUNT(DISTINCT mp.photo_id) AS photo_count
                    FROM matched_photos mp
                    JOIN photos p ON p.id = mp.photo_id
                    JOIN synced_folders sf ON sf.id = p.folder_id
                    GROUP BY sf.id, sf.folder_path, sf.display_name
                    HAVING COUNT(DISTINCT mp.photo_id) > 0
                    ORDER BY photo_count DESC, sf.id ASC
                    """,
                    (member_ids, float(min_similarity), len(member_ids)),
                ).fetchall()
            else:
                rows = conn.execute(
                    """
                    SELECT
                        sf.id,
                        sf.folder_path,
                        sf.display_name,
                        COUNT(DISTINCT m.photo_id) AS photo_count
                    FROM person_photo_matches m
                    JOIN photos p ON p.id = m.photo_id
                    JOIN synced_folders sf ON sf.id = p.folder_id
                    WHERE m.person_id = %s AND m.similarity >= %s
                    GROUP BY sf.id, sf.folder_path, sf.display_name
                    HAVING COUNT(DISTINCT m.photo_id) > 0
                    ORDER BY photo_count DESC, sf.id ASC
                    """,
                    (person_id, float(min_similarity)),
                ).fetchall()
        return [
            {
                "id": int(r["id"]),
                "folder_path": str(r["folder_path"]),
                "display_name": r["display_name"],
                "photo_count": int(r["photo_count"]),
            }
            for r in rows
        ]

    def get_person_face_hits(
        self,
        person_id: int,
        min_similarity: float = 0.40,
    ) -> list[dict]:
        """Return raw precomputed face-level hits for hybrid multi-face search."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT
                    m.photo_id,
                    m.face_id,
                    m.similarity,
                    m.bbox_json,
                    p.path,
                    p.filename,
                    p.width,
                    p.height,
                    p.taken_at,
                    p.file_size,
                    p.camera_make,
                    p.camera_model,
                    p.format,
                    p.lens_make,
                    p.lens_model,
                    p.focal_length,
                    p.focal_length_35mm,
                    p.f_number,
                    p.exposure_time,
                    p.iso,
                    p.flash,
                    p.white_balance,
                    p.gps_latitude,
                    p.gps_longitude,
                    p.gps_altitude,
                    p.offset_time,
                    p.software,
                    p.artist,
                    p.copyright,
                    p.description,
                    p.color_space,
                    p.dpi_x,
                    p.dpi_y,
                    p.orientation,
                    p.is_favorite
                FROM person_photo_matches m
                JOIN photos p ON p.id = m.photo_id
                WHERE m.person_id = %s AND m.similarity >= %s
                """,
                (person_id, float(min_similarity)),
            ).fetchall()
        return [
            {
                "face_id": int(r["face_id"]),
                "photo_id": int(r["photo_id"]),
                "similarity": float(r["similarity"]),
                "bbox": json.loads(r["bbox_json"]),
                "path": str(r["path"]),
                "filename": str(r["filename"]),
                "width": int(r["width"]),
                "height": int(r["height"]),
                "taken_at": self._to_iso(r["taken_at"]),
                "file_size": int(r["file_size"] or 0),
                "camera_make": r["camera_make"],
                "camera_model": r["camera_model"],
                "format": r["format"],
                "lens_make": r["lens_make"],
                "lens_model": r["lens_model"],
                "focal_length": r["focal_length"],
                "focal_length_35mm": r["focal_length_35mm"],
                "f_number": r["f_number"],
                "exposure_time": r["exposure_time"],
                "iso": r["iso"],
                "flash": r["flash"],
                "white_balance": r["white_balance"],
                "gps_latitude": r["gps_latitude"],
                "gps_longitude": r["gps_longitude"],
                "gps_altitude": r["gps_altitude"],
                "offset_time": r["offset_time"],
                "software": r["software"],
                "artist": r["artist"],
                "copyright": r["copyright"],
                "description": r["description"],
                "color_space": r["color_space"],
                "dpi_x": r["dpi_x"],
                "dpi_y": r["dpi_y"],
                "orientation": r["orientation"],
                "is_favorite": bool(r["is_favorite"]),
            }
            for r in rows
        ]

    def get_faces_for_photo_ids(self, photo_ids: list[int]) -> list[dict]:
        """Load face rows (face_id, photo_id, bbox, embedding) for specific photo_ids."""
        if not photo_ids:
            return []
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id AS face_id, photo_id, bbox_json, embedding
                FROM faces
                WHERE photo_id = ANY(%s)
                """,
                (photo_ids,),
            ).fetchall()
        out: list[dict] = []
        for r in rows:
            vec = np.frombuffer(bytes(r["embedding"]), dtype=np.float32).copy()
            out.append(
                {
                    "face_id": int(r["face_id"]),
                    "photo_id": int(r["photo_id"]),
                    "bbox": json.loads(r["bbox_json"]),
                    "embedding": vec,
                }
            )
        return out

    def update_face_quality(
        self,
        face_id: int,
        blur_score: float,
        yaw_ratio: float,
        eye_span_ratio: float,
    ) -> None:
        """Persist lazily computed blur and pose quality metrics for a face."""
        with self._connect() as conn:
            conn.execute(
                """
                UPDATE faces
                SET blur_score = %s, yaw_ratio = %s, eye_span_ratio = %s
                WHERE id = %s
                """,
                (float(blur_score), float(yaw_ratio), float(eye_span_ratio), face_id),
            )

    def get_photo_faces_with_people(
        self,
        photo_id: int,
        min_det_score: float = 0.72,
        min_face_px: int = 64,
        min_blur_score: float = 4.0,
        max_yaw_ratio: float = 0.40,
        min_eye_span_ratio: float = 0.24,
    ) -> list[dict]:
        """Return clear detected faces for a photo with best non-group saved person match."""
        with self._connect() as conn:
            face_rows = conn.execute(
                """
                SELECT
                    id AS face_id,
                    photo_id,
                    bbox_json,
                    det_score,
                    blur_score,
                    yaw_ratio,
                    eye_span_ratio
                FROM faces
                WHERE photo_id = %s
                ORDER BY id ASC
                """,
                (photo_id,),
            ).fetchall()
            if not face_rows:
                return []

            match_rows = conn.execute(
                """
                SELECT
                    m.face_id,
                    m.similarity,
                    p.id AS person_id,
                    p.name AS person_name,
                    p.default_threshold
                FROM person_photo_matches m
                JOIN people p ON p.id = m.person_id
                WHERE m.photo_id = %s
                  AND NOT EXISTS (
                      SELECT 1 FROM person_members pm WHERE pm.group_person_id = p.id
                  )
                  AND m.similarity >= p.default_threshold
                ORDER BY m.similarity DESC
                """,
                (photo_id,),
            ).fetchall()

        best_person_by_face: dict[int, dict] = {}
        for m in match_rows:
            fid = int(m["face_id"])
            if fid not in best_person_by_face:
                best_person_by_face[fid] = {
                    "id": int(m["person_id"]),
                    "name": str(m["person_name"]),
                    "similarity": round(float(m["similarity"]), 4),
                }

        results: list[dict] = []
        for r in face_rows:
            fid = int(r["face_id"])
            bbox = json.loads(r["bbox_json"])
            det_score = float(r["det_score"] or 0.0)
            bw = max(0.0, float(bbox[2]) - float(bbox[0]))
            bh = max(0.0, float(bbox[3]) - float(bbox[1]))
            person = best_person_by_face.get(fid)

            if person is None:
                if det_score < min_det_score or min(bw, bh) < min_face_px:
                    continue
                blur_score = r["blur_score"]
                yaw_ratio = r["yaw_ratio"]
                eye_span_ratio = r["eye_span_ratio"]
                if (
                    blur_score is not None
                    and yaw_ratio is not None
                    and eye_span_ratio is not None
                ):
                    if (
                        float(blur_score) < min_blur_score
                        or float(yaw_ratio) > max_yaw_ratio
                        or float(eye_span_ratio) < min_eye_span_ratio
                    ):
                        continue
                    needs_quality_check = False
                else:
                    needs_quality_check = True
            else:
                needs_quality_check = False

            results.append(
                {
                    "face_id": fid,
                    "photo_id": int(r["photo_id"]),
                    "bbox": bbox,
                    "det_score": round(det_score, 4),
                    "person": person,
                    "needs_quality_check": needs_quality_check,
                }
            )

        results.sort(key=lambda item: float(item["bbox"][0]))
        return results

    def get_face_with_photo(self, face_id: int) -> dict | None:
        """Fetch a face bbox together with its parent photo path and dimensions."""
        with self._connect() as conn:
            row = conn.execute(
                """
                SELECT
                    f.id AS face_id,
                    f.photo_id,
                    f.bbox_json,
                    p.path,
                    p.width,
                    p.height
                FROM faces f
                JOIN photos p ON p.id = f.photo_id
                WHERE f.id = %s
                """,
                (face_id,),
            ).fetchone()
            if not row:
                return None
            return {
                "face_id": int(row["face_id"]),
                "photo_id": int(row["photo_id"]),
                "bbox": json.loads(row["bbox_json"]),
                "path": str(row["path"]),
                "width": int(row["width"]),
                "height": int(row["height"]),
            }

    def list_photos(
        self,
        limit: int = 200,
        offset: int = 0,
        order: str = "desc",
        folder_id: int | None = None,
        favorites_only: bool = False,
        storage_type: str | None = None,
    ) -> dict:
        """Return paginated synced photos sorted by taken_at (default DESC)."""
        order_dir = "ASC" if str(order).lower() == "asc" else "DESC"
        conditions: list[str] = []
        filter_params: list = []
        if folder_id is not None:
            conditions.append("folder_id = %s")
            filter_params.append(folder_id)
        if favorites_only:
            conditions.append("is_favorite = TRUE")
        if storage_type in ("internal", "external"):
            conditions.append("storage_type = %s")
            filter_params.append(storage_type)

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
        count_params = tuple(filter_params)
        query_params = tuple([*filter_params, limit, offset])

        with self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT
                    COUNT(*) OVER()::INTEGER AS total_count,
                    id AS photo_id,
                    path,
                    filename,
                    width,
                    height,
                    taken_at,
                    file_size,
                    camera_make,
                    camera_model,
                    format,
                    lens_make,
                    lens_model,
                    focal_length,
                    focal_length_35mm,
                    f_number,
                    exposure_time,
                    iso,
                    flash,
                    white_balance,
                    gps_latitude,
                    gps_longitude,
                    gps_altitude,
                    offset_time,
                    software,
                    artist,
                    copyright,
                    description,
                    color_space,
                    dpi_x,
                    dpi_y,
                    orientation,
                    is_favorite,
                    storage_type
                FROM photos
                {where_clause}
                ORDER BY taken_at {order_dir} NULLS LAST, id {order_dir}
                LIMIT %s OFFSET %s
                """,
                query_params,
            ).fetchall()

            if rows:
                total = int(rows[0]["total_count"] or 0)
            elif offset > 0:
                total_row = conn.execute(
                    f"SELECT COUNT(*)::INTEGER AS total FROM photos {where_clause}",
                    count_params,
                ).fetchone()
                total = int(total_row["total"]) if total_row else 0
            else:
                total = 0

        photos = [
            {
                "photo_id": int(r["photo_id"]),
                "path": str(r["path"]),
                "filename": str(r["filename"]),
                "width": int(r["width"]),
                "height": int(r["height"]),
                "taken_at": self._to_iso(r["taken_at"]),
                "file_size": int(r["file_size"] or 0),
                "camera_make": r["camera_make"],
                "camera_model": r["camera_model"],
                "format": r["format"],
                "lens_make": r["lens_make"],
                "lens_model": r["lens_model"],
                "focal_length": r["focal_length"],
                "focal_length_35mm": r["focal_length_35mm"],
                "f_number": r["f_number"],
                "exposure_time": r["exposure_time"],
                "iso": r["iso"],
                "flash": r["flash"],
                "white_balance": r["white_balance"],
                "gps_latitude": r["gps_latitude"],
                "gps_longitude": r["gps_longitude"],
                "gps_altitude": r["gps_altitude"],
                "offset_time": r["offset_time"],
                "software": r["software"],
                "artist": r["artist"],
                "copyright": r["copyright"],
                "description": r["description"],
                "color_space": r["color_space"],
                "dpi_x": r["dpi_x"],
                "dpi_y": r["dpi_y"],
                "orientation": r["orientation"],
                "is_favorite": bool(r["is_favorite"]),
                "storage_type": r["storage_type"] or self._detect_storage_type(str(r["path"])),
                "bbox": [0, 0, 0, 0],
                "similarity": 0.0,
            }
            for r in rows
        ]

        return {
            "photos": photos,
            "total": total,
            "limit": limit,
            "offset": offset,
            "has_more": (offset + len(photos)) < total,
        }
