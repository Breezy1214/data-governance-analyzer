"""
Read-only share links for legal or partner review (SCRUM-36).

A share link lets someone without an account read one saved assessment. That makes the
token a bearer credential, so it is treated like one:

* It is generated here with ``secrets.token_urlsafe`` and only its SHA-256 digest is
  stored. The token is in the creating response and nowhere else, and cannot be shown
  again — losing it means minting a new link, not recovering the old one.
* Every link expires, and the database caps the window independently of this module.
* The shared view carries the assessment and nothing about the person who shared it.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response
from psycopg import Error as DatabaseError
from pydantic import BaseModel, ConfigDict, Field

from app.register.models import Status
from app.register.routes import Claims, Store, _require
from app.scoring.models import RiskLevel

router = APIRouter(prefix="/shares", tags=["shares"])
public_router = APIRouter(prefix="/shared", tags=["shares"])

# 32 bytes of entropy, URL-safe. Long enough that guessing is not a threat worth modelling.
TOKEN_BYTES = 32
MIN_DAYS, MAX_DAYS, DEFAULT_DAYS = 1, 90, 30

# One message for a token that is unknown, expired or revoked. Telling them apart would
# confirm that a link once existed, which is more than an anonymous caller should learn.
GONE = "That link has expired, been revoked, or never existed."
DENIED = "That assessment could not be found."


def digest(token: str) -> bytes:
    return hashlib.sha256(token.encode("utf-8")).digest()


class CreateShare(BaseModel):
    model_config = ConfigDict(extra="forbid")

    versionId: UUID
    days: int = Field(default=DEFAULT_DAYS, ge=MIN_DAYS, le=MAX_DAYS)


class ShareLink(BaseModel):
    """A link as its owner sees it afterwards: never the token, which is unrecoverable."""

    id: UUID
    createdAt: datetime
    expiresAt: datetime
    revokedAt: datetime | None
    active: bool


class CreatedShare(BaseModel):
    id: UUID
    token: str
    expiresAt: datetime


class SharedAssessment(BaseModel):
    """
    What an anonymous reader gets. There is deliberately no owner, no reviewer and no
    account id: the point of the link is the assessment, not the person who shared it.
    """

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


def _active(row: dict, now: datetime) -> bool:
    return row["revoked_at"] is None and row["expires_at"] > now


@router.post("", response_model=CreatedShare, status_code=201)
def create_share(payload: CreateShare, response: Response, claims: Claims, store: Store):
    response.headers["Cache-Control"] = "no-store"
    token = secrets.token_urlsafe(TOKEN_BYTES)
    try:
        created = _require(store).create_share_link(
            claims["sub"], payload.versionId, digest(token), payload.days
        )
    except DatabaseError as error:
        # 42501 is the function refusing a version the caller does not own.
        if getattr(error, "sqlstate", None) == "42501":
            raise HTTPException(404, DENIED) from None
        raise
    return CreatedShare(id=created["id"], token=token, expiresAt=created["expires_at"])


@router.get("/{version_id}", response_model=list[ShareLink])
def list_shares(version_id: UUID, response: Response, claims: Claims, store: Store):
    response.headers["Cache-Control"] = "no-store"
    now = datetime.now(UTC)
    rows = _require(store).share_links_for(claims["sub"], version_id)
    return [
        ShareLink(
            id=row["id"], createdAt=row["created_at"], expiresAt=row["expires_at"],
            revokedAt=row["revoked_at"], active=_active(row, now),
        )
        for row in rows
    ]


@router.delete("/{link_id}", status_code=204)
def revoke_share(link_id: UUID, response: Response, claims: Claims, store: Store):
    response.headers["Cache-Control"] = "no-store"
    if not _require(store).revoke_share_link(claims["sub"], link_id):
        # Already revoked, not yours, or never existed — all the same answer.
        raise HTTPException(404, DENIED)
    return Response(status_code=204)


@public_router.get("/{token}", response_model=SharedAssessment)
def read_shared(token: str, response: Response, store: Store):
    """Anonymous. Expiry and revocation are enforced by the database, not by this route."""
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
