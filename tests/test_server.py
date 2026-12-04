import json
import os
import stat
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

import server


def sample_state():
    state = server.default_state()
    state.update(
        {
            "visibility": "CONFIDENTIEL",
            "status": "ACTIVITÉ INHABITUELLE DÉTECTÉE",
            "analysis_status": "private-analysis-marker",
            "detected_at": "2047-03-12T11:01",
            "reference": "private-reference-marker",
            "messages": {
                "confidential": "Message public confidentiel",
                "partial": "Message partiel autorisé",
                "public": "Message officiel autorisé",
            },
            "updates": [
                {
                    "id": "confidential-update",
                    "at": "2047-03-12T11:05",
                    "title": "Brouillon privé",
                    "description": "private-update-marker",
                    "category": "informations_complementaires",
                    "level": "CONFIDENTIEL",
                    "published": True,
                },
                {
                    "id": "partial-update",
                    "at": "2047-03-12T11:06",
                    "title": "Information partielle publiée",
                    "description": "Résumé autorisé",
                    "category": "evolution_signal",
                    "level": "INFORMATION PARTIELLE",
                    "published": True,
                },
                {
                    "id": "public-update",
                    "at": "2047-03-12T11:07",
                    "title": "Communication officielle",
                    "description": "Texte officiel",
                    "category": "communications_officielles",
                    "level": "PUBLIC",
                    "published": True,
                },
                {
                    "id": "draft-update",
                    "at": "2047-03-12T11:08",
                    "title": "Brouillon non publié",
                    "description": "draft-marker",
                    "category": "resultats_analyses",
                    "level": "PUBLIC",
                    "published": False,
                },
            ],
        }
    )
    return state


class PublicAlertFilteringTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.store = server.AlertStore(Path(self.temp_dir.name) / "private" / "state.json")
        self.store.replace(sample_state())

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_confidential_mode_never_returns_private_metadata_or_updates(self):
        result = self.store.public_view()
        serialized = json.dumps(result)

        self.assertEqual(result["visibility"], "CONFIDENTIEL")
        self.assertEqual(result["message"], "Message public confidentiel")
        self.assertEqual(result["updates"], [])
        self.assertIsNone(result["metadata"]["detected_at"])
        self.assertIsNone(result["metadata"]["reference"])
        self.assertNotIn("private-analysis-marker", serialized)
        self.assertNotIn("private-update-marker", serialized)
        self.assertNotIn("Message partiel autorisé", serialized)
        self.assertNotIn("Message officiel autorisé", serialized)

    def test_partial_mode_only_returns_published_partial_updates(self):
        state = self.store.snapshot()
        state["visibility"] = "INFORMATION PARTIELLE"
        self.store.replace(state)
        result = self.store.public_view()

        self.assertEqual(result["message"], "Message partiel autorisé")
        self.assertEqual([update["id"] for update in result["updates"]], ["partial-update"])
        self.assertEqual(result["metadata"]["reference"], "private-reference-marker")
        self.assertNotIn("private-update-marker", json.dumps(result))
        self.assertNotIn("Texte officiel", json.dumps(result))
        self.assertNotIn("draft-marker", json.dumps(result))

    def test_public_mode_includes_only_approved_nonconfidential_updates(self):
        state = self.store.snapshot()
        state["visibility"] = "PUBLIC"
        self.store.replace(state)
        result = self.store.public_view()

        self.assertEqual(result["message"], "Message officiel autorisé")
        self.assertEqual(
            {update["id"] for update in result["updates"]},
            {"partial-update", "public-update"},
        )
        self.assertNotIn("private-update-marker", json.dumps(result))
        self.assertNotIn("draft-marker", json.dumps(result))
        self.assertNotIn("Message partiel autorisé", json.dumps(result))


