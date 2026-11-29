from contextlib import nullcontext
from datetime import UTC, datetime
from unittest.mock import Mock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from psycopg import OperationalError
from psycopg.errors import InsufficientPrivilege

from app.auth import require_session
from app.main import create_app
from app.register.routes import register_store
from app.register.store import PORTFOLIO_VERSION_LIMIT, AssessmentNotFound, PostgresRegisterStore

USER = "00000000-0000-4000-8000-000000000001"
WORKSPACE = "00000000-0000-4000-8000-000000000002"
ROW = {
    "id": WORKSPACE, "assessment_id": WORKSPACE, "owner_id": USER, "owner_email": None,
    "version": 1, "status": "approved", "score": 20, "risk_level": "LOW",
    "created_at": datetime(2026, 1, 1, tzinfo=UTC), "purpose": "analytics", "data_types": [],
    "rules_version": "2.0", "factors": [],
}


@pytest.fixture
def fixture():
    app = create_app()
    store = Mock()
    store.portfolio_versions.return_value = ([], False)
    app.dependency_overrides[register_store] = lambda: store
    app.dependency_overrides[require_session] = lambda: {"sub": USER}
    return TestClient(app), store, app


def test_snapshot_uses_verified_user_and_selected_workspace(fixture):
    client, store, _ = fixture
    store.portfolio_versions.return_value = ([dict(ROW, owner_email="owner@example.test", answers={"secret": 1})], False)
    response = client.get(f"/portfolio/{WORKSPACE}")
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    store.portfolio_versions.assert_called_once_with(USER, UUID(WORKSPACE))
    data = response.json()
    assert data["versions"][0]["ownerEmail"] == "owner@example.test"
    assert data["limitExceeded"] is False
    assert "secret" not in response.text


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


def _store(rows=None, error=None):
    store = PostgresRegisterStore.__new__(PostgresRegisterStore)
    conn = Mock()
    conn.execute.return_value.fetchall.return_value = rows
    conn.execute.side_effect = error
    store._as_user = Mock(return_value=nullcontext(conn))
    return store


def test_store_returns_every_version_up_to_the_limit():
    rows = [dict(ROW, version=i + 1) for i in range(PORTFOLIO_VERSION_LIMIT)]
    assert _store(rows).portfolio_versions(USER, UUID(WORKSPACE)) == (rows, False)


def test_store_never_returns_partial_history_over_the_limit():
    rows = [ROW] * (PORTFOLIO_VERSION_LIMIT + 1)
    assert _store(rows).portfolio_versions(USER, UUID(WORKSPACE)) == ([], True)


def test_store_hides_workspaces_outside_the_callers_review_role():
    with pytest.raises(AssessmentNotFound):
        _store(error=InsufficientPrivilege("Not permitted")).portfolio_versions(USER, UUID(WORKSPACE))
