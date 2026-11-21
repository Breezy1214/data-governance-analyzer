"""Jurisdiction-aware legal obligations (SCRUM-33)."""

import json

import pytest
from helpers import SCENARIOS, sample_payload, sample_request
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
        ({"conditions": {"anyOf": [{"regulations": ["hippa"]}]}}, "regulations"),
        ({"conditions": {"unless": [{"dataTypes": ["helth"]}]}}, "dataTypes"),
        ({"conditions": {"unless": [{}]}}, "at least one answer"),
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


def test_an_exempted_duty_without_its_flag_fails_to_load():
    """Dropping the "confirm the exemption" entry would make the state duty vanish without a word."""
    unflagged = [entry for entry in CATALOG["obligations"] if entry["id"] != "CPPA_HIPAA_EXEMPTION"]
    with pytest.raises(ValidationError, match="CPPA_RISK_ASSESSMENT has an exemption"):
        ObligationCatalog.model_validate({**CATALOG, "obligations": unflagged})


def test_the_unconfirmed_location_dpia_uses_the_gdpr_dpia_triggers():
    by_id = {entry["id"]: entry for entry in CATALOG["obligations"]}
    unconfirmed = by_id["GDPR_DPIA_LOCATION_UNCONFIRMED"]["conditions"]["anyOf"]
    assert all(clause["regulations"] == ["gdpr"] for clause in unconfirmed)
    triggers = [{key: value for key, value in clause.items() if key != "regulations"} for clause in unconfirmed]
    assert triggers == by_id["GDPR_DPIA"]["conditions"]["anyOf"]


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


# --- HIPAA: state laws exempt covered entities and PHI ---------------------

def test_the_clinic_demo_asks_about_the_hipaa_exemption_instead_of_asserting_a_state_duty():
    result = map_obligations(AssessmentRequest(**SCENARIOS["clinic-ai-vendor"]))
    assert result.requiredObligations == []
    assert ids(result.recommendedObligations) == ["US_STATE_HIPAA_EXEMPTION"]


@pytest.mark.parametrize(
    ("location", "duty", "exemption"),
    [
        ("otherUsStates", "US_STATE_DPA", "US_STATE_HIPAA_EXEMPTION"),
        ("california", "CPPA_RISK_ASSESSMENT", "CPPA_HIPAA_EXEMPTION"),
    ],
)
def test_health_data_under_hipaa_is_not_reported_as_a_state_duty(location, duty, exemption):
    result = map_obligations(
        sample_request(dataTypes=["health"], purpose="advertising", regulations=["hipaa"], subjectLocations=[location]),
    )
    assert duty not in ids(result.requiredObligations)
    assert exemption in ids(result.recommendedObligations)
    check = next(item for item in result.recommendedObligations if item.id == exemption)
    assert check.sources and "outside" in check.summary


@pytest.mark.parametrize(
    ("location", "duty", "exemption"),
    [
        ("otherUsStates", "US_STATE_DPA", "US_STATE_HIPAA_EXEMPTION"),
        ("california", "CPPA_RISK_ASSESSMENT", "CPPA_HIPAA_EXEMPTION"),
    ],
)
def test_health_data_without_hipaa_still_requires_the_state_assessment(location, duty, exemption):
    result = map_obligations(sample_request(dataTypes=["health"], regulations=["ccpa"], subjectLocations=[location]))
    assert duty in ids(result.requiredObligations)
    assert exemption not in ids(result.recommendedObligations)


def test_hipaa_does_not_exempt_a_use_case_without_health_data():
    result = map_obligations(
        sample_request(purpose="advertising", regulations=["hipaa"], subjectLocations=["otherUsStates", "california"]),
    )
    assert {"US_STATE_DPA", "CPPA_RISK_ASSESSMENT"} <= set(ids(result.requiredObligations))
    assert not {"US_STATE_HIPAA_EXEMPTION", "CPPA_HIPAA_EXEMPTION"} & set(ids(result.recommendedObligations))


# --- US states: only what Virginia and Connecticut list ---------------------


@pytest.mark.parametrize(
    "answers",
    [{"dataTypes": ["health"]}, {"purpose": "advertising"}, {"purpose": "enrichment"}],
)
def test_listed_heightened_risk_processing_requires_a_state_assessment(answers):
    result = map_obligations(sample_request(subjectLocations=["otherUsStates"], **answers))
    assert "US_STATE_DPA" in ids(result.requiredObligations)


