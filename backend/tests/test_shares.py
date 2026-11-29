"""Authorization for read-only share links (SCRUM-36)."""
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from helpers import sample_payload

from app.auth import require_session
from app.config import Settings
from app.main import create_app
from app.register.routes import register_store
from app.register.shares import digest
from app.register.store import AssessmentNotFound

OWNER = "00000000-0000-4000-8000-00000000000a"
OTHER = "00000000-0000-4000-8000-00000000000b"


class ShareStore:

    def __init__(self):
        self.versions = {}
        self.links = {}

    def add_version(self, user_id, version_id=None):
        version_id = version_id or uuid4()
        self.versions[version_id] = {
            "user_id": user_id, "assessment_id": uuid4(), "version": 1, "status": "approved",
            "answers": {**sample_payload(), "schemaVersion": "3.1"},
            "result": {"score": 28, "level": "LOW"}, "score": 28, "risk_level": "LOW",
            "created_at": datetime.now(UTC), "rules_version": "2.0", "mapping_version": "2.0",
        }
        return version_id

    def create_share_link(self, user_id, version_id, token_hash, days):
        version = self.versions.get(version_id)
        if version is None or version["user_id"] != user_id:
            raise AssessmentNotFound
        link_id = uuid4()
        self.links[link_id] = {
            "id": link_id, "token_hash": token_hash, "version_id": version_id,
            "created_at": datetime.now(UTC), "expires_at": datetime.now(UTC) + timedelta(days=days),
            "revoked_at": None,
        }
        link = self.links[link_id]
        return {"id": link_id, "created_at": link["created_at"], "expires_at": link["expires_at"]}

    def revoke_share_link(self, user_id, link_id):
        link = self.links.get(link_id)
        if link is None or link["revoked_at"] is not None:
            return False
        if self.versions[link["version_id"]]["user_id"] != user_id:
            return False
        link["revoked_at"] = datetime.now(UTC)
        return True

    def share_links_for(self, user_id, version_id):
        now = datetime.now(UTC)
        return [
            {**link, "active": link["revoked_at"] is None and link["expires_at"] > now}
            for link in self.links.values()
            if link["version_id"] == version_id
            and self.versions[link["version_id"]]["user_id"] == user_id
        ]

    def read_shared(self, token_hash):
        now = datetime.now(UTC)
        for link in self.links.values():
            if link["token_hash"] != token_hash:
                continue
            if link["revoked_at"] is not None or link["expires_at"] <= now:
                return None
            return {**self.versions[link["version_id"]], "expires_at": link["expires_at"]}
        return None


@pytest.fixture
def store():
    return ShareStore()


@pytest.fixture
def as_user(store):
    app = create_app(Settings(supabase_url="https://example.supabase.co"))
    app.dependency_overrides[register_store] = lambda: store
    user = {"sub": OWNER}
    app.dependency_overrides[require_session] = lambda: user
    client = TestClient(app)

    def client_for(user_id):
        user["sub"] = user_id
        return client

    return client_for


def make_link(as_user, store, owner=OWNER, days=30):
    version_id = store.add_version(owner)
    body = as_user(owner).post("/shares", json={"versionId": str(version_id), "days": days}).json()
    return version_id, body


def test_creates_a_link_the_owner_can_read_back_once(as_user, store):
    _, body = make_link(as_user, store)
    assert body["token"]
    assert UUID(body["id"])

    shared = as_user(OWNER).get(f"/shared/{body['token']}")
    assert shared.status_code == 200
    assert shared.json()["score"] == 28


def test_the_token_is_never_stored(as_user, store):
    _, body = make_link(as_user, store)
    stored = next(iter(store.links.values()))
    assert body["token"] not in str(stored)
    assert stored["token_hash"] == digest(body["token"])


def test_listing_links_never_returns_a_token_or_its_digest(as_user, store):
    version_id = store.add_version(OWNER)
    as_user(OWNER).post("/shares", json={"versionId": str(version_id)})

    listed = as_user(OWNER).get(f"/shares/{version_id}").json()
    assert len(listed) == 1
    assert set(listed[0]) == {"id", "createdAt", "expiresAt", "revokedAt", "active"}
    assert listed[0]["active"] is True


def test_cannot_share_someone_elses_assessment(as_user, store):
    version_id = store.add_version(OWNER)

    refused = as_user(OTHER).post("/shares", json={"versionId": str(version_id)})

    assert refused.status_code == 404
    assert store.links == {}


def test_a_revoked_link_stops_working_immediately(as_user, store):
    _, body = make_link(as_user, store)
    assert as_user(OWNER).get(f"/shared/{body['token']}").status_code == 200

    assert as_user(OWNER).delete(f"/shares/{body['id']}").status_code == 204

    gone = as_user(OWNER).get(f"/shared/{body['token']}")
    assert gone.status_code == 404
    assert "expired" in gone.json()["message"]


def test_revoking_is_not_something_another_account_can_do(as_user, store):
    _, body = make_link(as_user, store)

    assert as_user(OTHER).delete(f"/shares/{body['id']}").status_code == 404
    assert as_user(OWNER).get(f"/shared/{body['token']}").status_code == 200


def test_expiry_must_be_within_the_allowed_window(as_user, store):
    version_id = store.add_version(OWNER)
    for days in (0, -1, 91, 3650):
        refused = as_user(OWNER).post("/shares", json={"versionId": str(version_id), "days": days})
        assert refused.status_code == 422, days
    assert store.links == {}


def test_an_unknown_token_is_refused_the_same_way_as_a_revoked_one(as_user, store):
    _, body = make_link(as_user, store)
    as_user(OWNER).delete(f"/shares/{body['id']}")

    revoked = as_user(OWNER).get(f"/shared/{body['token']}")
    unknown = as_user(OWNER).get("/shared/not-a-real-token")

    assert revoked.status_code == unknown.status_code == 404
    without_id = lambda body: {k: v for k, v in body.items() if k != "requestId"}
    assert without_id(revoked.json()) == without_id(unknown.json())


def test_the_shared_view_carries_nothing_about_the_owner(as_user, store):
    _, body = make_link(as_user, store)

    shared = as_user(OWNER).get(f"/shared/{body['token']}").json()

    assert OWNER not in str(shared)
    assert set(shared) == {
        "assessmentId", "version", "status", "score", "level", "answers", "result",
        "savedAt", "rulesVersion", "mappingVersion", "expiresAt", "readOnly",
    }
    assert shared["readOnly"] is True


def test_the_shared_view_is_never_cached_or_indexed(as_user, store):
    _, body = make_link(as_user, store)

    shared = as_user(OWNER).get(f"/shared/{body['token']}")

    assert shared.headers["Cache-Control"] == "no-store"
    assert "noindex" in shared.headers["X-Robots-Tag"]


def test_only_reading_a_link_is_anonymous(as_user, store):
    _, body = make_link(as_user, store)
    app = create_app(Settings(supabase_url="https://example.supabase.co"))
    app.dependency_overrides[register_store] = lambda: store
    anonymous = TestClient(app)

    assert anonymous.post("/shares", json={"versionId": str(uuid4())}).status_code in (401, 403)
    assert anonymous.get(f"/shares/{uuid4()}").status_code in (401, 403)
    assert anonymous.delete(f"/shares/{body['id']}").status_code in (401, 403)
    assert anonymous.get(f"/shared/{body['token']}").status_code == 200
