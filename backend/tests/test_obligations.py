"""Jurisdiction-aware legal obligations (SCRUM-33)."""

import json

import pytest
from helpers import sample_payload, sample_request
from pydantic import ValidationError

from app.scoring import AssessmentRequest, score_assessment
from app.scoring.obligations import (
    CATALOG_DIR,
    CURRENT_OBLIGATIONS_VERSION,
    ObligationCatalog,
    map_obligations,
)

CATALOG = json.loads((CATALOG_DIR / f"v{CURRENT_OBLIGATIONS_VERSION}.json").read_text(encoding="utf-8"))


def ids(obligations):
    return [item.id for item in obligations]


def test_eu_sensitive_data_requires_a_gdpr_dpia():
    result = map_obligations(sample_request(dataTypes=["health"], subjectLocations=["euEea"]))
    assert "GDPR_DPIA" in ids(result.requiredObligations)
    dpia = next(item for item in result.requiredObligations if item.id == "GDPR_DPIA")
    assert dpia.sources and all(source.url.startswith("https://") for source in dpia.sources)


def test_california_sensitive_data_requires_a_cppa_assessment_with_its_attestation_date():
    result = map_obligations(sample_request(dataTypes=["health"], subjectLocations=["california"]))
    cppa = next(item for item in result.requiredObligations if item.id == "CPPA_RISK_ASSESSMENT")
    assert "1 April 2028" in cppa.deadline
    assert "1 January 2026" in cppa.deadline


def test_other_us_states_require_a_state_data_protection_assessment():
    result = map_obligations(sample_request(purpose="advertising", subjectLocations=["otherUsStates"]))
    assert "US_STATE_DPA" in ids(result.requiredObligations)


def test_ai_training_for_eu_subjects_flags_the_ai_act_as_recommended_not_required():
    result = map_obligations(sample_request(purpose="ai", subjectLocations=["euEea"]))
    assert "EU_AI_ACT_CLASSIFICATION" in ids(result.recommendedObligations)
    assert "EU_AI_ACT_CLASSIFICATION" not in ids(result.requiredObligations)
    ai_act = next(item for item in result.recommendedObligations if item.id == "EU_AI_ACT_CLASSIFICATION")
    assert "2 December 2027" in ai_act.deadline


def test_unconfirmed_locations_ask_rather_than_assert():
    result = map_obligations(sample_request(subjectLocations=["notSure"]))
    assert result.requiredObligations == []
    assert "JURISDICTION_UNKNOWN" in ids(result.recommendedObligations)


def test_a_low_risk_internal_case_carries_no_required_obligation():
    result = map_obligations(
        sample_request(dataTypes=["names"], purpose="analytics", subjectLocations=["other"]),
    )
    assert result.requiredObligations == []


def test_obligations_are_separated_by_status():
    result = map_obligations(
        sample_request(dataTypes=["health"], purpose="ai", subjectLocations=["euEea", "california"]),
    )
    assert all(item.status == "required" for item in result.requiredObligations)
    assert all(item.status == "recommended" for item in result.recommendedObligations)
    assert {"GDPR_DPIA", "CPPA_RISK_ASSESSMENT"} <= set(ids(result.requiredObligations))


def test_scored_assessments_carry_the_catalog_version_and_disclaimer():
    response = score_assessment(sample_request(dataTypes=["health"], subjectLocations=["euEea"]))
    assert response.obligationsVersion == CURRENT_OBLIGATIONS_VERSION
    assert response.obligationsCheckedOn == CATALOG["sourcesCheckedOn"]
    assert "not legal advice" in response.obligationsDisclaimer


# --- Catalog integrity: an unchecked legal claim must never reach a user ----


def test_every_obligation_cites_a_verified_primary_source():
    for entry in CATALOG["obligations"]:
        assert entry["verified"] is True, f"{entry['id']} is unverified and would be hidden"
        for key in entry["sourceIds"]:
            assert key in CATALOG["sources"], f"{entry['id']} cites unknown source {key}"


