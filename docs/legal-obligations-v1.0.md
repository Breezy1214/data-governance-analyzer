# Legal obligations catalog (v1.0)

Status: **approval pending**. Citations checked **21 November 2026**.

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

> **Where do the people in this data live?** — European Union or EEA · United Kingdom ·
> California · Other US states · Somewhere else · Not sure

It is a multi-select, and "Not sure" stands alone. It is **not scored**: it changes which
obligations are listed and never the risk number. The API rejects `notSure` combined with a
known location, so the UI does not offer that combination either.

The United Kingdom is its own answer. The UK GDPR is a separate law from the EU GDPR, cited
from legislation.gov.uk and the ICO, and the EU AI Act does not apply to the UK, so a UK-only
answer must not return EU citations.

An entry applies when the use case matches *all* of its `conditions`:

- `subjectLocations`: one place the user picked must be listed.
- `anyOf`: at least one clause must match. Within a clause every key present must match;
  `dataTypes` and `regulations` are multi-selects, so one shared value is enough, and `purpose`
  must be one of the values listed.
- `unless`: if any clause matches, the entry does not apply. This models a statutory exemption,
  such as a state privacy law that does not reach data HIPAA already governs.

A clause with no keys would match every answer, so the catalog refuses to load one: in `unless`
it would silently withhold a duty.

The `regulations` answer ("Which rules may apply?") means the user thinks a regime *may* apply.
It never confirms one. So it is used only to soften a claim (turn a required duty into a
recommended check) or to raise a prompt, never to assert that an exemption applies.

## The catalog

| Entry | Status | Applies when | Deadline |
| --- | --- | --- | --- |
| `GDPR_DPIA`<br>Data protection impact assessment (GDPR Art. 35) | Required | Subjects in the EU/EEA **and** health, government or financial data, **or** the purpose is AI training, advertising or enrichment | Before the processing begins |
| `UK_GDPR_DPIA`<br>Data protection impact assessment (UK GDPR Art. 35) | Required | Subjects in the UK **and** health, government or financial data, **or** the purpose is AI training, advertising or enrichment | Before the processing begins |
| `CPPA_RISK_ASSESSMENT`<br>California risk assessment | Required | Subjects in California **and** health, government or financial data, **or** the purpose is advertising, AI or enrichment; **unless** health data with HIPAA selected | Compliance began 1 January 2026. Assessments conducted in 2026–2027 must be submitted with a signed attestation by 1 April 2028; later ones by 1 April of the following year |
| `CPPA_HIPAA_EXEMPTION`<br>Confirm whether the CCPA's HIPAA exemption covers this data | Recommended | Subjects in California **and** health data **and** HIPAA selected | Before the processing begins |
| `US_STATE_DPA`<br>State data protection assessment | Required | Subjects in US states other than California **and** health data, **or** the purpose is advertising or enrichment; **unless** health data with HIPAA selected | Before the processing begins; producible to the state attorney general on request |
| `US_STATE_HIPAA_EXEMPTION`<br>Confirm whether state HIPAA exemptions cover this data | Recommended | Subjects in US states other than California **and** health data **and** HIPAA selected | Before the processing begins |
| `US_STATE_SENSITIVE_IDENTIFIERS`<br>Check whether your states treat government ID or financial data as sensitive | Recommended | Subjects in US states other than California **and** government or financial data; **unless** health data with HIPAA selected | Before the processing begins, where the state treats the data as sensitive |
| `EU_AI_ACT_CLASSIFICATION`<br>Confirm EU AI Act classification | Recommended | Subjects in the EU/EEA **and** the purpose is AI model training | High-risk obligations apply from 2 December 2027, and from 2 August 2028 for AI embedded in regulated products |
| `JURISDICTION_UNKNOWN`<br>Confirm where the people in this data are located | Recommended | The jurisdiction was answered "Not sure" | Before relying on this assessment |
| `GDPR_DPIA_LOCATION_UNCONFIRMED`<br>A DPIA is likely required if these people are in the EU, EEA or UK | Recommended | The jurisdiction was answered "Not sure" **and** GDPR selected **and** the `GDPR_DPIA` data or purpose conditions hold | Before the processing begins |

### Why each condition is what it is

