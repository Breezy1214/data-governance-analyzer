"""Read-only portfolio data. Filters and counts use the same authorized workspace snapshot."""
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel

from app.register.models import Status
from app.register.routes import Claims, Store, _require
from app.register.store import PORTFOLIO_VERSION_LIMIT, AssessmentNotFound
from app.scoring.models import RiskLevel

router = APIRouter(prefix="/portfolio", tags=["portfolio"])


class PortfolioFactor(BaseModel):
    ruleId: str
    label: str


class PortfolioVersion(BaseModel):
    id: UUID
    assessmentId: UUID
    ownerId: UUID
    ownerEmail: str | None
    version: int
    status: Status
    score: int
    level: RiskLevel
    savedAt: datetime
    purpose: str
    dataTypes: list[str]
    rulesVersion: str
    mappingVersion: str
    factors: list[PortfolioFactor]


class PortfolioSnapshot(BaseModel):
    asOf: datetime
    reviewIntervalDays: int
    versionLimit: int = PORTFOLIO_VERSION_LIMIT
    limitExceeded: bool = False
    versions: list[PortfolioVersion]


@router.get("/{workspace_id}", response_model=PortfolioSnapshot)
def portfolio(workspace_id: UUID, request: Request, response: Response, claims: Claims, store: Store):
    response.headers["Cache-Control"] = "no-store"
    try:
        rows = _require(store).portfolio_versions(claims["sub"], workspace_id)
    except AssessmentNotFound:
        raise HTTPException(404, "Workspace not found or unavailable to your role.") from None
    # Never publish truncated totals or histories as a complete workspace snapshot.
    limit_exceeded = len(rows) > PORTFOLIO_VERSION_LIMIT
    return PortfolioSnapshot(
        asOf=datetime.now(UTC),
        reviewIntervalDays=request.app.state.settings.portfolio_review_days,
        limitExceeded=limit_exceeded,
        versions=[PortfolioVersion(
            id=r["id"], assessmentId=r["assessment_id"], ownerId=r["owner_id"], ownerEmail=r["owner_email"],
            version=r["version"], status=r["status"], score=r["score"], level=r["risk_level"],
            savedAt=r["created_at"].astimezone(UTC), purpose=r["purpose"], dataTypes=r["data_types"],
            rulesVersion=r["rules_version"], mappingVersion=r["mapping_version"], factors=r["factors"],
        ) for r in ([] if limit_exceeded else rows)],
    )