@pytest.mark.parametrize(
    "answers",
    [{"dataTypes": ["gov"]}, {"dataTypes": ["financial"]}, {"purpose": "ai"}],
)
def test_unlisted_processing_does_not_require_a_state_assessment(answers):
    result = map_obligations(sample_request(subjectLocations=["otherUsStates"], **answers))
    assert "US_STATE_DPA" not in ids(result.requiredObligations)


@pytest.mark.parametrize("data_type", ["gov", "financial"])
def test_government_ids_and_financial_data_flag_states_that_treat_them_as_sensitive(data_type):
    result = map_obligations(sample_request(dataTypes=[data_type], subjectLocations=["otherUsStates"]))
    assert "US_STATE_SENSITIVE_IDENTIFIERS" in ids(result.recommendedObligations)
    assert result.requiredObligations == []


# --- The UK is its own jurisdiction -----------------------------------------


def test_uk_subjects_get_the_uk_gdpr_dpia_not_the_eu_one():
    result = map_obligations(sample_request(dataTypes=["health"], purpose="ai", subjectLocations=["uk"]))
    assert ids(result.requiredObligations) == ["UK_GDPR_DPIA"]
    assert "EU_AI_ACT_CLASSIFICATION" not in ids(result.recommendedObligations)
    dpia = result.requiredObligations[0]
    assert any(source.url.startswith("https://www.legislation.gov.uk/") for source in dpia.sources)
    assert not any("eur-lex" in source.url for source in dpia.sources)


def test_eu_subjects_do_not_get_the_uk_entry():
    result = map_obligations(sample_request(dataTypes=["health"], subjectLocations=["euEea"]))
    assert "UK_GDPR_DPIA" not in ids(result.requiredObligations)


def test_uk_and_eu_subjects_together_get_both_dpias():
    result = map_obligations(sample_request(dataTypes=["health"], subjectLocations=["euEea", "uk"]))
    assert {"GDPR_DPIA", "UK_GDPR_DPIA"} <= set(ids(result.requiredObligations))


# --- GDPR selected, location unknown ----------------------------------------


def test_gdpr_with_an_unconfirmed_location_flags_a_likely_dpia():
    result = map_obligations(sample_request(dataTypes=["health"], regulations=["gdpr"], subjectLocations=["notSure"]))
    assert result.requiredObligations == []
    assert ids(result.recommendedObligations) == ["JURISDICTION_UNKNOWN", "GDPR_DPIA_LOCATION_UNCONFIRMED"]


@pytest.mark.parametrize(
    "answers",
    [
        {"dataTypes": ["health"], "regulations": ["none"]},
        {"dataTypes": ["names"], "purpose": "analytics", "regulations": ["gdpr"]},
    ],
)
def test_the_likely_dpia_needs_both_gdpr_and_a_dpia_trigger(answers):
    result = map_obligations(sample_request(subjectLocations=["notSure"], **answers))
    assert "GDPR_DPIA_LOCATION_UNCONFIRMED" not in ids(result.recommendedObligations)


def test_the_likely_dpia_is_not_shown_once_a_location_is_known():
    result = map_obligations(sample_request(dataTypes=["health"], regulations=["gdpr"], subjectLocations=["euEea"]))
    assert "GDPR_DPIA_LOCATION_UNCONFIRMED" not in ids(result.recommendedObligations)


# --- whyItApplies must be true for every answer that triggers the entry ------

# A phrase each trigger value must be named by, so the explanation covers every way in.
TRIGGER_WORDS = {
    "subjectLocations": {
        "euEea": "EU or EEA",
        "uk": "United Kingdom",
        "california": "California",
        "otherUsStates": "US states other than California",
        "notSure": "not confirmed",
    },
    "dataTypes": {"health": "health", "gov": "government", "financial": "financial"},
    "purpose": {"advertising": "advertising", "enrichment": "enrichment", "ai": ("AI", "automated decision-making")},
    "regulations": {"gdpr": "GDPR", "hipaa": "HIPAA"},
}


def _named(text, words):
    return any(word in text for word in ((words,) if isinstance(words, str) else words))


@pytest.mark.parametrize("entry", CATALOG["obligations"], ids=lambda entry: entry["id"])
def test_why_it_applies_names_every_trigger(entry):
    conditions = entry["conditions"]
    triggers = [("subjectLocations", value) for value in conditions.get("subjectLocations", [])]
    for clause in conditions.get("anyOf", []):
        triggers += [(key, value) for key, values in clause.items() for value in values]
    for key, value in triggers:
        assert _named(entry["whyItApplies"], TRIGGER_WORDS[key][value]), (entry["id"], key, value)
