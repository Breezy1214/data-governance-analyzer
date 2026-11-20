# Legal obligations catalog (v1.0)

Status: **approval pending**. Citations checked **13 November 2026**.

The analyzer's risk score says how risky a proposed data use case is. It does not say what the
law requires you to *do*. This catalog answers that second question: given where the people in
the data live, which documented assessments are obligatory, and which are merely advised.

This is decision support, not legal advice. Whether an obligation applies depends on facts the
questionnaire does not collect — your organisation's role (controller or processor), its size,
its sector, and its contracts. Confirm every entry with your privacy or legal team.

## Decision

**Obligations are looked up from a versioned, hand-checked catalog, not generated.** Each entry
is a JSON record in `backend/app/scoring/obligation_catalog/v<version>.json` with conditions,
a deadline, and citations to primary sources. Nothing is inferred at request time and no model
is involved, so the same answers always produce the same obligations, and every claim traces to
a document a reviewer can open.

**An entry whose citations have not been verified is never returned.** Every record carries a
`verified` flag, and `map_obligations` skips any entry where it is false. An unchecked legal
claim therefore cannot reach a user, even if it is committed to the catalog by mistake.

**Required is kept separate from recommended.** They are different strengths of claim and are
returned in two different lists (`requiredObligations`, `recommendedObligations`), rendered under
two different headings, and printed as two different sections of the report. Nothing merges them.

## What drives the lookup

One new question, added in schema 3.1:

> **Where do the people in this data live?** — European Union, EEA, or UK · California ·
> Other US states · Somewhere else · Not sure

It is a multi-select, and "Not sure" stands alone. It is **not scored**: it changes which
obligations are listed and never the risk number. The API rejects `notSure` combined with a
known location, so the UI does not offer that combination either.

An entry applies when the use case matches *all* of its `conditions`. `subjectLocations` must
intersect the answer, and each clause of `anyOf` must match on at least one value.

## The catalog

| Entry | Status | Applies when | Deadline |
| --- | --- | --- | --- |
| `GDPR_DPIA`<br>Data protection impact assessment (GDPR Art. 35) | Required | Subjects in the EU/EEA **and** health, government or financial data, **or** the purpose is AI training, advertising or enrichment | Before the processing begins |
| `CPPA_RISK_ASSESSMENT`<br>California risk assessment | Required | Subjects in California **and** sensitive data, **or** the purpose is advertising, AI or enrichment | Compliance began 1 January 2026. Assessments conducted in 2026–2027 must be submitted with a signed attestation by 1 April 2028; later ones by 1 April of the following year |
| `US_STATE_DPA`<br>State data protection assessment | Required | Subjects in US states other than California **and** sensitive data, **or** the purpose is advertising, enrichment or AI | Before the processing begins; producible to the state attorney general on request |
| `EU_AI_ACT_CLASSIFICATION`<br>Confirm EU AI Act classification | Recommended | Subjects in the EU/EEA **and** the purpose is AI model training | High-risk obligations apply from 2 December 2027, and from 2 August 2028 for AI embedded in regulated products |
| `JURISDICTION_UNKNOWN`<br>Confirm where the people in this data are located | Recommended | The jurisdiction was answered "Not sure" | Before relying on this assessment |

### Sources

| Id | Publisher | Document |
| --- | --- | --- |
| `GDPR_ART_35` | EUR-Lex | Regulation (EU) 2016/679 (GDPR), Article 35 |
| `CPPA_REGULATIONS` | California Privacy Protection Agency | CCPA Updates, Cybersecurity Audits, Risk Assessments, ADMT, and Insurance Regulations |
| `CPPA_ANNOUNCEMENT` | California Privacy Protection Agency | California Finalizes Regulations to Strengthen Consumers' Privacy (23 September 2025) |
| `VA_CDPA` | Virginia General Assembly | Code of Virginia, Title 59.1, Chapter 53 — Consumer Data Protection Act |
| `CT_PA_22_15` | Connecticut General Assembly | Public Act 22-15 — An Act Concerning Personal Data Privacy and Online Monitoring |
| `EU_AI_ACT_FAQ` | European Commission | Navigating the AI Act — application timeline |

`JURISDICTION_UNKNOWN` cites nothing because it makes no legal claim: it asks the user for a
fact the lookup needs. It is the only entry without a source, and the test
`test_a_required_duty_must_cite_a_primary_source` keeps every *required* entry attributed.

## Backward compatibility

`subjectLocations` arrived in schema 3.1 and is **optional**, defaulting to `["notSure"]`. A 3.0
payload therefore still scores, and gets `JURISDICTION_UNKNOWN` instead of a jurisdiction-specific
duty. This matters because assessments saved before 3.1 are still in the register: making the
field mandatory would have made every one of them un-rescoreable.

Results scored before 3.1 carry **no obligation fields at all**. Both the panel and the report
omit the whole section for such a result rather than showing an empty one — "we did not check"
and "nothing applies" are different claims, and the second is dangerous to imply.

## Changing the catalog

1. Add or edit the entry in `backend/app/scoring/obligation_catalog/v<version>.json`.
2. Read the primary source and set `verified` to `true` only once you have. Record the date in
   `sourcesCheckedOn`.
3. Publish a **new version file** for any change a past assessment should not inherit; a saved
   result records the `obligationsVersion` it was produced under.
4. Add a case to `backend/tests/test_obligations.py` covering the conditions you added.
5. Update the table above.

## Limits

- The catalog covers the EU/EEA, California, and other US states. "Somewhere else" matches no
  jurisdiction-specific entry, which is not a statement that none applies.
- It does not model controller versus processor, thresholds for "large scale", sector rules such
  as HIPAA or PCI DSS, or any contract you have signed.
- Deadlines are the ones published at the check date above. The EU AI Act timeline in particular
  has already moved once; re-check it before relying on it.
