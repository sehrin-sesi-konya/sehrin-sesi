#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Şehrin Sesi — Konya Kentsel Dayanışma Ağı
Sıfır bağımlılıklı Python 3 standart kütüphane API + Statik PWA Sunucusu.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import os
import re
import sqlite3
import sys
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

BASE_DIR = Path(__file__).resolve().parent
DOCS_DIR = BASE_DIR / "docs"
DEFAULT_DB_PATH = Path(
    os.environ.get("SEHRIN_SESI_DB_PATH", str(BASE_DIR / "data" / "sehrin_sesi.db"))
)

VALID_CATEGORIES = ("pothole", "transit", "lighting", "infra")
VALID_LIFECYCLES = ("instant", "persistent")
VALID_FLAG_REASONS = ("yanlis_bilgi", "guncel_degil", "kisisel_veri", "uygunsuz")

CATEGORY_LABELS = {
    "pothole": "Yol Çukuru",
    "transit": "Tramvay / Ulaşım",
    "lighting": "Aydınlatma",
    "infra": "Altyapı",
}

# Konya il sınırları çevresinde güvenli koordinat çerçevesi
LAT_MIN, LAT_MAX = 36.5, 39.5
LNG_MIN, LNG_MAX = 31.0, 34.5

STALE_INSTANT_HOURS = 4.0
RESOLVE_THRESHOLD = 2
FLAG_HIDE_THRESHOLD = 3
MAX_PHOTO_CHARS = 350_000
MAX_BODY_BYTES = 512_000

