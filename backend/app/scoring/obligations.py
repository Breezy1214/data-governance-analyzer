"""Jurisdiction-aware legal obligations (SCRUM-33).

The catalog in ``obligation_catalog/v<version>.json`` says which documented
assessments a jurisdiction requires, separated from what is merely
recommended. Each entry carries dated citations to primary sources; an
entry whose citations have not been verified is never returned, so an
unchecked legal claim cannot reach a user.

This is guidance, not legal advice: applicability depends on facts the
questionnaire does not collect, such as the organisation's role, scale,
and contracts.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.scoring.models import (
    AssessmentRequest,
    CatalogSource,
    DataType,
    Obligation,
    ObligationResult,
    Purpose,
    SubjectLocation,
)
from app.scoring.rules import duplicates

__all__ = ["CATALOG_DIR", "CURRENT_OBLIGATIONS_VERSION", "ObligationCatalog", "map_obligations"]

CATALOG_DIR = Path(__file__).parent / "obligation_catalog"
CURRENT_OBLIGATIONS_VERSION = "1.0"


class ObligationClause(BaseModel):
    """
    One clause of an ``anyOf``. Every key present must match; an absent key is not a
    constraint. ``dataTypes`` is a multi-select, so one shared value is enough, while
    ``purpose`` is a single answer that must be one of the values listed.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)
    dataTypes: tuple[DataType, ...] | None = None
    purpose: tuple[Purpose, ...] | None = None

    def matches(self, request: AssessmentRequest) -> bool:
        if self.dataTypes is not None and not set(self.dataTypes) & set(request.dataTypes):
            return False
        return self.purpose is None or request.purpose in self.purpose


class ObligationConditions(BaseModel):
    """
    ANDed; an omitted condition is not a constraint. With no ``subjectLocations`` an entry
    is jurisdiction-independent; otherwise one place the user picked must be listed, so
    "notSure" matches only the entry written for an unknown jurisdiction. With ``anyOf``,
    at least one clause must hold: living in the EU is not by itself a reason for a DPIA.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)
    subjectLocations: tuple[SubjectLocation, ...] = ()
    anyOf: tuple[ObligationClause, ...] = ()

    def met_by(self, request: AssessmentRequest) -> bool:
        if self.subjectLocations and not set(self.subjectLocations) & set(request.subjectLocations):
            return False
        return not self.anyOf or any(clause.matches(request) for clause in self.anyOf)


class CatalogObligation(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    id: str = Field(min_length=1)
    # Anything not "required" is reported as recommended, so a typo understates a duty
    # rather than inventing a legal obligation.
    status: str = Field(min_length=1)
    title: str = Field(min_length=1)
    summary: str = Field(min_length=1)
    whyItApplies: str = Field(min_length=1)
    deadline: str = Field(min_length=1)
    sourceIds: tuple[str, ...] = ()
    verified: bool = False
    conditions: ObligationConditions = ObligationConditions()


class ObligationCatalog(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)
    version: str
    approvalStatus: Literal["pending", "approved"]
    source: str
    sourcesCheckedOn: str
    disclaimer: str = Field(min_length=1)
    sources: dict[str, CatalogSource]
    obligations: tuple[CatalogObligation, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_references(self) -> ObligationCatalog:
        repeated = duplicates(tuple(entry.id for entry in self.obligations))
        if repeated:
            raise ValueError(f"Duplicate obligation IDs: {repeated}")
        for entry in self.obligations:
            unknown = set(entry.sourceIds) - self.sources.keys()
            if unknown:
                raise ValueError(f"{entry.id} cites unknown sources: {unknown}")
        return self


# A published catalog version is immutable; a change ships as a new version file.
@lru_cache(maxsize=4)
def _catalog(version: str) -> ObligationCatalog:
    path = CATALOG_DIR / f"v{version}.json"
    if not path.is_file():
        raise ValueError(f"Unknown obligations catalog version: {version!r}")
    catalog = ObligationCatalog.model_validate_json(path.read_text(encoding="utf-8"))
    if catalog.version != version:
        raise ValueError("Obligations catalog filename and declared version disagree")
    return catalog


def map_obligations(
    request: AssessmentRequest,
    version: str = CURRENT_OBLIGATIONS_VERSION,
) -> ObligationResult:
    """
    The documented assessments this use case triggers, split by strength of claim.

    Pure lookup over the catalog: same answers in, same obligations out. ``version`` is a
    parameter so a saved assessment can be re-read against the catalog it was produced under.
    """
    catalog = _catalog(version)
    required: list[Obligation] = []
    recommended: list[Obligation] = []

    for entry in catalog.obligations:
        # Fail closed: an unverified entry is withheld even if its conditions match.
        if not entry.verified or not entry.conditions.met_by(request):
            continue
        obligation = Obligation(
            **entry.model_dump(exclude={"sourceIds", "verified", "conditions"}),
            sources=[catalog.sources[key] for key in entry.sourceIds],
        )
        (required if entry.status == "required" else recommended).append(obligation)

    return ObligationResult(
        obligationsVersion=catalog.version,
        obligationsCheckedOn=catalog.sourcesCheckedOn,
        obligationsDisclaimer=catalog.disclaimer,
        requiredObligations=required,
        recommendedObligations=recommended,
    )
