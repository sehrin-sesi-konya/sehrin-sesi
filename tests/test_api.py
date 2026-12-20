# -*- coding: utf-8 -*-
import json
import os
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from urllib import error, request

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import app as sehrin_sesi  # noqa: E402


class SehrinSesiApiTests(unittest.TestCase):
    def setUp(self) -> None:
        os.environ["SEHRIN_SESI_QUIET"] = "1"
        self.tmpdir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmpdir.name) / "test.db"
        self.server = sehrin_sesi.create_server(
            host="127.0.0.1",
            port=0,
            db_path=self.db_path,
            static_dir=ROOT / "docs",
            seed=True,
        )
        self.port = self.server.server_address[1]
        self.base_url = f"http://127.0.0.1:{self.port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=3)
        self.tmpdir.cleanup()

    def _req(self, method: str, path: str, body=None, token: str | None = None):
        headers = {}
        data = None
        if body is not None:
            data = json.dumps(body).encode("utf-8")
            headers["Content-Type"] = "application/json"
        if token:
            headers["X-Client-Token"] = token
        req = request.Request(self.base_url + path, data=data, headers=headers, method=method)
        try:
            with request.urlopen(req, timeout=5) as resp:
                raw = resp.read().decode("utf-8")
                return resp.status, resp.headers.get("Content-Type", ""), raw
        except error.HTTPError as e:
            raw = e.read().decode("utf-8")
            return e.code, e.headers.get("Content-Type", ""), raw

    def test_health_static_and_seed(self) -> None:
        status, _, raw = self._req("GET", "/api/health")
        self.assertEqual(status, 200)
        health = json.loads(raw)
        self.assertEqual(health["status"], "ok")
        self.assertEqual(health["mode"], "sqlite")
        self.assertEqual(health["count"], 8)

        st_html, ct_html, html = self._req("GET", "/")
        self.assertEqual(st_html, 200)
        self.assertIn("text/html", ct_html)
        self.assertIn("Şehrin Sesi", html)

        st_cfg, ct_cfg, cfg_js = self._req("GET", "/config.js")
        self.assertEqual(st_cfg, 200)
        self.assertIn("javascript", ct_cfg)
        self.assertIn("SEHRIN_SESI_CONFIG", cfg_js)

        st_rep, _, rep_raw = self._req("GET", "/api/reports")
        self.assertEqual(st_rep, 200)
        reports = json.loads(rep_raw)["reports"]
        self.assertEqual(len(reports), 8)
        self.assertTrue(any(r["is_stale"] for r in reports))
        self.assertTrue(any(r["status"] == "resolved" for r in reports))

        st_stats, _, stats_raw = self._req("GET", "/api/stats")
        self.assertEqual(st_stats, 200)
        stats = json.loads(stats_raw)
        self.assertEqual(stats["total_reports"], 8)
        self.assertEqual(stats["resolved_reports"], 1)
        self.assertEqual(stats["stale_reports"], 1)
        self.assertGreater(stats["total_supports"], 100)

    def test_create_report_and_guards(self) -> None:
        # Geçerli bildirim
        payload = {
            "title": "Fakülte girişinde kırık kaldırım taşı",
            "description": "Mühendislik fakültesi yaya yolunda kırık taş nedeniyle düşme riski bulunuyor.",
            "category": "infra",
            "lifecycle": "persistent",
            "neighborhood": "Selçuklu · Alaaddin Keykubat Kampüsü",
            "lat": 38.0235,
            "lng": 32.5105,
        }
        status, _, raw = self._req("POST", "/api/reports", body=payload, token="user-a")
        self.assertEqual(status, 201)
        created = json.loads(raw)
        self.assertEqual(created["support_count"], 1)
        self.assertTrue(created["viewer_supported"])
        self.assertEqual(created["status"], "open")

        # PII koruması: cep telefonu
        pii_phone = dict(payload, description="İsterseniz 0532 123 45 67 numarasından ulaşabilirsiniz.")
        st_p, _, raw_p = self._req("POST", "/api/reports", body=pii_phone, token="user-a")
        self.assertEqual(st_p, 400)
        self.assertIn("Gizlilik", json.loads(raw_p)["error"])

        # PII koruması: 11 haneli T.C. kimlik no
        pii_tc = dict(payload, description="T.C. kimlik numaram 12345678901 olarak kaydedilsin.")
        st_tc, _, raw_tc = self._req("POST", "/api/reports", body=pii_tc, token="user-a")
        self.assertEqual(st_tc, 400)
        self.assertIn("Gizlilik", json.loads(raw_tc)["error"])

        # Konya dışı koordinat
        out_of_area = dict(payload, lat=41.0082, lng=28.9784)
        st_loc, _, raw_loc = self._req("POST", "/api/reports", body=out_of_area, token="user-a")
        self.assertEqual(st_loc, 400)
        self.assertIn("Konya", json.loads(raw_loc)["error"])

    def test_support_toggle_and_stale_revival(self) -> None:
        _, _, rep_raw = self._req("GET", "/api/reports")
        reports = json.loads(rep_raw)["reports"]
        stale = next(r for r in reports if r["is_stale"])
        rid = stale["id"]
        old_count = stale["support_count"]

        # İlk destek -> sayı artar, bayatlık kalkar
        st1, _, r1 = self._req("POST", f"/api/reports/{rid}/support", token="reviver-1")
        self.assertEqual(st1, 200)
        d1 = json.loads(r1)
        self.assertEqual(d1["support_count"], old_count + 1)
        self.assertTrue(d1["viewer_supported"])
        self.assertFalse(d1["is_stale"])

        # Aynı kullanıcı tekrar -> destek geri alınır
        st2, _, r2 = self._req("POST", f"/api/reports/{rid}/support", token="reviver-1")
        self.assertEqual(st2, 200)
        d2 = json.loads(r2)
        self.assertEqual(d2["support_count"], old_count)
        self.assertFalse(d2["viewer_supported"])

    def test_resolve_threshold_two_distinct_users(self) -> None:
        _, _, rep_raw = self._req("GET", "/api/reports")
        target = next(r for r in json.loads(rep_raw)["reports"] if r["status"] == "open" and r["resolve_votes"] == 0)
        rid = target["id"]

        self._req("POST", f"/api/reports/{rid}/resolve", token="u1")
        # Aynı kullanıcı ikinci kez oylayamaz
        st_dup, _, r_dup = self._req("POST", f"/api/reports/{rid}/resolve", token="u1")
        self.assertEqual(st_dup, 200)
        self.assertEqual(json.loads(r_dup)["resolve_votes"], 1)
        self.assertEqual(json.loads(r_dup)["status"], "open")

        # İkinci farklı kullanıcı onayladığında 'resolved' olur
        st_ok, _, r_ok = self._req("POST", f"/api/reports/{rid}/resolve", token="u2")
        self.assertEqual(st_ok, 200)
        self.assertEqual(json.loads(r_ok)["resolve_votes"], 2)
        self.assertEqual(json.loads(r_ok)["status"], "resolved")

    def test_flag_threshold_hides_report(self) -> None:
        _, _, rep_raw = self._req("GET", "/api/reports")
        target = next(r for r in json.loads(rep_raw)["reports"] if r["status"] == "open")
        rid = target["id"]

        self._req("POST", f"/api/reports/{rid}/flag", body={"reason": "yanlis_bilgi"}, token="m1")
        self._req("POST", f"/api/reports/{rid}/flag", body={"reason": "uygunsuz"}, token="m2")
        st3, _, r3 = self._req("POST", f"/api/reports/{rid}/flag", body={"reason": "guncel_degil"}, token="m3")
        self.assertEqual(st3, 200)
        self.assertEqual(json.loads(r3)["status"], "flagged")

        # Varsayılan listede gizlenir, include_flagged=1 ile görünür
        _, _, list_raw = self._req("GET", "/api/reports")
        ids_default = [r["id"] for r in json.loads(list_raw)["reports"]]
        self.assertNotIn(rid, ids_default)

        _, _, list_all_raw = self._req("GET", "/api/reports?include_flagged=1")
        ids_all = [r["id"] for r in json.loads(list_all_raw)["reports"]]
        self.assertIn(rid, ids_all)

    def test_path_traversal_blocked(self) -> None:
        status, _, _ = self._req("GET", "/../app.py")
        self.assertIn(status, (403, 404))


if __name__ == "__main__":
    unittest.main()
