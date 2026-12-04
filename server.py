from __future__ import annotations

import copy
import hmac
import json
import mimetypes
import os
import secrets
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parent
PRIVATE_DATA_PATH = Path(
    os.environ.get(
        "AURORA_ALERT_DATA",
        str(Path.home() / ".aurora-private" / "alert-state.json"),
    )
).expanduser().resolve()
LEVELS = ("CONFIDENTIEL", "INFORMATION PARTIELLE", "PUBLIC")
LEVEL_KEYS = {
    "CONFIDENTIEL": "confidential",
    "INFORMATION PARTIELLE": "partial",
    "PUBLIC": "public",
}
CATEGORIES = {
    "informations_complementaires",
    "resultats_analyses",
    "evolution_signal",
    "communications_officielles",
}
COOKIE_NAME = "aurora_admin_session"
SESSION_SECONDS = 30 * 60
MAX_REQUEST_BYTES = 1_000_000
CONFIDENTIAL_MESSAGE = (
    "Nos systèmes de surveillance ont détecté un signal inhabituel. "
    "L'événement fait actuellement l'objet d'analyses complémentaires. "
    "De nouvelles informations seront communiquées lorsque les éléments "
    "pourront être rendus publics."
)
PUBLIC_ANALYSIS_STATUS = "Analyses complémentaires en cours"


def default_state() -> dict:
    return {
        "visibility": "CONFIDENTIEL",
        "status": "ACTIVITÉ INHABITUELLE DÉTECTÉE",
        "analysis_status": PUBLIC_ANALYSIS_STATUS,
        "detected_at": "",
        "reference": "",
        "messages": {
            "confidential": CONFIDENTIAL_MESSAGE,
            "partial": "",
            "public": "",
        },
        "updates": [],
        "last_updated": "",
    }


def clean_text(value: object, field: str, limit: int, required: bool = False) -> str:
    if not isinstance(value, str):
        raise ValueError(f"Le champ « {field} » doit être du texte.")
    value = value.strip()
    if required and not value:
        raise ValueError(f"Le champ « {field} » est obligatoire.")
    if len(value) > limit:
        raise ValueError(f"Le champ « {field} » dépasse la longueur autorisée.")
    return value


def clean_datetime(value: object, field: str, required: bool = False) -> str:
    value = clean_text(value, field, 40, required)
    if value:
        try:
            datetime.fromisoformat(value)
        except ValueError as error:
            raise ValueError(f"La date « {field} » n'est pas valide.") from error
    return value


def normalize_state(data: object) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Le contenu de l'alerte doit être un objet.")

    visibility = data.get("visibility")
    if visibility not in LEVELS:
        raise ValueError("Le niveau de visibilité n'est pas valide.")

    messages = data.get("messages")
    if not isinstance(messages, dict):
        raise ValueError("Les communications publiques sont invalides.")
    clean_messages = {
        "confidential": clean_text(
            messages.get("confidential"), "message confidentiel", 2000, True
        ),
        "partial": clean_text(messages.get("partial", ""), "message partiel", 2000),
        "public": clean_text(messages.get("public", ""), "message public", 2000),
    }
    if visibility == "INFORMATION PARTIELLE" and not clean_messages["partial"]:
        raise ValueError("Rédigez le message autorisé avant de passer en information partielle.")
    if visibility == "PUBLIC" and not clean_messages["public"]:
        raise ValueError("Rédigez la communication officielle avant de passer en public.")

    updates = data.get("updates")
    if not isinstance(updates, list) or len(updates) > 500:
        raise ValueError("La liste des mises à jour est invalide.")
    clean_updates = []
    seen_ids = set()
    for update in updates:
        if not isinstance(update, dict):
            raise ValueError("Une mise à jour est invalide.")
        update_id = clean_text(update.get("id"), "identifiant de mise à jour", 80, True)
        if update_id in seen_ids:
            raise ValueError("Les identifiants des mises à jour doivent être uniques.")
        seen_ids.add(update_id)

        category = update.get("category")
        level = update.get("level")
        if not isinstance(category, str) or category not in CATEGORIES or level not in LEVELS:
            raise ValueError("La rubrique ou le niveau d'une mise à jour est invalide.")
        if not isinstance(update.get("published"), bool):
            raise ValueError("Le statut de publication doit être confirmé.")
        clean_updates.append(
            {
                "id": update_id,
                "at": clean_datetime(update.get("at"), "date de mise à jour", True),
                "title": clean_text(update.get("title"), "titre", 160, True),
                "description": clean_text(update.get("description"), "description", 4000, True),
                "category": category,
                "level": level,
                "published": update["published"],
            }
        )

    last_updated = clean_datetime(data.get("last_updated", ""), "dernière mise à jour")
    return {
        "visibility": visibility,
        "status": clean_text(data.get("status"), "statut de l'alerte", 180, True),
        "analysis_status": clean_text(
            data.get("analysis_status", ""), "statut de l'analyse", 180
        ),
        "detected_at": clean_datetime(data.get("detected_at", ""), "date de détection"),
        "reference": clean_text(data.get("reference", ""), "référence", 100),
        "messages": clean_messages,
        "updates": clean_updates,
        "last_updated": last_updated,
    }