class AlertPersistenceTests(unittest.TestCase):
    def test_private_data_is_persisted_with_restricted_file_permissions(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "private" / "state.json"
            store = server.AlertStore(path)
            store.replace(sample_state())

            restored = server.AlertStore(path).snapshot()
            self.assertEqual(restored["messages"]["partial"], "Message partiel autorisé")
            self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
            self.assertEqual(stat.S_IMODE(os.stat(path.parent).st_mode), 0o700)


class AdminHTTPTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        store = server.AlertStore(Path(self.temp_dir.name) / "private" / "state.json")
        self.httpd = server.AuroraHTTPServer(
            ("127.0.0.1", 0), server.AuroraHandler, store, "test-password-long-enough", False
        )
        self.thread = threading.Thread(target=self.httpd.serve_forever)
        self.thread.start()
        self.origin = f"http://127.0.0.1:{self.httpd.server_port}"
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor()
        )

    def tearDown(self):
        self.httpd.shutdown()
        self.thread.join()
        self.httpd.server_close()
        self.temp_dir.cleanup()

    def request(self, path, method="GET", payload=None, headers=None):
        request_headers = dict(headers or {})
        data = None
        if payload is not None:
            data = json.dumps(payload).encode("utf-8")
            request_headers["Content-Type"] = "application/json"
        request = urllib.request.Request(
            f"{self.origin}{path}", data=data, method=method, headers=request_headers
        )
        return self.opener.open(request)

    def test_admin_requires_login_and_csrf_before_publishing_changes(self):
        session = json.loads(self.request("/api/admin/session").read())
        self.assertFalse(session["authenticated"])
        with self.assertRaises(urllib.error.HTTPError) as unauthorized:
            self.request("/api/admin/state")
        self.assertEqual(unauthorized.exception.code, 401)

        with self.assertRaises(urllib.error.HTTPError) as origin_rejected:
            self.request(
                "/api/admin/login",
                method="POST",
                payload={"password": "test-password-long-enough"},
            )
        self.assertEqual(origin_rejected.exception.code, 403)

        login = self.request(
            "/api/admin/login",
            method="POST",
            payload={"password": "test-password-long-enough"},
            headers={"Origin": self.origin},
        )
        csrf = json.loads(login.read())["csrf_token"]
        session = json.loads(self.request("/api/admin/session").read())
        self.assertTrue(session["authenticated"])
        private_state = json.loads(self.request("/api/admin/state").read())["state"]
        private_state["visibility"] = "PUBLIC"
        private_state["messages"]["public"] = "Official message"
        private_state["updates"] = [
            {
                "id": "approved",
                "at": "2047-03-12T11:10",
                "title": "Mise à jour autorisée",
                "description": "Résumé destiné au public",
                "category": "informations_complementaires",
                "level": "PUBLIC",
                "published": True,
            },
            {
                "id": "confidential",
                "at": "2047-03-12T11:11",
                "title": "Mise à jour confidentielle",
                "description": "private-update-marker",
                "category": "resultats_analyses",
                "level": "CONFIDENTIEL",
                "published": True,
            },
        ]

        with self.assertRaises(urllib.error.HTTPError) as csrf_rejected:
            self.request(
                "/api/admin/state",
                method="POST",
                payload=private_state,
                headers={"Origin": self.origin, "X-CSRF-Token": "invalid"},
            )
        self.assertEqual(csrf_rejected.exception.code, 403)

        self.request(
            "/api/admin/state",
            method="POST",
            payload=private_state,
            headers={"Origin": self.origin, "X-CSRF-Token": csrf},
        )
        public_result = json.loads(self.request("/api/alert").read())
        self.assertEqual(public_result["visibility"], "PUBLIC")
        self.assertEqual([update["id"] for update in public_result["updates"]], ["approved"])
        self.assertEqual(public_result["updates"][0]["title"], "Mise à jour autorisée")
        self.assertNotIn("private-analysis-marker", json.dumps(public_result))
        self.assertNotIn("private-update-marker", json.dumps(public_result))


if __name__ == "__main__":
    unittest.main()
