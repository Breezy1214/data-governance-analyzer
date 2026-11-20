"""Versioned request/response schemas for the risk-scoring service."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

SCHEMA_VERSION = "3.1"

DataType = Literal["names", "emails", "phone", "postal", "device", "adId", "gov", "health", "financial"]
Purpose = Literal["overlap", "enrichment", "healthResearch", "fraud", "advertising", "ai", "analytics", "other"]
Participants = Literal["internal", "onePartner", "multiplePartners"]
IdentifierProtection = Literal["notExchanged", "cleartext", "hashedTokenized", "encryptedDecrypted", "cleanRoom", "notSure"]
EnvironmentControl = Literal["own", "partner", "thirdParty", "notSure"]
Regulation = Literal["gdpr", "hipaa", "ccpa", "none", "notSure"]
SubjectLocation = Literal["euEea", "california", "otherUsStates", "other", "notSure"]
YesNo = Literal["yes", "no"]
YesNoUnsure = Literal["yes", "no", "notSure"]
RiskLevel = Literal["LOW", "MEDIUM", "HIGH"]


def _require_unique(values: list[str], name: str) -> None:
    if len(values) != len(set(values)):
        raise ValueError(f"{name} must be unique")


class AssessmentRequest(BaseModel):
    """Questionnaire responses for a single proposed data use case."""

    model_config = ConfigDict(extra="forbid")

    # 3.0 payloads stay valid: subjectLocations was added in 3.1 and defaults to
    # "notSure", which withholds every jurisdiction-specific obligation.
    schemaVersion: Literal["3.0", "3.1"] = SCHEMA_VERSION
    dataTypes: list[DataType] = Field(min_length=1, max_length=9)
    purpose: Purpose
    participants: Participants
    identifierProtection: IdentifierProtection
    custodyChange: YesNoUnsure
    environmentControl: EnvironmentControl
    reusableKeys: YesNoUnsure
    smallResults: YesNoUnsure
    combined: YesNo
    retainedArtifacts: YesNoUnsure
    secondaryUse: YesNo
    regulations: list[Regulation] = Field(min_length=1, max_length=5)
    subjectLocations: list[SubjectLocation] = Field(
        default_factory=lambda: ["notSure"], min_length=1, max_length=5
    )
    identifierConsistency: YesNoUnsure

    @field_validator("dataTypes")
    @classmethod
    def data_types_must_be_unique(cls, value: list[DataType]) -> list[DataType]:
        _require_unique(value, "data types")
        return value

    @field_validator("subjectLocations")
    @classmethod
    def subject_locations_must_be_consistent(cls, value: list[SubjectLocation]) -> list[SubjectLocation]:
        _require_unique(value, "subject locations")
        if len(value) > 1 and "notSure" in value:
            raise ValueError("'notSure' cannot be combined with other subject locations")
        return value

    @field_validator("regulations")
    @classmethod
    def regulations_must_be_consistent(cls, value: list[Regulation]) -> list[Regulation]:
        _require_unique(value, "regulations")
        if len(value) > 1 and {"none", "notSure"} & set(value):
            raise ValueError("'none' and 'notSure' cannot be combined with other regulations")
        return value


class RiskFactor(BaseModel):
    ruleId: str
    category: str
    label: str
    points: int


class Reference(BaseModel):
    """Regulatory guidance a recommendation cites."""

    publisher: str
    statement: str
    sourceTitle: str
    sourceUrl: str


class Recommendation(BaseModel):
    id: str
    priority: int = Field(ge=1)
    title: str
    action: str
    rationale: str
    basedOn: list[str]
    references: list[Reference]


class RecommendationResult(BaseModel):
    mappingVersion: str
    mappingApprovalStatus: Literal["pending", "approved"]
    sourcesCheckedOn: str
    recommendations: list[Recommendation]


class ObligationSource(BaseModel):
    """A primary source an obligation cites."""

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
    """
    The obligations half of a scoring response. The two lists are kept apart all the way
    out to the client because "the law requires this" and "a regulator advises this" are
    different claims; merging them anywhere would overstate the weaker one.
    """

    obligationsVersion: str
    obligationsCheckedOn: str
    obligationsDisclaimer: str
    requiredObligations: list[Obligation]
    recommendedObligations: list[Obligation]


class ScoredAssessment(RecommendationResult):
    """Deterministic scoring output with full attribution."""

    # Populated from the obligations catalog; see app/scoring/obligations.py.
    obligationsVersion: str = ""
    obligationsCheckedOn: str = ""
    obligationsDisclaimer: str = ""
    requiredObligations: list[Obligation] = Field(default_factory=list)
    recommendedObligations: list[Obligation] = Field(default_factory=list)

    schemaVersion: str
    rulesVersion: str
    score: int = Field(ge=0, le=100)
    level: RiskLevel
    guidance: str
    factors: list[RiskFactor]
    # The heaviest single rule in this rules version, so factor bars keep the scale they were scored on.
    maxFactorPoints: int = Field(ge=1)
    limitations: list[str]
    assessedAt: str


class AssessmentResponse(ScoredAssessment):
    """What the API returns: the scoring plus the deployment that produced it."""

    apiVersion: str


class RiskOutcome(BaseModel):
    score: int = Field(ge=0, le=100)
    level: RiskLevel


class SafeguardPlan(RiskOutcome):
    applied: list[str]


class SimulatedSafeguard(BaseModel):
    recommendationId: str
    field: str
    answer: str | list[str]
    points: int = Field(ge=0, description="Points removed when this is the only safeguard applied")


class Simulation(BaseModel):
    """What-if results for the safeguards that apply. Nothing here is saved."""

    rulesVersion: str
    mappingVersion: str
    assessed: RiskOutcome
    safeguards: list[SimulatedSafeguard]
    outcomes: list[RiskOutcome] = Field(
        description="outcomes[i] applies every safeguard whose bit is set in i; bit k is safeguards[k]"
    )
    plan: SafeguardPlan
