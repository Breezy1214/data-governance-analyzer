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

import json
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel

from app.scoring.models import AssessmentRequest

CATALOG_DIR = Path(__file__).parent / "obligation_catalog"
CURRENT_OBLIGATIONS_VERSION = "1.0"


class ObligationSource(BaseModel):
    publisher: str
    title: str
    url: str


class Obligation(BaseModel):
    """One documented assessment a jurisdiction requires or recommends."""

    id: str
    status: str
    title: str
    summary: str
    whyItApplies: str
    deadline: str
    sources: list[ObligationSource]


class ObligationResult(BaseModel):
    obligationsVersion: str
    obligationsCheckedOn: str
    obligationsDisclaimer: str
    requiredObligations: list[Obligation]
    recommendedObligations: list[Obligation]


@lru_cache(maxsize=4)
def _catalog(version: str) -> dict:
    path = CATALOG_DIR / f"v{version}.json"
    if not path.is_file():
        raise ValueError(f"Unknown obligations catalog version: {version!r}")
    return json.loads(path.read_text(encoding="utf-8"))


def _clause_matches(clause: dict, request: AssessmentRequest) -> bool:
    if "dataTypes" in clause and not set(clause["dataTypes"]) & set(request.dataTypes):
        return False
    return not ("purpose" in clause and request.purpose not in clause["purpose"])


def _applies(entry: dict, request: AssessmentRequest) -> bool:
    conditions = entry.get("conditions", {})

    wanted_locations = set(conditions.get("subjectLocations", []))
    if wanted_locations and not wanted_locations & set(request.subjectLocations):
        return False

    any_of = conditions.get("anyOf")
    return not (any_of and not any(_clause_matches(clause, request) for clause in any_of))


def map_obligations(
    request: AssessmentRequest,
    version: str = CURRENT_OBLIGATIONS_VERSION,
) -> ObligationResult:
    catalog = _catalog(version)
    sources = catalog["sources"]

    required: list[Obligation] = []
    recommended: list[Obligation] = []

    for entry in catalog["obligations"]:
        # An unverified citation is a legal claim nobody has checked.
        if not entry.get("verified") or not _applies(entry, request):
            continue

        obligation = Obligation(
            id=entry["id"],
            status=entry["status"],
            title=entry["title"],
            summary=entry["summary"],
            whyItApplies=entry["whyItApplies"],
            deadline=entry["deadline"],
            sources=[ObligationSource(**sources[key]) for key in entry.get("sourceIds", [])],
        )
        (required if entry["status"] == "required" else recommended).append(obligation)

    return ObligationResult(
        obligationsVersion=catalog["version"],
        obligationsCheckedOn=catalog["sourcesCheckedOn"],
        obligationsDisclaimer=catalog["disclaimer"],
        requiredObligations=required,
        recommendedObligations=recommended,
    )
