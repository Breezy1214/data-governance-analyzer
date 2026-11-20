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

from app.scoring.models import (
    AssessmentRequest,
    Obligation,
    ObligationResult,
    ObligationSource,
)

__all__ = [
    "CATALOG_DIR",
    "CURRENT_OBLIGATIONS_VERSION",
    "Obligation",
    "ObligationResult",
    "ObligationSource",
    "map_obligations",
]

CATALOG_DIR = Path(__file__).parent / "obligation_catalog"
CURRENT_OBLIGATIONS_VERSION = "1.0"


# Cached because a published catalog version is immutable: v1.0 means the same five
# entries forever, and a change ships as a new version file. Editing one in place during
# development needs a process restart to take effect.
@lru_cache(maxsize=4)
def _catalog(version: str) -> dict:
    path = CATALOG_DIR / f"v{version}.json"
    if not path.is_file():
        raise ValueError(f"Unknown obligations catalog version: {version!r}")
    return json.loads(path.read_text(encoding="utf-8"))


def _clause_matches(clause: dict, request: AssessmentRequest) -> bool:
    """
    One clause of an ``anyOf``. Every key present must match; an absent key is not a
    constraint. The two keys match differently because the answers differ in shape:
    ``dataTypes`` is a multi-select, so one shared value is enough, while ``purpose``
    is a single answer that must be one of the values the clause lists.
    """
    if "dataTypes" in clause and not set(clause["dataTypes"]) & set(request.dataTypes):
        return False
    return not ("purpose" in clause and request.purpose not in clause["purpose"])


def _applies(entry: dict, request: AssessmentRequest) -> bool:
    """
    Whether this entry's conditions are met. Conditions are ANDed; a condition the entry
    omits is not a constraint, so an entry with no conditions at all applies to everyone.

    That default is deliberate: it is how a duty that holds regardless of where the
    subjects live can be written, and it means a malformed entry over-reports rather than
    silently disappearing. The catalog has no such entry today.
    """
    conditions = entry.get("conditions", {})

    # An entry with no subjectLocations clause is jurisdiction-independent. Otherwise one
    # of the places the user picked must be among the ones the entry names: answering
    # "notSure" therefore matches only the entry written for an unknown jurisdiction.
    wanted_locations = set(conditions.get("subjectLocations", []))
    if wanted_locations and not wanted_locations & set(request.subjectLocations):
        return False

    # anyOf is the "and the use case looks like this" half: when present, at least one
    # clause must hold. All four statutory entries use it, because living in the EU is not
    # by itself a reason to run a DPIA. JURISDICTION_UNKNOWN omits it on purpose: it fires
    # on the jurisdiction alone, since it is a prompt to answer the question, not a duty.
    any_of = conditions.get("anyOf")
    return not (any_of and not any(_clause_matches(clause, request) for clause in any_of))


def map_obligations(
    request: AssessmentRequest,
    version: str = CURRENT_OBLIGATIONS_VERSION,
) -> ObligationResult:
    """
    The documented assessments this use case triggers, split by strength of claim.

    Pure lookup over the catalog: same answers in, same obligations out, with no model
    and nothing inferred at request time. ``version`` is a parameter so a saved assessment
    can be re-read against the catalog it was produced under rather than today's.
    """
    catalog = _catalog(version)
    sources = catalog["sources"]

    required: list[Obligation] = []
    recommended: list[Obligation] = []

    for entry in catalog["obligations"]:
        # Fail closed on verification: an entry whose citations nobody has checked is an
        # unverified legal claim, so it is withheld even if its conditions match. This is
        # checked before _applies so an unverified entry costs nothing to skip.
        if not entry.get("verified") or not _applies(entry, request):
            continue

        obligation = Obligation(
            id=entry["id"],
            status=entry["status"],
            title=entry["title"],
            summary=entry["summary"],
            whyItApplies=entry["whyItApplies"],
            deadline=entry["deadline"],
            # Sources are stored once and referenced by id, so two entries citing the
            # same statute cannot drift apart. A missing id is a KeyError on purpose:
            # shipping an obligation with a dangling citation is worse than failing here.
            sources=[ObligationSource(**sources[key]) for key in entry.get("sourceIds", [])],
        )
        # Anything not explicitly "required" is treated as merely recommended, so a typo
        # in the catalog understates the duty rather than inventing a legal obligation.
        (required if entry["status"] == "required" else recommended).append(obligation)

    return ObligationResult(
        obligationsVersion=catalog["version"],
        obligationsCheckedOn=catalog["sourcesCheckedOn"],
        obligationsDisclaimer=catalog["disclaimer"],
        requiredObligations=required,
        recommendedObligations=recommended,
    )
