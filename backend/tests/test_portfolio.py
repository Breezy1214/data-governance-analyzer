from datetime import UTC, datetime
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from psycopg import OperationalError

from app.auth import require_session
from app.config import Settings
from app.main import create_app
from app.register.routes import register_store
from app.register.store import AssessmentNotFound

USER = "00000000-0000-4000-8000-000000000001"
WORKSPACE = "00000000-0000-4000-8000-000000000002"


@pytest.fixture
def fixture():
    app = create_app(Settings(portfolio_review_days=180))
    store = Mock()
    store.portfolio_versions.return_value = []
    app.dependency_overrides[register_store] = lambda: store
    app.dependency_overrides[require_session] = lambda: {"sub": USER}
    return TestClient(app), store, app


def test_snapshot_uses_verified_user_and_selected_workspace(fixture):
    client, store, _ = fixture
    store.portfolio_versions.return_value = [{
        "id": WORKSPACE, "assessment_id": WORKSPACE, "owner_id": USER, "owner_name": "Owner",
        "version": 1, "status": "approved", "score": 20, "risk_level": "LOW",
        "created_at": datetime(2026, 1, 1, tzinfo=UTC), "purpose": "analytics", "data_types": [],
        "rules_version": "2.0", "mapping_version": "2.0", "factors": [],
        "description": "must not be returned", "result": {"secret": "excluded"},
    }]
    response = client.get(f"/portfolio/{WORKSPACE}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    store.portfolio_versions.assert_called_once_with(USER, UUID(WORKSPACE))
    data = response.json()
    assert data["reviewIntervalDays"] == 180
    assert data["versions"][0]["ownerId"] == USER
    assert "must not" not in response.text and "secret" not in response.text


def test_empty_workspace_is_not_an_access_error(fixture):
    client, _, _ = fixture
    assert client.get(f"/portfolio/{WORKSPACE}").json()["versions"] == []


def test_signed_out_invalid_and_forbidden_requests(fixture):
    client, store, app = fixture
    assert client.get("/portfolio/not-a-uuid").status_code == 422
    store.portfolio_versions.assert_not_called()
    store.portfolio_versions.side_effect = AssessmentNotFound
    assert client.get(f"/portfolio/{WORKSPACE}").status_code == 404
    del app.dependency_overrides[require_session]
    store.reset_mock()
    assert client.get(f"/portfolio/{WORKSPACE}").status_code == 401
    store.portfolio_versions.assert_not_called()


def test_database_failure_is_safe_and_never_becomes_demo_data(fixture):
    client, store, _ = fixture
    store.portfolio_versions.side_effect = OperationalError("PRIVATE connection detail")
    response = client.get(f"/portfolio/{WORKSPACE}")
    assert response.status_code == 503
    assert "PRIVATE" not in response.text and "versions" not in response.json()


@pytest.mark.parametrize("days", [0, -1, 3651])
def test_invalid_review_interval_is_rejected(days):
    with pytest.raises(ValueError, match="PORTFOLIO_REVIEW_DAYS"):
        Settings(portfolio_review_days=days)