def test_an_unverified_entry_is_never_returned(monkeypatch):
    unchecked = {
        "id": "UNCHECKED_CLAIM",
        "status": "required",
        "title": "An unchecked obligation",
        "summary": "x",
        "whyItApplies": "x",
        "deadline": "x",
        "sourceIds": [],
        "verified": False,
        "conditions": {},
    }
    patched = ObligationCatalog.model_validate({**CATALOG, "obligations": [*CATALOG["obligations"], unchecked]})
    monkeypatch.setattr("app.scoring.obligations._catalog", lambda version: patched)
    result = map_obligations(sample_request(subjectLocations=["euEea"]))
    assert "UNCHECKED_CLAIM" not in ids(result.requiredObligations)


def test_every_obligation_states_why_it_applies_and_when():
    for entry in CATALOG["obligations"]:
        assert entry["whyItApplies"].strip()
        assert entry["deadline"].strip()


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"sourceIds": ["NOT_A_SOURCE"]}, "unknown sources"),
        ({"conditions": {"subjectLocations": ["eu"]}}, "subjectLocations"),
        ({"conditions": {"anyOf": [{"dataTypes": ["helth"]}]}}, "dataTypes"),
    ],
)
def test_a_malformed_catalog_fails_to_load(change, message):
    """A typo in a condition would otherwise silently withhold a required duty."""
    broken = {**CATALOG, "obligations": [{**CATALOG["obligations"][0], **change}]}
    with pytest.raises(ValidationError, match=message):
        ObligationCatalog.model_validate(broken)


def test_duplicate_obligation_ids_fail_to_load():
    first = CATALOG["obligations"][0]
    with pytest.raises(ValidationError, match="Duplicate"):
        ObligationCatalog.model_validate({**CATALOG, "obligations": [first, first]})


def test_unknown_catalog_version_is_rejected():
    with pytest.raises(ValueError, match="Unknown obligations catalog"):
        map_obligations(sample_request(), version="9.9")


# --- The new question ------------------------------------------------------


def test_a_3_0_caller_gets_a_3_0_result():
    """The frontend and API deploy separately; a client still on 3.0 rejects any other version."""
    payload = sample_payload(schemaVersion="3.0")
    del payload["subjectLocations"]
    assert score_assessment(AssessmentRequest(**payload)).schemaVersion == "3.0"
    assert score_assessment(sample_request()).schemaVersion == "3.1"


def test_omitted_subject_locations_fall_back_to_not_sure():
    """A 3.0 payload stays valid; it just cannot earn a jurisdiction-specific duty."""
    payload = sample_payload()
    del payload["subjectLocations"]
    request = AssessmentRequest(**payload)
    assert request.subjectLocations == ["notSure"]


def test_not_sure_withholds_jurisdiction_specific_obligations():
    """Without a stated jurisdiction we name no statute, but we still say something."""
    stated = map_obligations(sample_request(dataTypes=["health"], subjectLocations=["euEea"]))
    unstated = map_obligations(sample_request(dataTypes=["health"], subjectLocations=["notSure"]))

    assert "GDPR_DPIA" in ids(stated.requiredObligations)
    assert "GDPR_DPIA" not in ids(unstated.requiredObligations)


def test_a_required_duty_must_cite_a_primary_source():
    """A statutory claim with no citation is unattributable, so the catalog must not carry one."""
    for entry in CATALOG["obligations"]:
        if entry["status"] == "required":
            assert entry["sourceIds"], entry["id"]


def test_every_catalog_source_is_an_https_url():
    for source_id, source in CATALOG["sources"].items():
        assert source["url"].startswith("https://"), source_id
        assert source["publisher"] and source["title"], source_id


def test_not_sure_cannot_be_combined_with_a_known_location():
    with pytest.raises(ValidationError, match="notSure"):
        AssessmentRequest(**sample_payload(subjectLocations=["euEea", "notSure"]))


def test_duplicate_locations_are_rejected():
    with pytest.raises(ValidationError, match="unique"):
        AssessmentRequest(**sample_payload(subjectLocations=["euEea", "euEea"]))


def test_obligations_do_not_change_the_score():
    """Obligations are informational: scoring stays deterministic and unchanged."""
    eu = score_assessment(sample_request(subjectLocations=["euEea"]))
    unknown = score_assessment(sample_request(subjectLocations=["notSure"]))
    assert eu.score == unknown.score
    assert eu.level == unknown.level
