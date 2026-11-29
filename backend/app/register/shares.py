"""Read-only share links (SCRUM-36). The token is a bearer credential: only its SHA-256 digest is stored."""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field

from app.register.models import Status
from app.register.routes import NOT_FOUND, Claims, Store, _require
from app.register.store import AssessmentNotFound
from app.scoring.models import RiskLevel

router = APIRouter(prefix="/shares", tags=["shares"])
public_router = APIRouter(prefix="/shared", tags=["shares"])

TOKEN_BYTES = 32
MIN_DAYS, MAX_DAYS, DEFAULT_DAYS = 1, 90, 30

# One answer for unknown, expired and revoked, so a reader cannot learn a link once existed.
GONE = "That link has expired, been revoked, or never existed."


def digest(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


class CreateShare(BaseModel):
    model_config = ConfigDict(extra="forbid")

    versionId: UUID
    days: int = Field(default=DEFAULT_DAYS, ge=MIN_DAYS, le=MAX_DAYS)


class ShareLink(BaseModel):

    id: UUID
    createdAt: datetime
    expiresAt: datetime
    revokedAt: datetime | None
    active: bool


class CreatedShare(BaseModel):
    id: UUID
    token: str
    createdAt: datetime
    expiresAt: datetime


class SharedAssessment(BaseModel):
    """What an anonymous reader gets: deliberately no owner, reviewer or account id."""

    assessmentId: UUID
    version: int
    status: Status
    score: int
    level: RiskLevel
    answers: dict
    result: dict
    savedAt: datetime
    rulesVersion: str
    mappingVersion: str
    expiresAt: datetime
    readOnly: Literal[True] = True


@router.post("", response_model=CreatedShare, status_code=201)
def create_share(payload: CreateShare, response: Response, claims: Claims, store: Store):
    response.headers["Cache-Control"] = "no-store"
    token = secrets.token_urlsafe(TOKEN_BYTES)
    try:
        created = _require(store).create_share_link(
            claims["sub"], payload.versionId, digest(token), payload.days
        )
    except AssessmentNotFound:
        raise HTTPException(404, NOT_FOUND) from None
    return CreatedShare(
        id=created["id"], token=token, createdAt=created["created_at"], expiresAt=created["expires_at"]
    )


@router.get("/{version_id}", response_model=list[ShareLink])
def list_shares(version_id: UUID, response: Response, claims: Claims, store: Store):
    response.headers["Cache-Control"] = "no-store"
    rows = _require(store).share_links_for(claims["sub"], version_id)
    return [
        ShareLink(
            id=row["id"], createdAt=row["created_at"], expiresAt=row["expires_at"],
            revokedAt=row["revoked_at"], active=row["active"],
        )
        for row in rows
    ]


@router.delete("/{link_id}", status_code=204)
def revoke_share(link_id: UUID, claims: Claims, store: Store):
    if not _require(store).revoke_share_link(claims["sub"], link_id):
        raise HTTPException(404, NOT_FOUND)
    return Response(status_code=204, headers={"Cache-Control": "no-store"})


@public_router.get("/{token}", response_model=SharedAssessment)
def read_shared(token: str, response: Response, store: Store):
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    row = _require(store).read_shared(digest(token))
    if row is None:
        raise HTTPException(404, GONE)
    return SharedAssessment(
        assessmentId=row["assessment_id"], version=row["version"], status=row["status"],
        score=row["score"], level=row["risk_level"], answers=row["answers"], result=row["result"],
        savedAt=row["created_at"], rulesVersion=row["rules_version"],
        mappingVersion=row["mapping_version"], expiresAt=row["expires_at"],
    )
