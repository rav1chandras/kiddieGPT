# Chrome Web Store listing — reviewer notes, permissions, data disclosures

Paste-ready answers for the CWS dashboard. Everything here was checked against the
code; if the code changes, re-check before resubmitting.

**Public release gate:** Verify `https://app.kiddiegpt.com/` and
`https://app.kiddiegpt.com/api/auth/config` in a clean browser, with the matching
portal code deployed. Run the private reviewer sign-in and confirm a finished
mission appears in Progress snapshot. Check production email delivery, billing,
and AI configuration before public release. Confirm OpenAI Zero Data Retention
before processing under-13 personal data.

---

## 1. Test instructions (private to the Chrome Web Store reviewers)

> KiddieGPT is a homework-help side panel for K‑8/K‑12 students. The tools require a
> parent account, so please use the dedicated review account below.
>
> TEST ACCOUNT
>   Email: chrome-review@kiddiegpt.com
>   Password: [enter the reviewer password in the private dashboard only]
>
> HOW TO TEST
> 1. Open a normal content page, e.g. https://en.wikipedia.org/wiki/Water_cycle
> 2. Click the KiddieGPT toolbar icon. The side panel opens on Home — no sign-in
>    required to look around.
> 3. Click "Math" in the right-hand nav. A sign-in dialog appears.
> 4. Choose "Use a password instead" and sign in with the reviewer credentials.
> 5. In Math, choose Paste, enter 2x^2 - 5x - 3 = 0, and click "Give Me a Nudge".
>    "Help Me" guides the student. "Solution" shows the full steps; if Parent Lock
>    is configured, it prompts for the PIN before showing the solution.
> 6. Open Teach Me with "Active page" selected. Try the written explanation or
>    switch to Listen for a spoken lesson.
> 7. Open Study Mission, build a pack, finish a reading session, flip a flashcard,
>    and submit a quiz. In Parent Dashboard, check that the test student's
>    Progress snapshot includes the learning activity.
>
> NOTES FOR REVIEW
> • Home and Calculator work when signed out. Learning tools require the parent account.
> • Account creation and billing happen on our website, not in the extension. The
>   "Create an account" link opens it in a new tab.
> • Safety: the panel refuses to read adult/gambling sites. To verify, open such a
>   site and click Explain — it declines without sending anything ("KiddieGPT only
>   helps with schoolwork").
> • Broad host access is used only to read the page the student is actively on, and
>   only after they click a tool. Nothing is read or captured in the background.
> • No ads and no third-party analytics.

---

Before submitting, provision the isolated test account with an active plan, parental
consent, and a synthetic student. Verify the password and optional test PIN end to
end. Keep `CHROME_REVIEW_MODE=false` so knowing the review address does not provide
public sign-in access. Rotate reviewer credentials after review.

---

## 2. Single purpose

> KiddieGPT provides age-appropriate homework help in a browser side panel: it explains
> the page or a selection in simpler language, reads it aloud, and walks students
> step-by-step through math problems, with parent-controlled settings.

---

## 3. Permission justifications

| Permission | Justification to paste |
|---|---|
| `activeTab` | Reads the text of the page the student is currently viewing, only when they click a KiddieGPT tool (Explain, Tutor, Math), so the AI can explain that specific content. |
| `storage` | Stores the parent's sign-in token, the selected student, grade band and tool preferences, and local study activity on the device. |
| `scripting` | Injects a small drag-to-select overlay so the student can outline the exact region of the page (a math problem or diagram) to capture, and extracts the visible article text for explanation. |
| `sidePanel` | The entire product is a Chrome side panel that opens beside the page the student is reading. |
| Host permission — `https://app.kiddiegpt.com/*` | Our own backend. Handles parent sign-in, subscription checks, progress sync, and proxies AI requests so the API key stays server-side. |
| Broad host access (`<all_urls>`) | The student can ask for help on any page they are reading for school, so the tools must be able to read the active tab's text or capture a selected region on any site. Nothing is read or captured until the student clicks a tool. |

> NOTE: `<all_urls>` invites extra scrutiny on a child-focused extension, but do
> **not** swap it for `activeTab` — that was investigated and rejected (see FE-4).
> `activeTab` is granted per tab by a gesture on the extension itself, so it breaks
> as soon as the student switches tabs with the panel open, and it makes `tab.url`
> unreadable, which silently disables the adult-site blocklist that section 1 invites
> the reviewer to test.
>
> If review pushes back, the answer is `optional_host_permissions` — request
> `<all_urls>` on first use so the student grants it once — not a narrower manifest
> that quietly drops a safety check.

---

## 4. Data usage disclosures

Declare **YES** to collecting:

- **Personally identifiable information** — the parent's email address, used to sign in.
- **Authentication information** — the sign-in session token, stored on the device.
- **Website content** — text of the page the student asks about, any text they select,
  and screenshots of a region they choose to capture. Sent only when a tool is used.
- **User activity** — in-app study activity (reading sessions and time, problems
  solved, quiz scores, tools used) so parents can see progress. An anonymous
  installation ID keeps retried uploads from inflating counts.

Declare **NO** to: health information, financial and payment information (billing is on
our website, not in the extension), personal communications, location, and web history
(we never collect browsing history — only the page the student explicitly asks about).

**Certifications — tick all three:**
- I do not sell or transfer user data to third parties, apart from the approved use cases.
- I do not use or transfer user data for purposes unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

These are all truthful: page content is sent to our backend and on to OpenAI **as a
service provider** to generate the explanation — that is an approved "providing the
service" transfer, not a sale.

**Privacy policy URL:** must be public and reachable, e.g. `https://kiddiegpt.com/privacy.html`.
It must explicitly state: page content and captured images are sent to our servers and to
OpenAI for processing; what is retained and for how long; that the parent's email is
stored; and how to request deletion.

---

## 5. Release checklist

- [x] Deploy checkout redirect validation (commit `9eedd24`) and verify in production as `test1@kiddiegpt.com`. External success and cancellation URLs, HTTP downgrade, JavaScript URLs, and lookalike domains each returned 400 with the expected rejection. Entitlements were unchanged before and after; no checkout was created. Reviewer access was not modified.

**Status: 1.4.1 is published, as confirmed by the owner on December 17, 2026.** It was submitted for review on December 16 with automatic publishing off. Publication does not establish completion of the unchecked items below; ZDR approval and enablement remain pending. The legal policy drafts remain separate and unpublished.

- [x] Verify production portal DNS, HTTPS, and the extension's sign-in config endpoint.
- [x] Verify reviewer email-code sign-in and live Study Mission generation for synthetic student S1. Confirmed mission reading and flashcard practice in Progress snapshot; quiz-score sync was not checked in production.
- [x] Upload the 1.4.1 build for Store item `hafaaeagoldmbjaahgdjdklemgcogcam`. Build with `./build.sh` so dev-local settings and credentials are excluded.
- [x] Save and recheck the draft disclosures for authentication information, user activity, and website content. The public privacy URL and permission justifications are already on the listing.
- [x] Save the reviewer account credentials in the Store's private Test instructions. Do not put the password in this file.
- [x] Verify reviewer password sign-in in production with the 1.4.1 Store-ID build. Confirmed S1 loaded and Study Mission opened. After the complimentary grant, signed out and tested direct password sign-in again; Settings showed S1 (Grade 7) selected.
- [x] Deploy the portal handoff change for the Store extension ID. Vercel production commit `e7cd63b` serves the new ID.
- [x] Save and verify the private reviewer walkthrough for password sign-in, Study Mission, and Progress snapshot. The saved reviewer credentials were unchanged.
- [ ] Keep the reviewer account active through review. The production audit log confirms a 30-day complimentary access grant for `chrome-review@kiddiegpt.com`, with no card or charge, through January 14, 2027, at 11:18 PM ET (`2027-01-15T04:18:47.670Z`). Extend again if review is still pending near that date.
- [x] Recheck reviewer access after the grant. The production portal sign-in handoff unlocked the installed 1.4.1 Store-ID build for S1. Study Mission generated a Water cycle reading summary, 10 flashcards, and 12 quiz questions from the active tab.
- [x] Verify Study Mission completion after direct reviewer password sign-in. S1 generated a Lunar phase mission in the production-backed 1.4.1 Store-ID build, then marked reading done. On a fresh load, the parent portal's Progress snapshot increased from 4 to 6 learning actions and from 7s to 15s of completed mission reading.
- [x] Verify quiz-score sync in production. Submitted a distinctive 1/12 Study Mission quiz score for S1; Progress snapshot showed it alongside the older 6/12 score.
- [x] Verify parent verification-code inbox delivery. The user created `test1@kiddiegpt.com`, confirmed the code arrived in the inbox, and verified it successfully.
- [x] Verify test-mode portal activation for `test1@kiddiegpt.com`: completed Stripe checkout produced an active card-upfront trial ending December 24, 2026. End trial now returned the portal to plan selection without another free-trial offer. This verifies immediate trial cancellation, not natural timestamp expiry or extension access revocation.
- [ ] Verify natural subscription expiry and the deployed portal-to-extension access-refresh flow with the QA family. The separate Stripe sandbox integration passed, but that does not establish production end-to-end expiry or live billing.
- [x] Repair the missing Stripe test price, persist reconciliation before responding, and recover the unfinished checkout payload that retained the deleted price. Production checkout then opened successfully and the user completed it. Parent email is displayed above Sign out in the left sidebar.
- [x] Test portal-triggered subscription access refresh with the 1.4.1 Store-ID build against an isolated backend. Expiry closed Settings and blocked Math; restoring access dismissed the gate and reopened Math without a reload. No production subscription was changed.
- [x] Restore **Sign in to extension** and verify production handoff with the 1.4.1 Store-ID build. On Vercel commit `76e73ad`, the reviewer portal signed in the already-open extension, selected S1, and unlocked Study Mission without a reload or password re-entry.
- [x] Create the dedicated [KiddieGPT Production OpenAI project](https://platform.openai.com/settings/proj_63GcpWq6wSqhTuLmZaS8PJKN) and request ZDR approval. The organization owner confirmed successful submission through OpenAI Sales. No production API key was switched.
- [ ] Confirm [OpenAI Zero Data Retention](https://developers.openai.com/api/docs/guides/your-data#configuring-data-retention-controls) approval and enablement on the new project, and verify coverage for the endpoints KiddieGPT uses before switching the production API key. The dashboard showed only API call logging; neither its setting nor `store: false` proves ZDR. Use synthetic data for testing while this is unconfirmed.
- [x] Submit 1.4.1 for Chrome Web Store review with automatic publishing off. The Developer Dashboard confirmed receipt.
- [x] Publish 1.4.1 to the Chrome Web Store. The owner confirmed publication on December 17, 2026; this status is owner-reported, not independently rechecked in the Developer Dashboard. Outstanding checks, including ZDR, remain open.
