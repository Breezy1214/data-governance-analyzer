# Sprint Review demo script

A walkthrough of the whole journey, signed out, at https://data-governance-analyzer.vercel.app/demo. It runs about four and a half minutes. The times in each heading are where you should be when that part starts.

## Before the review

- Check that the frontend and API are on the same commit, using step 5 of [deployment](deployment.md#how-a-change-reaches-the-demo). Then run the smoke test.
- Wake the API ([why](deployment.md#observability)) about five minutes before you start: open `/demo` and score any sample once.
- Open three tabs on `/demo`. You'll use the first for the walkthrough. Have the retailer and the newsletter dashboard already scored in the other two, so the contrast at the end takes seconds.
- Download one clinic report beforehand. If the live download fails on the day, you can show that file instead.
- Set the browser zoom so the steps on the left and the summary cards both fit on screen.

## Sample assessment

The walkthrough uses the clinic sample. All three samples are scored by the same rules as a signed-in assessment. The scores come from `frontend/lib/demo-scenarios.json` and the plans from `frontend/tests/fixtures/demo-responses.json`, and the backend tests fail if the rules stop producing them. Update this table if either file changes.

| Sample | Level and score | Best plan in the what-if simulator |
| --- | --- | --- |
| Clinic shares patient records with an AI vendor | High, 86 | 32 (Medium), with five safeguards |
| Retailer matches customers with a card partner | Medium, 54 | 34 (Medium), with three safeguards |
| Internal dashboard of newsletter sign-ups | Low, 14 | Nothing to apply |

## Script

### 0:00 The problem (30 seconds)

> Teams often want to share data with a vendor, a partner or an AI model before anyone has checked the privacy risk. This tool turns a plain-language description into a scored, explained risk level and a list of what to do before approval. You can try it without an account, and sample mode stores nothing.

Point to the note at the top: nothing entered here is saved.

### 0:30 Describe (30 seconds)

- Point to the description box and the note under it: describe the kinds of data, not real records. Names, contact details and ID numbers are refused, and the tool offers to swap them for placeholders.
- Mention that a PDF, Word or text file can be dropped in instead, and it never leaves the device.
- Choose **Clinic shares patient records with an AI vendor**.

### 1:00 Answer questions (30 seconds)

- The sample fills in all 14 questions: the data, who's involved, how identifiers are handled, what the results could reveal, and which rules and places apply.
- "Not sure" is always an answer, and it scores as a risk rather than being skipped.
- Choose **Assess risk**.

### 1:30 Assessment (45 seconds)

- **High risk, 86 out of 100.**
- Go through **What drives this score**: regulated health data, a single outside vendor, identifiers handed over in readable form, and data ending up in the vendor's custody. Each factor shows its points, so the score is never a black box.
- Point to the specialist-review note: HIPAA applies here, and the tool says so rather than ruling on it.
- Choose **See recommendations**.

### 2:15 Recommendations and the what-if simulator (60 seconds)

- Recommendations are in priority order, and each says which answer it responds to. Where a regulator publishes guidance, the recommendation links to it.
- Scroll to **What the law requires**. The documented assessments the law requires are kept apart from the ones that are only recommended, and each cites its source.
- Choose **Apply best plan (32)**. The score drops from 86 (High) to 32 (Medium). Turn one safeguard off to show the score updating. The simulator never changes the saved answers.

### 3:15 Report (30 seconds)

- Choose **Download report (PDF)** and open it. It has the risk level and score, the reasons, the recommendations, the simulated plan, the obligations and the answers given. Every page says it's decision support, not legal advice.

### 3:45 Low and Medium in contrast (30 seconds)

- Switch to the retailer tab: **Medium, 54**. A clean room helps, but reusing the same match key and the third-party environment keep it at Medium.
- Switch to the dashboard tab: **Low, 14**. The data is internal, aggregated and stays in the company's own warehouse.

### 4:15 Close (15 seconds)

> With an account, assessments are saved as versions, go through a submit-and-approve review with a second person, and show up in the workspace portfolio. Then mention one limitation from the list below and what comes next.

## If something goes wrong

- **"The assessment service is unavailable"**: the API is probably still waking up. The answers are still there, so wait a few seconds and choose **Assess risk** again.
- **"Too many assessments were requested"**: sample mode has a per-minute limit. Switch to one of the tabs you scored earlier.
- **"The report could not be generated"**: the assessment is still on screen, so try once more, then show the report you downloaded beforehand.

## Known limitations

- **Not legal advice.** The tool helps with decisions. It doesn't decide whether a law applies or whether a plan complies. Whether an obligation applies depends on facts it doesn't collect, such as your role, your scale and your contracts. Your privacy or legal team makes the call.
- **HIPAA and PCI DSS are only flagged.** Health data or a HIPAA answer adds a specialist-review note, and so does financial data for PCI DSS. The tool doesn't check covered-entity or business-associate status, business associate agreements, cardholder-data scope or PCI controls. PCI DSS isn't one of the rule choices.
- **No live connection to partner systems.** The assessment is based on the answers given about a plan. It doesn't connect to a partner's matching service, clean room or data platform, and it doesn't inspect data or check that the safeguards described are actually in place.
- **Jurisdictions are limited.** Obligations cover the EU or EEA, the United Kingdom, California and other US states, as listed in [legal obligations v1.0](legal-obligations-v1.0.md). "Somewhere else" matches no jurisdiction's obligations, which doesn't mean none apply.
- **Stretch features weren't built.** Branching question packs for more types of use case (SCRUM-39) are out of scope for this release. So is any rule set beyond the published rubric v2.0.
- **Hosting is demo-grade.** The API runs on a free plan with [cold starts](deployment.md#observability). Sign-up and password-reset emails depend on the custom email provider set up in Supabase.

## Follow-up work

- Independent usability testing with SUS scores (SCRUM-37).
- Branching question packs (SCRUM-39).
- Add a browser end-to-end run against the deployed site, separate from the default CI job. Today the deployed site is checked by hand.
- Report the deployed commit from the API's `/version`, so a check can alert when the frontend and API are on different commits.