class AlertStore:
    def __init__(self, path: Path):
        try:
            path.relative_to(ROOT)
        except ValueError:
            pass
        else:
            raise RuntimeError("Le fichier de données doit rester hors du répertoire public.")
        self.path = path
        self.lock = threading.RLock()
        self.state = self._read()

    def _read(self) -> dict:
        if not self.path.exists():
            return default_state()
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            raise RuntimeError("Le fichier privé des alertes est illisible.") from error
        try:
            return normalize_state(data)
        except ValueError as error:
            raise RuntimeError("Le fichier privé des alertes contient un état invalide.") from error

    def snapshot(self) -> dict:
        with self.lock:
            return copy.deepcopy(self.state)

    def replace(self, data: object) -> dict:
        with self.lock:
            updated = normalize_state(data)
            updated["last_updated"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
            self._write(updated)
            self.state = updated
            return copy.deepcopy(updated)

    def _write(self, state: dict) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        os.chmod(self.path.parent, 0o700)

        file_descriptor, temporary_name = tempfile.mkstemp(
            prefix=".alert-state-", suffix=".tmp", dir=self.path.parent
        )
        try:
            os.fchmod(file_descriptor, 0o600)
            with os.fdopen(file_descriptor, "w", encoding="utf-8") as file:
                json.dump(state, file, ensure_ascii=False, indent=2)
                file.write("\n")
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary_name, self.path)
        except OSError:
            try:
                os.close(file_descriptor)
            except OSError:
                pass
            try:
                os.unlink(temporary_name)
            except FileNotFoundError:
                pass
            raise

    def public_view(self) -> dict:
        state = self.snapshot()
        visibility = state["visibility"]
        if visibility == "CONFIDENTIEL":
            message = state["messages"]["confidential"]
            metadata = {
                "detected_at": None,
                "analysis_status": PUBLIC_ANALYSIS_STATUS,
                "last_updated": None,
                "reference": None,
            }
            updates = []
        else:
            key = LEVEL_KEYS[visibility]
            message = state["messages"][key]
            metadata = {
                "detected_at": state["detected_at"] or None,
                "analysis_status": state["analysis_status"] or None,
                "last_updated": state["last_updated"] or None,
                "reference": state["reference"] or None,
            }
            updates = []
            for update in state["updates"]:
                if not update["published"] or update["level"] == "CONFIDENTIEL":
                    continue
                if visibility == "INFORMATION PARTIELLE" and update["level"] != visibility:
                    continue
                updates.append(
                    {
                        "id": update["id"],
                        "at": update["at"],
                        "title": update["title"],
                        "description": update["description"],
                        "category": update["category"],
                        "level": update["level"],
                    }
                )

        return {
            "visibility": visibility,
            "status": state["status"],
            "message": message,
            "metadata": metadata,
            "updates": updates,
        }


class AuroraHTTPServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, handler, store: AlertStore, password: str, secure_cookie: bool):
        super().__init__(address, handler)
        self.store = store
        self.admin_password = password
        self.secure_cookie = secure_cookie
        self.sessions: dict[str, dict] = {}
        self.login_attempts: dict[str, tuple[int, float]] = {}
        self.auth_lock = threading.RLock()