# Gizlilik koruması (Slayt 13): T.C. kimlik no, TR cep telefonu, e-posta
RE_TCKN = re.compile(r"\b[1-9]\d{10}\b")
RE_PHONE = re.compile(r"(?:\+90[\s\-]?)?\b0?5\d{2}[\s\-]?\d{3}[\s\-]?\d{2}[\s\-]?\d{2}\b")
RE_EMAIL = re.compile(r"\S+@\S+\.\S+")
RE_PHOTO_DATA = re.compile(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")

PII_ERROR_MSG = (
    "Gizlilik ilkesi gereği bildirim metninde telefon numarası, "
    "T.C. kimlik no veya e-posta paylaşılamaz."
)

# API yol eşleşmeleri
RE_REPORT_ACTION = re.compile(r"^/api/reports/(\d+)/(support|resolve|flag)$")


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def to_iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_iso(value: str) -> datetime:
    cleaned = value.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def hash_client_token(raw_token: str) -> str:
    return hashlib.sha256(f"sehrin-sesi::{raw_token}".encode("utf-8")).hexdigest()


def build_seed_rows(now: datetime | None = None) -> list[dict[str, Any]]:
    base = now or utc_now()
    return [
        {
            "title": "Atatürk Caddesi sağ şeritte derin yol çukuru",
            "description": (
                "Sağ şeritte asfalt çökmesi nedeniyle derin çukur oluştu. "
                "Özellikle akşam saatlerinde sürücüler ve motosikletliler için tehlike yaratıyor."
            ),
            "category": "pothole",
            "lifecycle": "persistent",
            "neighborhood": "Meram · Atatürk Cad.",
            "lat": 37.8704,
            "lng": 32.4846,
            "photo_data": None,
            "status": "open",
            "support_count": 28,
            "resolve_votes": 0,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=76)),
            "last_confirmed_at": to_iso(base - timedelta(hours=2)),
        },
        {
            "title": "Kampüs – Alaaddin Tramvay Hattı Sefer Aksaması",
            "description": (
                "Kültürpark durağı yakınındaki teknik aksaklık nedeniyle seferlerde "
                "yaklaşık 20 dakikalık bekleme yaşanıyor; alternatif otobüs hatları değerlendirilebilir."
            ),
            "category": "transit",
            "lifecycle": "instant",
            "neighborhood": "Selçuklu · Kültürpark Durağı",
            "lat": 37.8749,
            "lng": 32.4912,
            "photo_data": None,
            "status": "open",
            "support_count": 34,
            "resolve_votes": 0,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(minutes=35)),
            "last_confirmed_at": to_iso(base - timedelta(minutes=8)),
        },
        {
            "title": "Bosna Hersek Yürüyüş Yolu Çalışmayan Sokak Lambaları",
            "description": (
                "Park kenarındaki yürüyüş hattında art arda dört aydınlatma direği yanmıyor. "
                "Akşam saatlerinde öğrenciler ve mahalle sakinleri için karanlık alan oluşuyor."
            ),
            "category": "lighting",
            "lifecycle": "persistent",
            "neighborhood": "Selçuklu · Bosna Hersek Mah.",
            "lat": 38.0278,
            "lng": 32.5184,
            "photo_data": None,
            "status": "open",
            "support_count": 19,
            "resolve_votes": 0,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=120)),
            "last_confirmed_at": to_iso(base - timedelta(hours=5)),
        },
        {
            "title": "Selçuk Üni. Gökkuşağı AVM Önü Kaldırım Çökmesi ve Su Birikintisi",
            "description": (
                "Yağış sonrasında mazgal yetersiz kaldığı için geniş su birikintisi oluşuyor. "
                "Tekrarlayan altyapı sorunu nedeniyle yaya geçişi aksıyor."
            ),
            "category": "infra",
            "lifecycle": "persistent",
            "neighborhood": "Selçuklu · Alaaddin Keykubat Kampüsü",
            "lat": 38.0221,
            "lng": 32.5096,
            "photo_data": None,
            "status": "open",
            "support_count": 23,
            "resolve_votes": 1,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=164)),
            "last_confirmed_at": to_iso(base - timedelta(hours=12)),
        },
        {
            "title": "Nalçacı Caddesi Bisiklet Yolu Mazgal Boşluğu",
            "description": (
                "Bisiklet şeridindeki demir mazgalın kenarı açılmış durumda; "
                "lastik sıkışması ve düşme riskine karşı sürücülerin dikkatli olması gerekiyor."
            ),
            "category": "pothole",
            "lifecycle": "persistent",
            "neighborhood": "Selçuklu · Nalçacı Cad.",
            "lat": 37.8862,
            "lng": 32.4945,
            "photo_data": None,
            "status": "open",
            "support_count": 15,
            "resolve_votes": 0,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=52)),
            "last_confirmed_at": to_iso(base - timedelta(hours=6)),
        },
        {
            "title": "Zafer Meydanı Yaya Geçidi Aydınlatma ve Sinyal Arızası",
            "description": (
                "Yaya geçidi üzerindeki tepe lambası sönük, akşam yoğunluğunda "
                "sürücülerin yayaları fark etmesi güçleşiyor."
            ),
            "category": "lighting",
            "lifecycle": "persistent",
            "neighborhood": "Meram · Zafer Meydanı",
            "lat": 37.8716,
            "lng": 32.4898,
            "photo_data": None,
            "status": "open",
            "support_count": 12,
            "resolve_votes": 0,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=38)),
            "last_confirmed_at": to_iso(base - timedelta(hours=10)),
        },
        {
            "title": "Otogar Kavşağı Geçici Şerit Daralması ve Trafik Yoğunluğu",
            "description": (
                "Kavşak girişindeki kısa süreli bakım çalışması nedeniyle sağ şerit kapalıydı; "
                "son saatlerde yeni doğrulama gelmedi."
            ),
            "category": "transit",
            "lifecycle": "instant",
            "neighborhood": "Selçuklu · Yazır / Otogar",
            "lat": 37.9502,
            "lng": 32.5082,
            "photo_data": None,
            "status": "open",
            "support_count": 9,
            "resolve_votes": 0,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=9)),
            "last_confirmed_at": to_iso(base - timedelta(hours=7)),
        },
        {
            "title": "Bosna Hersek Pazar Alanı Yanı Su Borusu Sızıntısı",
            "description": (
                "Kaldırım kenarından yola akan temiz su sızıntısı mahalle sakinleri tarafından "
                "doğrulandıktan sonra onarıldı ve topluluk oylarıyla çözüldü olarak işaretlendi."
            ),
            "category": "infra",
            "lifecycle": "persistent",
            "neighborhood": "Selçuklu · Bosna Hersek Mah.",
            "lat": 38.0310,
            "lng": 32.5225,
            "photo_data": None,
            "status": "resolved",
            "support_count": 16,
            "resolve_votes": 3,
            "flag_count": 0,
            "created_at": to_iso(base - timedelta(hours=96)),
            "last_confirmed_at": to_iso(base - timedelta(hours=18)),
        },
    ]


