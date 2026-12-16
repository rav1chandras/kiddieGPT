# Chrome Web Store listing — reviewer notes, permissions, data disclosures

Paste-ready answers for the CWS dashboard. Everything here was checked against the
code; if the code changes, re-check before resubmitting.

**Release gate:** Verify `https://app.kiddiegpt.com/` and
`https://app.kiddiegpt.com/api/auth/config` in a clean browser, with the matching
portal code deployed. Run the private reviewer sign-in and confirm a finished
mission appears in Progress snapshot. Check production email delivery, billing,
and AI configuration before submitting. Confirm OpenAI Zero Data Retention for
under-13 personal data before submitting the current release.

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

## 5. Pre-submit checklist

**Status: 1.4.1 is a draft. Do not submit yet.** The tester release is still 1.3.0.

- [x] Verify production portal DNS, HTTPS, and the extension's sign-in config endpoint.
- [x] Verify reviewer email-code sign-in and live Study Mission generation for synthetic student S1. Confirmed mission reading and flashcard practice in Progress snapshot; quiz-score sync was not checked in production.
- [x] Upload the 1.4.1 build for Store item `hafaaeagoldmbjaahgdjdklemgcogcam`. Build with `./build.sh` so dev-local settings and credentials are excluded.
- [x] Save and recheck the draft disclosures for authentication information, user activity, and website content. The public privacy URL and permission justifications are already on the listing.
- [x] Save the reviewer account credentials in the Store's private Test instructions. Do not put the password in this file.
- [x] Verify reviewer password sign-in in production with the 1.4.1 Store-ID build. Confirmed S1 loaded and Study Mission opened.
- [x] Deploy the portal handoff change for the Store extension ID. Vercel production commit `e7cd63b` serves the new ID.
- [ ] Paste the reviewer test steps from section 1 into the private Additional instructions field. Confirm the reviewer account stays active through review. The original no-card trial expires December 22, 2026, at 9:26 PM ET.
- [x] Test portal-triggered subscription access refresh with the 1.4.1 Store-ID build against an isolated backend. Expiry closed Settings and blocked Math; restoring access dismissed the gate and reopened Math without a reload. No production subscription was changed.
- [ ] Restore the explicit portal-to-extension sign-in control and test it in production with the Store ID. The live portal only renders **Get the extension**; the JavaScript expects `connect-ext-cta` and exits without wiring the handoff when it is absent. Direct extension password sign-in is unaffected.
- [ ] Confirm [OpenAI Zero Data Retention](https://developers.openai.com/api/docs/guides/your-data#configuring-data-retention-controls) on the project used by the production API key and check the endpoints used by KiddieGPT. The dashboard showed only API call logging; neither its setting nor `store: false` proves ZDR. Ask [OpenAI Sales](https://openai.com/contact-sales/) about approval if the organization owner cannot see the separate retention control. Use synthetic data for testing while this is unconfirmed.
- [ ] Submit for Chrome Web Store review only after the checks above are complete and submission is authorized.