class AuroraHandler(BaseHTTPRequestHandler):
    server_version = "Aurora"
    sys_version = ""

    def log_message(self, format_string: str, *args) -> None:
        print(f"{self.address_string()} - {format_string % args}")

    def end_headers(self) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' "
            "https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; "
            "img-src 'self' data:; connect-src 'self'; object-src 'none'; "
            "base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
        )
        if self.server.secure_cookie:
            self.send_header("Strict-Transport-Security", "max-age=31536000")
        super().end_headers()

    def send_json(self, status: int, data: dict, extra_headers: dict | None = None) -> None:
        body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for name, value in extra_headers.items():
                self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def send_error_json(self, status: int, message: str) -> None:
        self.send_json(status, {"error": message})

    def same_origin_request(self) -> bool:
        origin = self.headers.get("Origin")
        host = self.headers.get("Host")
        if not origin or not host:
            return False
        parsed = urlsplit(origin)
        return parsed.scheme in {"http", "https"} and parsed.netloc.lower() == host.lower()

    def read_json(self) -> dict:
        if not self.headers.get("Content-Type", "").lower().startswith("application/json"):
            raise ValueError("Le type de contenu doit être application/json.")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as error:
            raise ValueError("La longueur de la requête est invalide.") from error
        if length < 1 or length > MAX_REQUEST_BYTES:
            raise ValueError("La taille de la requête est invalide.")
        try:
            data = json.loads(self.rfile.read(length))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ValueError("Le JSON envoyé est invalide.") from error
        if not isinstance(data, dict):
            raise ValueError("Le corps de la requête doit être un objet JSON.")
        return data

    def current_session(self) -> tuple[str | None, dict | None]:
        try:
            cookies = SimpleCookie(self.headers.get("Cookie", ""))
        except CookieError:
            return None, None
        cookie = cookies.get(COOKIE_NAME)
        if cookie is None:
            return None, None
        token = cookie.value
        with self.server.auth_lock:
            session = self.server.sessions.get(token)
            if session and session["expires"] <= time.monotonic():
                self.server.sessions.pop(token, None)
                session = None
        return token, session

    def require_admin(self) -> tuple[str, dict] | None:
        token, session = self.current_session()
        if not token or not session:
            self.send_error_json(401, "Authentification requise.")
            return None
        return token, session

    def require_csrf(self, session: dict) -> bool:
        if not self.same_origin_request():
            self.send_error_json(403, "Origine de requête refusée.")
            return False
        submitted = self.headers.get("X-CSRF-Token", "")
        if not submitted or not hmac.compare_digest(submitted, session["csrf"]):
            self.send_error_json(403, "Jeton de sécurité invalide.")
            return False
        return True

    def failed_login_allowed(self) -> bool:
        address = self.client_address[0]
        now = time.monotonic()
        with self.server.auth_lock:
            attempts, reset_at = self.server.login_attempts.get(address, (0, now + 900))
            if reset_at <= now:
                attempts, reset_at = 0, now + 900
            if attempts >= 5:
                return False
            self.server.login_attempts[address] = (attempts + 1, reset_at)
            return True

    def do_GET(self) -> None:
        path = urlsplit(self.path).path
        if path == "/api/alert":
            self.send_json(200, self.server.store.public_view())
            return
        if path == "/api/admin/session":
            _, session = self.current_session()
            self.send_json(200, {"authenticated": session is not None})
            return
        if path == "/api/admin/state":
            authenticated = self.require_admin()
            if authenticated is None:
                return
            _, session = authenticated
            self.send_json(
                200,
                {"csrf_token": session["csrf"], "state": self.server.store.snapshot()},
            )
            return
        if path in {"/admin", "/admin/"}:
            self.serve_static("admin.html", no_store=True)
            return
        self.serve_static(path)

    def do_POST(self) -> None:
        path = urlsplit(self.path).path
        if path == "/api/admin/login":
            self.login()
        elif path == "/api/admin/logout":
            self.logout()
        elif path == "/api/admin/state":
            self.save_state()
        else:
            self.send_error_json(404, "Route introuvable.")

    def login(self) -> None:
        if not self.same_origin_request():
            self.send_error_json(403, "Origine de requête refusée.")
            return
        if len(self.server.admin_password) < 16:
            self.send_error_json(
                503,
                "L'administration est désactivée : configurez un mot de passe de 16 caractères minimum.",
            )
            return
        if not self.failed_login_allowed():
            self.send_error_json(429, "Trop de tentatives. Réessayez dans 15 minutes.")
            return
        try:
            payload = self.read_json()
        except ValueError as error:
            self.send_error_json(400, str(error))
            return
        password = payload.get("password")
        if not isinstance(password, str) or not hmac.compare_digest(
            password.encode("utf-8"), self.server.admin_password.encode("utf-8")
        ):
            self.send_error_json(401, "Identifiants invalides.")
            return

        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(32)
        with self.server.auth_lock:
            self.server.login_attempts.pop(self.client_address[0], None)
            expired = [
                session_token
                for session_token, session in self.server.sessions.items()
                if session["expires"] <= time.monotonic()
            ]
            for session_token in expired:
                self.server.sessions.pop(session_token, None)
            self.server.sessions[token] = {
                "csrf": csrf,
                "expires": time.monotonic() + SESSION_SECONDS,
            }
        cookie = (
            f"{COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Strict; "
            f"Max-Age={SESSION_SECONDS}"
        )
        if self.server.secure_cookie:
            cookie += "; Secure"
        self.send_json(200, {"csrf_token": csrf}, {"Set-Cookie": cookie})

    def logout(self) -> None:
        authenticated = self.require_admin()
        if authenticated is None:
            return
        token, session = authenticated
        if not self.require_csrf(session):
            return
        with self.server.auth_lock:
            self.server.sessions.pop(token, None)
        cookie = f"{COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0"
        if self.server.secure_cookie:
            cookie += "; Secure"
        self.send_json(200, {"ok": True}, {"Set-Cookie": cookie})

    def save_state(self) -> None:
        authenticated = self.require_admin()
        if authenticated is None:
            return
        _, session = authenticated
        if not self.require_csrf(session):
            return
        try:
            payload = self.read_json()
            state = self.server.store.replace(payload)
        except ValueError as error:
            self.send_error_json(400, str(error))
            return
        except OSError:
            self.send_error_json(500, "La sauvegarde persistante a échoué.")
            return
        self.send_json(200, {"state": state})

    def serve_static(self, requested_path: str, no_store: bool = False) -> None:
        decoded_path = unquote(requested_path)
        if decoded_path in {"", "/"}:
            decoded_path = "/index.html"
        try:
            file_path = (ROOT / decoded_path.lstrip("/")).resolve()
            file_path.relative_to(ROOT)
        except (OSError, ValueError):
            self.send_error_json(404, "Ressource introuvable.")
            return
        if file_path.suffix.lower() not in {
            ".html",
            ".css",
            ".js",
            ".svg",
            ".png",
            ".jpg",
            ".jpeg",
            ".pdf",
        } or not file_path.is_file():
            self.send_error_json(404, "Ressource introuvable.")
            return
        try:
            body = file_path.read_bytes()
        except OSError:
            self.send_error_json(404, "Ressource introuvable.")
            return
        content_type, _ = mimetypes.guess_type(str(file_path))
        if content_type is None:
            content_type = "application/octet-stream"
        if content_type.startswith("text/") or content_type in {
            "application/javascript",
            "image/svg+xml",
        }:
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        if no_store:
            self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)


def main() -> None:
    password = os.environ.get("AURORA_ADMIN_PASSWORD", "")
    secure_cookie = os.environ.get("AURORA_SECURE_COOKIE", "").lower() in {
        "1",
        "true",
        "yes",
    }
    host = os.environ.get("AURORA_HOST", "127.0.0.1")
    port = int(os.environ.get("AURORA_PORT", "8080"))
    store = AlertStore(PRIVATE_DATA_PATH)
    server = AuroraHTTPServer((host, port), AuroraHandler, store, password, secure_cookie)
    print(f"Aurora disponible sur http://{host}:{port}")
    print("Les données d'alerte sont stockées hors du répertoire public.")
    if len(password) < 16:
        print("Administration désactivée : configurez AURORA_ADMIN_PASSWORD (16 caractères minimum).")
    if not secure_cookie:
        print("Mode local : pour la production HTTPS, activez AURORA_SECURE_COOKIE=1.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt du serveur Aurora.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