@contextmanager
def open_db(db_path: Path):
    conn = sqlite3.connect(str(db_path), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    try:
        yield conn
    finally:
        conn.close()


def init_db(db_path: Path = DEFAULT_DB_PATH, seed: bool = True) -> None:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with open_db(db_path) as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS reports (
                id                INTEGER PRIMARY KEY AUTOINCREMENT,
                title             TEXT NOT NULL,
                description       TEXT NOT NULL,
                category          TEXT NOT NULL CHECK (category IN ('pothole', 'transit', 'lighting', 'infra')),
                lifecycle         TEXT NOT NULL CHECK (lifecycle IN ('instant', 'persistent')),
                neighborhood      TEXT NOT NULL,
                lat               REAL NOT NULL,
                lng               REAL NOT NULL,
                photo_data        TEXT,
                status            TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'flagged')),
                support_count     INTEGER NOT NULL DEFAULT 1,
                resolve_votes     INTEGER NOT NULL DEFAULT 0,
                flag_count        INTEGER NOT NULL DEFAULT 0,
                created_at        TEXT NOT NULL,
                last_confirmed_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_reports_status_support
                ON reports(status, support_count DESC, created_at DESC);

            CREATE TABLE IF NOT EXISTS report_supports (
                report_id  INTEGER NOT NULL,
                voter_hash TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (report_id, voter_hash),
                FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS report_resolutions (
                report_id  INTEGER NOT NULL,
                voter_hash TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (report_id, voter_hash),
                FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS report_flags (
                report_id  INTEGER NOT NULL,
                voter_hash TEXT NOT NULL,
                reason     TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (report_id, voter_hash),
                FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE CASCADE
            );
            """
        )
        if seed:
            cur = conn.execute("SELECT COUNT(*) FROM reports")
            if cur.fetchone()[0] == 0:
                for row in build_seed_rows():
                    conn.execute(
                        """
                        INSERT INTO reports (
                            title, description, category, lifecycle, neighborhood,
                            lat, lng, photo_data, status, support_count,
                            resolve_votes, flag_count, created_at, last_confirmed_at
                        ) VALUES (
                            :title, :description, :category, :lifecycle, :neighborhood,
                            :lat, :lng, :photo_data, :status, :support_count,
                            :resolve_votes, :flag_count, :created_at, :last_confirmed_at
                        )
                        """,
                        row,
                    )
        conn.commit()


def contains_pii(text: str) -> bool:
    return bool(RE_TCKN.search(text) or RE_PHONE.search(text) or RE_EMAIL.search(text))


def validate_report_payload(payload: Any) -> tuple[dict[str, Any] | None, str | None]:
    if not isinstance(payload, dict):
        return None, "Geçersiz JSON gövdesi."

    title = str(payload.get("title", "")).strip()
    description = str(payload.get("description", "")).strip()
    category = str(payload.get("category", "")).strip()
    lifecycle = str(payload.get("lifecycle", "")).strip()
    neighborhood = str(payload.get("neighborhood", "")).strip()
    photo_data = payload.get("photo_data")

    if category not in VALID_CATEGORIES:
        return None, "Geçersiz bildirim kategorisi."
    if lifecycle not in VALID_LIFECYCLES:
        return None, "Geçersiz bildirim yaşam döngüsü (instant/persistent)."
    if not (4 <= len(title) <= 100):
        return None, "Başlık 4 ile 100 karakter arasında olmalıdır."
    if not (8 <= len(description) <= 600):
        return None, "Açıklama 8 ile 600 karakter arasında olmalıdır."
    if not (2 <= len(neighborhood) <= 80):
        return None, "Mahalle / cadde bilgisi 2 ile 80 karakter arasında olmalıdır."

    try:
        lat = float(payload.get("lat"))
        lng = float(payload.get("lng"))
    except (TypeError, ValueError):
        return None, "Geçerli enlem ve boylam değerleri girilmelidir."

    if not (LAT_MIN <= lat <= LAT_MAX and LNG_MIN <= lng <= LNG_MAX):
        return None, "Seçilen konum Konya pilot hizmet bölgesi dışında görünüyor."

    if contains_pii(title) or contains_pii(description) or contains_pii(neighborhood):
        return None, PII_ERROR_MSG

    cleaned_photo: str | None = None
    if photo_data not in (None, ""):
        if not isinstance(photo_data, str):
            return None, "Fotoğraf verisi geçersiz."
        if len(photo_data) > MAX_PHOTO_CHARS:
            return None, "Fotoğraf boyutu izin verilen sınırı (350 KB) aşıyor."
        if not RE_PHOTO_DATA.match(photo_data):
            return None, "Yalnızca JPEG, PNG veya WebP formatındaki görseller kabul edilir."
        cleaned_photo = photo_data

    return {
        "title": title,
        "description": description,
        "category": category,
        "lifecycle": lifecycle,
        "neighborhood": neighborhood,
        "lat": round(lat, 6),
        "lng": round(lng, 6),
        "photo_data": cleaned_photo,
    }, None


def serialize_report(
    row: sqlite3.Row,
    now: datetime,
    supported_ids: set[int],
    resolved_ids: set[int],
    flagged_ids: set[int],
) -> dict[str, Any]:
    created_dt = parse_iso(row["created_at"])
    confirmed_dt = parse_iso(row["last_confirmed_at"])
    age_hours = max(0.0, (now - created_dt).total_seconds() / 3600.0)
    confirmed_age_hours = max(0.0, (now - confirmed_dt).total_seconds() / 3600.0)
    is_stale = (
        row["status"] == "open"
        and row["lifecycle"] == "instant"
        and confirmed_age_hours > STALE_INSTANT_HOURS
    )
    rid = int(row["id"])
    return {
        "id": rid,
        "title": row["title"],
        "description": row["description"],
        "category": row["category"],
        "lifecycle": row["lifecycle"],
        "neighborhood": row["neighborhood"],
        "lat": float(row["lat"]),
        "lng": float(row["lng"]),
        "photo_data": row["photo_data"],
        "status": row["status"],
        "support_count": int(row["support_count"]),
        "resolve_votes": int(row["resolve_votes"]),
        "flag_count": int(row["flag_count"]),
        "created_at": row["created_at"],
        "last_confirmed_at": row["last_confirmed_at"],
        "age_hours": round(age_hours, 2),
        "is_stale": is_stale,
        "viewer_supported": rid in supported_ids,
        "viewer_resolved": rid in resolved_ids,
        "viewer_flagged": rid in flagged_ids,
    }


def fetch_viewer_sets(conn: sqlite3.Connection, voter_hash: str | None) -> tuple[set[int], set[int], set[int]]:
    if not voter_hash:
        return set(), set(), set()
    sup = {int(r[0]) for r in conn.execute("SELECT report_id FROM report_supports WHERE voter_hash = ?", (voter_hash,))}
    res = {int(r[0]) for r in conn.execute("SELECT report_id FROM report_resolutions WHERE voter_hash = ?", (voter_hash,))}
    flg = {int(r[0]) for r in conn.execute("SELECT report_id FROM report_flags WHERE voter_hash = ?", (voter_hash,))}
    return sup, res, flg


def fetch_single_report(conn: sqlite3.Connection, report_id: int, voter_hash: str | None) -> dict[str, Any] | None:
    row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    if row is None:
        return None
    sup, res, flg = fetch_viewer_sets(conn, voter_hash)
    return serialize_report(row, utc_now(), sup, res, flg)


def compute_stats(conn: sqlite3.Connection) -> dict[str, Any]:
    now = utc_now()
    rows = conn.execute("SELECT * FROM reports WHERE status != 'flagged'").fetchall()
    total_reports = len(rows)
    open_reports = 0
    resolved_reports = 0
    stale_reports = 0
    total_supports = 0
    by_category: dict[str, dict[str, int]] = {
        c: {"count": 0, "supports": 0} for c in VALID_CATEGORIES
    }
    by_neighborhood: dict[str, dict[str, int]] = {}

    for row in rows:
        status = row["status"]
        sup = int(row["support_count"])
        total_supports += sup
        if status == "resolved":
            resolved_reports += 1
        elif status == "open":
            open_reports += 1
            confirmed_dt = parse_iso(row["last_confirmed_at"])
            if row["lifecycle"] == "instant" and (now - confirmed_dt).total_seconds() / 3600.0 > STALE_INSTANT_HOURS:
                stale_reports += 1

        cat = row["category"]
        if cat in by_category:
            by_category[cat]["count"] += 1
            by_category[cat]["supports"] += sup

        nb = row["neighborhood"]
        if nb not in by_neighborhood:
            by_neighborhood[nb] = {"count": 0, "supports": 0, "open": 0}
        by_neighborhood[nb]["count"] += 1
        by_neighborhood[nb]["supports"] += sup
        if status == "open":
            by_neighborhood[nb]["open"] += 1

    sorted_nb = sorted(
        [{"name": k, **v} for k, v in by_neighborhood.items()],
        key=lambda x: (-x["supports"], -x["count"], x["name"]),
    )
    return {
        "total_reports": total_reports,
        "open_reports": open_reports,
        "resolved_reports": resolved_reports,
        "stale_reports": stale_reports,
        "total_supports": total_supports,
        "by_category": by_category,
        "by_neighborhood": sorted_nb,
    }


def make_handler(db_path: Path, static_dir: Path):
    class SehrinSesiHandler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, format: str, *args: Any) -> None:
            if os.environ.get("SEHRIN_SESI_QUIET") == "1":
                return
            sys.stderr.write(f"[sehrin-sesi] {self.address_string()} - {format % args}\n")

        def _send_security_headers(self) -> None:
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
            self.send_header("Cache-Control", "no-store")

        def _send_json(self, status: int, data: Any) -> None:
            body = json.dumps(data, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self._send_security_headers()
            self.end_headers()
            self.wfile.write(body)

        def _read_json_body(self) -> tuple[Any, str | None]:
            raw_len = self.headers.get("Content-Length", "0")
            try:
                length = int(raw_len)
            except ValueError:
                return None, "Geçersiz Content-Length başlığı."
            if length <= 0:
                return {}, None
            if length > MAX_BODY_BYTES:
                return None, "İstek gövdesi izin verilen boyutu aşıyor."
            raw = self.rfile.read(length)
            try:
                return json.loads(raw.decode("utf-8")), None
            except (UnicodeDecodeError, json.JSONDecodeError):
                return None, "JSON ayrıştırılamadı."

        def _get_voter_hash(self, require_unique: bool = False) -> str:
            token = (self.headers.get("X-Client-Token") or "").strip()
            if not token:
                if require_unique:
                    token = f"ip::{self.client_address[0]}"
                else:
                    return ""
            return hash_client_token(token[:128])

        def _serve_static(self, rel_path: str) -> None:
            clean = rel_path.lstrip("/")
            if not clean:
                clean = "index.html"
            target = (static_dir / clean).resolve()
            root = static_dir.resolve()
            if target != root and root not in target.parents:
                self._send_json(HTTPStatus.FORBIDDEN, {"error": "Erişim reddedildi."})
                return
            if not target.is_file():
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "Dosya bulunamadı."})
                return

            mime, _ = mimetypes.guess_type(str(target))
            if target.suffix == ".webmanifest":
                mime = "application/manifest+json"
            elif target.suffix == ".svg":
                mime = "image/svg+xml"
            elif not mime:
                mime = "application/octet-stream"

            if mime.startswith(("text/", "application/javascript", "application/json", "application/manifest+json")):
                content_type = f"{mime}; charset=utf-8"
            else:
                content_type = mime

            data = target.read_bytes()
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/health":
                with open_db(db_path) as conn:
                    cnt = conn.execute("SELECT COUNT(*) FROM reports WHERE status != 'flagged'").fetchone()[0]
                self._send_json(HTTPStatus.OK, {"status": "ok", "mode": "sqlite", "count": int(cnt)})
                return

            if path == "/api/reports":
                qs = parse_qs(parsed.query)
                include_flagged = qs.get("include_flagged", ["0"])[0] == "1"
                voter_hash = self._get_voter_hash(require_unique=False) or None
                with open_db(db_path) as conn:
                    if include_flagged:
                        rows = conn.execute(
                            "SELECT * FROM reports ORDER BY support_count DESC, created_at DESC"
                        ).fetchall()
                    else:
                        rows = conn.execute(
                            "SELECT * FROM reports WHERE status != 'flagged' ORDER BY support_count DESC, created_at DESC"
                        ).fetchall()
                    sup, res, flg = fetch_viewer_sets(conn, voter_hash)
                    now = utc_now()
                    data = [serialize_report(r, now, sup, res, flg) for r in rows]
                self._send_json(HTTPStatus.OK, {"reports": data})
                return

            if path == "/api/stats":
                with open_db(db_path) as conn:
                    stats = compute_stats(conn)
                self._send_json(HTTPStatus.OK, stats)
                return

            if path.startswith("/api/"):
                self._send_json(HTTPStatus.NOT_FOUND, {"error": "API uç noktası bulunamadı."})
                return

            self._serve_static(path)

        def do_POST(self) -> None:
            parsed = urlparse(self.path)
            path = parsed.path

            if path == "/api/reports":
                payload, err = self._read_json_body()
                if err:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": err})
                    return
                cleaned, val_err = validate_report_payload(payload)
                if val_err or cleaned is None:
                    self._send_json(HTTPStatus.BAD_REQUEST, {"error": val_err})
                    return

                voter_hash = self._get_voter_hash(require_unique=True)
                now_iso = to_iso(utc_now())
                with open_db(db_path) as conn:
                    cur = conn.execute(
                        """
                        INSERT INTO reports (
                            title, description, category, lifecycle, neighborhood,
                            lat, lng, photo_data, status, support_count,
                            resolve_votes, flag_count, created_at, last_confirmed_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', 1, 0, 0, ?, ?)
                        """,
                        (
                            cleaned["title"],
                            cleaned["description"],
                            cleaned["category"],
                            cleaned["lifecycle"],
                            cleaned["neighborhood"],
                            cleaned["lat"],
                            cleaned["lng"],
                            cleaned["photo_data"],
                            now_iso,
                            now_iso,
                        ),
                    )
                    report_id = int(cur.lastrowid)
                    conn.execute(
                        "INSERT OR IGNORE INTO report_supports (report_id, voter_hash, created_at) VALUES (?, ?, ?)",
                        (report_id, voter_hash, now_iso),
                    )
                    conn.commit()
                    created = fetch_single_report(conn, report_id, voter_hash)
                self._send_json(HTTPStatus.CREATED, created)
                return

            m = RE_REPORT_ACTION.match(path)
            if m:
                report_id = int(m.group(1))
                action = m.group(2)
                voter_hash = self._get_voter_hash(require_unique=True)
                now_iso = to_iso(utc_now())

                if action == "support":
                    with open_db(db_path) as conn:
                        row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
                        if row is None:
                            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Bildirim bulunamadı."})
                            return
                        existing = conn.execute(
                            "SELECT 1 FROM report_supports WHERE report_id = ? AND voter_hash = ?",
                            (report_id, voter_hash),
                        ).fetchone()
                        if existing:
                            conn.execute(
                                "DELETE FROM report_supports WHERE report_id = ? AND voter_hash = ?",
                                (report_id, voter_hash),
                            )
                            conn.execute(
                                "UPDATE reports SET support_count = MAX(1, support_count - 1) WHERE id = ?",
                                (report_id,),
                            )
                        else:
                            conn.execute(
                                "INSERT INTO report_supports (report_id, voter_hash, created_at) VALUES (?, ?, ?)",
                                (report_id, voter_hash, now_iso),
                            )
                            conn.execute(
                                "UPDATE reports SET support_count = support_count + 1, last_confirmed_at = ? WHERE id = ?",
                                (now_iso, report_id),
                            )
                        conn.commit()
                        updated = fetch_single_report(conn, report_id, voter_hash)
                    self._send_json(HTTPStatus.OK, updated)
                    return

                if action == "resolve":
                    with open_db(db_path) as conn:
                        row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
                        if row is None:
                            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Bildirim bulunamadı."})
                            return
                        cur = conn.execute(
                            "INSERT OR IGNORE INTO report_resolutions (report_id, voter_hash, created_at) VALUES (?, ?, ?)",
                            (report_id, voter_hash, now_iso),
                        )
                        if cur.rowcount > 0:
                            new_votes = int(row["resolve_votes"]) + 1
                            new_status = "resolved" if new_votes >= RESOLVE_THRESHOLD else row["status"]
                            conn.execute(
                                "UPDATE reports SET resolve_votes = ?, status = ?, last_confirmed_at = ? WHERE id = ?",
                                (new_votes, new_status, now_iso, report_id),
                            )
                            conn.commit()
                        updated = fetch_single_report(conn, report_id, voter_hash)
                    self._send_json(HTTPStatus.OK, updated)
                    return

                if action == "flag":
                    payload, err = self._read_json_body()
                    if err or not isinstance(payload, dict):
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": err or "Geçersiz JSON gövdesi."})
                        return
                    reason = str(payload.get("reason", "")).strip()
                    if reason not in VALID_FLAG_REASONS:
                        self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Geçersiz raporlama sebebi."})
                        return
                    with open_db(db_path) as conn:
                        row = conn.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
                        if row is None:
                            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Bildirim bulunamadı."})
                            return
                        cur = conn.execute(
                            "INSERT OR IGNORE INTO report_flags (report_id, voter_hash, reason, created_at) VALUES (?, ?, ?, ?)",
                            (report_id, voter_hash, reason, now_iso),
                        )
                        if cur.rowcount > 0:
                            new_flags = int(row["flag_count"]) + 1
                            new_status = "flagged" if new_flags >= FLAG_HIDE_THRESHOLD else row["status"]
                            conn.execute(
                                "UPDATE reports SET flag_count = ?, status = ? WHERE id = ?",
                                (new_flags, new_status, report_id),
                            )
                            conn.commit()
                        updated = fetch_single_report(conn, report_id, voter_hash)
                    self._send_json(HTTPStatus.OK, updated)
                    return

            self._send_json(HTTPStatus.NOT_FOUND, {"error": "API uç noktası bulunamadı."})

    return SehrinSesiHandler


def create_server(
    host: str = "127.0.0.1",
    port: int = 8080,
    db_path: Path = DEFAULT_DB_PATH,
    static_dir: Path = DOCS_DIR,
    seed: bool = True,
) -> ThreadingHTTPServer:
    init_db(db_path=db_path, seed=seed)
    handler = make_handler(db_path=db_path, static_dir=static_dir)
    return ThreadingHTTPServer((host, port), handler)


def main() -> None:
    parser = argparse.ArgumentParser(description="Şehrin Sesi yerel/bulut web sunucusu")
    parser.add_argument("--host", default=os.environ.get("HOST", "127.0.0.1"), help="Dinlenecek IP (varsayılan: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", "8080")), help="Dinlenecek port (varsayılan: 8080)")
    args = parser.parse_args()

    server = create_server(host=args.host, port=args.port)
    print(f"Şehrin Sesi çalışıyor: http://{args.host}:{args.port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nSunucu kapatılıyor...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