**GDPR and UK GDPR DPIA.** Article 35(1) requires a DPIA for processing "likely to result in a
high risk". The EDPB-endorsed WP29 guidelines (WP248 rev.01) give nine indicators, and the ICO
repeats them in its own guidance alongside its Article 35(4) list. The conditions map the
questionnaire onto those indicators: health data is special-category data under Article 9;
financial data and government ID numbers are *not* special-category, but fall under the
"sensitive data or data of a highly personal nature" indicator (WP248 names financial data that
might be used for payment fraud; government ID numbers are included on the same reasoning, and
the explanation says they *can* count rather than that they always do); advertising suggests
evaluation or scoring (profiling); enrichment is matching or combining datasets; AI model
training is an innovative use of technology, which the ICO list names expressly ("including
AI"). WP248 says processing meeting two indicators will in most cases need a DPIA, so treat a
single indicator as a prompt to run the screening, not as proof of high risk.

**California.** Section 7150(b) of the CPPA regulations lists the processing that presents
significant risk: selling or sharing personal information; processing sensitive personal
information; using automated decision-making technology (ADMT) for a significant decision;
certain inferences from systematic observation or presence at a sensitive location; and using
personal information to train ADMT for a significant decision or to train identity-verification
or identification technology. Sensitive personal information (section 7001 of the regulations,
mirroring the CCPA) includes health information, Social Security, driver's licence, state ID and
passport numbers, and financial account or card numbers with their access credentials, which is
why health, government and financial data are triggers. Advertising and enrichment usually mean
sharing (cross-context behavioural advertising) or selling. AI training qualifies only where the
model will make or support significant decisions or identify people, so the explanation says
"may involve" rather than asserting it.

**Other US states.** Virginia (Code of Virginia section 59.1-580) and Connecticut (General
Statutes section 42-522) require an assessment for targeted advertising, the sale of personal
data, profiling with a foreseeable risk of specified harms, and processing sensitive data.
Sensitive data in both laws includes data revealing a mental or physical health condition or
diagnosis, so health data is a trigger. Advertising is the targeted-advertising trigger. Data
enrichment generally means adding attributes about individuals from another party's data to
your records, or supplying yours to theirs. That exchange is commonly a sale of personal data (Connecticut counts "monetary or other
valuable consideration"; Virginia only monetary), and appending attributes to individuals is the
raw material of profiling, so it is treated as a trigger and explained as such. AI training alone,
government ID and financial data are not in Virginia's lists, so they no longer make this entry
required.

Connecticut, however, amended its definition of sensitive data by Public Act 25-113 from
1 July 2026 to include government-issued ID numbers that law does not require to be publicly
displayed, and financial account or card numbers that, with the required code or credential,
would allow access to the account. Since the questionnaire cannot say which states are involved,
`US_STATE_SENSITIVE_IDENTIFIERS` raises this as a recommended check rather than a required duty.

**HIPAA.** Virginia's act does not apply to HIPAA covered entities or business associates and
exempts protected health information (Code of Virginia section 59.1-576(B)(iii) and (C)(1)).
Connecticut's act does the same (General Statutes section 42-517(a)(7) and (b)(1)). The CCPA does
not apply to PHI collected by a covered entity or business associate, to medical information
under California's Confidentiality of Medical Information Act, or to a covered entity's patient
information handled in the same manner as PHI (Civil Code section 1798.146(a)). Because
selecting "HIPAA" means only that it *may* apply, the two state required entries are withheld
when health data and HIPAA are both selected, and a recommended entry asks the user to confirm
the exemption and warns that data outside it may still need the assessment. The `unless` clause
withholds the whole entry, not just the health trigger, because Virginia's and Connecticut's
exemptions cover the covered entity itself; under the CCPA only the PHI is exempt, which the
California check says.

**GDPR selected, location not confirmed.** Without a confirmed location the catalog names no
jurisdiction's duty, but when the user has said GDPR or UK GDPR may apply and the use case would
trigger `GDPR_DPIA`, it says a DPIA is likely required if the people are in the EU, EEA or UK.
It is recommended, not required, because the location that makes it a duty is the missing fact.

### Sources

| Id | Publisher | Document |
| --- | --- | --- |
| `GDPR_ART_35` | EUR-Lex | Regulation (EU) 2016/679 (GDPR), Article 35 |
| `WP29_DPIA_GUIDELINES` | European Commission (Article 29 Working Party, endorsed by the EDPB) | Guidelines on Data Protection Impact Assessment (WP248 rev.01) |
| `UK_GDPR_ART_35` | legislation.gov.uk | UK GDPR, Article 35 — Data protection impact assessment |
| `ICO_DPIA_WHEN` | Information Commissioner's Office | When do we need to do a DPIA? |
| `CPPA_REGULATIONS` | California Privacy Protection Agency | CCPA Updates, Cybersecurity Audits, Risk Assessments, ADMT, and Insurance Regulations |
| `CPPA_REGULATIONS_TEXT` | California Privacy Protection Agency | California Consumer Privacy Act Regulations, effective 1 January 2026 — section 7150 |
| `CPPA_ANNOUNCEMENT` | California Privacy Protection Agency | California Finalizes Regulations to Strengthen Consumers' Privacy (23 September 2025) |
| `CCPA_STATUTE` | California Privacy Protection Agency | California Consumer Privacy Act of 2018, effective 1 January 2026 — Civil Code section 1798.146 |
| `VA_CDPA` | Virginia General Assembly | Code of Virginia, Title 59.1, Chapter 53 — Consumer Data Protection Act |
| `VA_CDPA_ASSESSMENTS` | Virginia General Assembly | Code of Virginia, section 59.1-580 — Data protection assessments |
| `VA_CDPA_EXEMPTIONS` | Virginia General Assembly | Code of Virginia, section 59.1-576 — Scope; exemptions |
| `CT_DATA_PRIVACY` | Connecticut General Assembly | General Statutes of Connecticut, 2026 Supplement, Chapter 743jj (sections 42-515, 42-517 and 42-522, as amended by Public Act 25-113) |
| `EU_AI_ACT_FAQ` | European Commission | Navigating the AI Act — application timeline |

Connecticut is cited from the 2026 Supplement rather than from Public Act 22-15 as enacted,
because Public Act 25-113 changed both the definition of sensitive data and the assessment
section from 1 July 2026. The ICO notes that its DPIA guidance is under review following the
Data (Use and Access) Act 2025; legislation.gov.uk shows Article 35 of the UK GDPR in force at the
check date, with no outstanding changes listed.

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

- The catalog covers the EU/EEA, the UK, California, and other US states. "Somewhere else"
  matches no jurisdiction-specific entry, which is not a statement that none applies.
- "Other US states" is answered by citing Virginia and Connecticut as representative. Other
  states' sensitive-data definitions, exemptions and thresholds differ.
- It does not model controller versus processor, thresholds for "large scale", sector rules such
  as PCI DSS, or any contract you have signed. HIPAA is used only to withhold state duties that
  may not apply and to prompt a check; the tool does not decide whether HIPAA applies.
- Deadlines are the ones published at the check date above. The EU AI Act timeline in particular
  has already moved once; re-check it before relying on it.
