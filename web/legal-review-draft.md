# KiddieGPT Legal Review and Proposed Revisions

Prepared December 17, 2026. DRAFT FOR BUSINESS AND ATTORNEY REVIEW. Not published.
This is a targeted review, not a legal opinion, compliance certification, or guarantee of enforceability. Existing Terms and statutory rights remain applicable until valid prospective changes take effect.

## Confirmed Scope and Missing Decisions

- Owner confirmed MARRS Group LLC and United States operation. Confirm the exact registered spelling, formation state, principal business address, legal-notice address, monitored telephone number, and support/privacy email before publication.
- Confirm whether launch is US-only or international. Worldwide access creates additional privacy, subscription, consumer, and age-assurance obligations. Country availability must match the operational decision, not merely a sentence in a policy.
- Confirm intended minimum age and whether separate school contracts will be offered. Do not advertise FERPA certification or school authorization that does not exist.
- No arbitration clause or class-action waiver is proposed without state-specific counsel review, assent design, costs, opt-out terms, and consumer exceptions.
- Do not publish a new effective date until the final documents and consent experience are approved. Preserve prior versions and evidence of customer acceptance.

## Findings Requiring Action Before Public Launch

1. **Operator identity and contact details.** Terms section 16 does not identify a contracting company. Privacy section 15 says only KiddieGPT, United States. Name the legal entity and provide the operator contact particulars required by the applicable children's privacy notice rules. A generic form is not a complete substitute for the required information.
2. **Parental consent needs legal validation.** Email verification proves access to an inbox, not necessarily parental identity. The code records an affirmative consent flag, but that is not itself proof that the verification method meets COPPA for the actual processing/disclosures. Have counsel approve direct notice, verification method, consent evidence, and collection ordering. A zero-dollar card trial must not automatically be treated as qualifying payment-based parental verification.
3. **Refund conflict.** Published Terms section 3.5 promises a seven-day first-payment refund; `refundWindowFor()` in `portal/lib/app.js` currently returns no first-payment eligibility. `billing-policy.js` implements a 24-hour latest-charge check. Do not simply delete the seven-day promise. Choose a policy, implement it consistently, and honor rights already granted under the previous terms.
4. **Cancellation mismatch.** Section 3.4 describes end-of-paid-period access without explaining that ending the free trial immediately ends access. Differentiate trials, paid renewals, immediate cancellation with refund, upgrades, and promotional plans.
5. **PIN description is inaccurate.** Privacy section 2 describes a device SHA-256 PIN hash. The current Parent Lock implementation stores a salted PBKDF2 verifier server-side. Describe the protection accurately without implying that all PIN controls are local or infallible.
6. **Retention schedule needs substantiation.** Do not publish 30/120-day claims unless scheduled deletion is implemented and tested. Establish specific periods for child profiles, activity, capture results, safety logs, authentication records, support messages, backups, and consent evidence. Avoid indefinite 'as needed' retention of child information.
7. **Provider and storage inventory.** Identify the actual database provider, infrastructure, mail provider, and any enabled alternative AI provider. Meta-capable code exists; either keep it disabled or disclose and obtain necessary consent before enabling it. Reconcile policy statements against production configuration and contracts.
8. **ZDR remains pending.** Approval request submission is not approval or activation. Never claim zero retention, provider deletion, or under-13 readiness based solely on `store: false`. Confirm the production project, models, endpoints, and exceptions before using real children's personal data.
9. **Clickwrap and separate consents.** Retain evidence that the adult affirmatively accepted a specific Terms version. Keep recurring-payment authorization, children's privacy consent, and optional marketing separate. A child installing or using the extension should not be the sole basis for binding the adult.
10. **Privacy claims must match broad permissions.** The manifest includes `<all_urls>`. Do not characterize permissions as narrowly scoped without explaining the actual access and explicit-action collection model. Verify no background browsing-history collection or provider-bound URLs containing credentials.

## Proposed Terms Replacements and Additions

### Contracting Entity and Adult Acceptance

"KiddieGPT is a service operated by MARRS Group LLC ('Company', 'we', 'us'). These Terms apply to the parent or legal guardian who creates or manages the family account. By affirmatively accepting these Terms, that adult agrees to them personally and confirms lawful authority to permit the named child's use. A child's use does not independently establish an adult's acceptance or waive a child's non-waivable rights. Our registered jurisdiction and legal contact details are set out in section 16."

Business/counsel task: insert verified jurisdiction and contact details in section 16; implement the acceptance control before relying on this wording.

### Trial, Recurring Billing, and Cancellation

"The checkout identifies the trial duration, amount due today, first-charge date, introductory price, standard renewal price, billing frequency, taxes where applicable, and cancellation method before you authorize billing. Unless expressly identified as no-card complimentary access, a trial requires a payment method and converts automatically unless cancelled before its stated deadline. Introductory prices apply only for the duration disclosed at checkout. Cancelling a card-upfront trial through End trial now ends trial access immediately and prevents the scheduled trial-conversion charge. Cancelling a paid plan ordinarily stops the next renewal while preserving access through the paid period, except where an immediate cancellation, refund, or different treatment is expressly disclosed or required by law. Uninstalling the extension, clearing browser storage, or withdrawing child-data consent does not itself cancel billing; billing cancellation is available separately. Contact support if the cancellation controls are unavailable. Mandatory consumer remedies take precedence."

Refund text: DO NOT FINALIZE until the seven-day promise and implementation conflict is resolved. Specify exact hours/days, which charge qualifies, how to request, refund scope, upgrade treatment, processing expectations, and access consequences. Avoid 'about 24 hours'. State that duplicate, unauthorized, and legally refundable charges are not excluded by discretionary-policy language.

### Service Limits and Safety

"AI responses and synthetic voices are automated, not a human teacher or emergency-monitoring service. Responses can be incorrect, biased, incomplete, or unsuitable despite safeguards. Do not rely on the Service for emergencies, diagnosis, treatment, legal advice, or consequential decisions. Parent Lock and source controls reduce risk but cannot prevent every misuse, including access through an unlocked parent account. We remain responsible for duties that cannot lawfully be shifted to parents. School and assessment rules continue to apply."

### User Content License

"You retain rights you have in submitted content. You grant us and our contracted service providers a limited, non-exclusive license to process that content only to provide the requested features, maintain security and reliability, provide requested support, and meet applicable legal obligations, consistently with the Privacy Policy and valid consent. This is not permission to sell children's content, use it for advertising, train our own models on it, or retain it indefinitely. Any materially different use requires the notice and consent required by law."

### Liability, Indemnity, and Remedies

Retain the existing general liability cap only after counsel checks enforceability for the launch states. Explicitly preserve non-waivable consumer remedies and liabilities for fraud, willful misconduct, and other liabilities that applicable law prohibits limiting. Do not imply privacy obligations disappear under an 'as is' disclaimer. Limit adult indemnity to third-party claims caused by the adult's unlawful conduct or material breach, exclude Company fault, and address reasonable notice, defense control, cooperation, and no settlement imposing an admission or obligation without consent. Do not impose an indemnity on the child.

### Termination and Material Changes

"We may restrict access to address security threats, unlawful conduct, material breach, or legal requirements. Where appropriate, we will explain the restriction and provide a reasonable opportunity to resolve it. Suspension does not erase statutory refund or access rights. If we permanently discontinue a prepaid service, we will provide legally required refunds or other remedies and reasonable data-export/deletion arrangements. Material Terms changes apply prospectively after appropriate notice and acceptance where required; they do not retroactively change accrued claims or authorize new child-data uses."

### Copyright and Disputes

Retain a reporting mechanism and proportionate repeat-infringer process. If relying on US DMCA safe harbor, counsel must assess eligibility and designated-agent registration; a notice paragraph alone does not establish safe harbor. Replace the current vague governing-law clause with the actual state and permitted venue after confirmation, preserve mandatory consumer forums, and avoid importing unsupported arbitration or shortened limitation periods.

## Proposed Privacy Replacements and Additions

### Operator and Contact

"MARRS Group LLC operates KiddieGPT and is responsible for the personal information described in this Policy. Parents can contact us at [verified postal address], [monitored telephone], and [monitored email] to ask about collection, access, deletion, or consent."

These placeholders are internal only. Do not publish before replacing and verifying them.

### Parent Lock and Local Storage

"The extension and website may store sign-in tokens, account email, preferences, cached study materials, generated audio, and activity on the device. Parent Lock verification is performed by our server using a salted password-based PIN verifier rather than a readable PIN. Information can remain on a shared device until cleared; account deletion and uninstalling do not necessarily clear downloaded files or every device. Parents should secure their devices and sign out of shared sessions."

### Children's Information and Direct Notice

Describe child nicknames/grade/goals/rewards, submitted text and images, generated output, quiz results, activity counters, installation identifiers, and relevant technical metadata. Explain the integral provider disclosures, optional disclosures if any, each purpose, how parents give verified consent, review/delete data, and refuse future collection. Deliver the direct notice before collecting child information. Do not use a blanket statement that every future provider is 'integral'. Do not ask for a child photograph, voice, or identifier to verify an adult unless legally justified and separately reviewed.

### Images, Phone Scan, and Audio

"A screenshot, file, or phone photo may unintentionally contain names, faces, school details, or other identifying information. We process the submitted content through our systems and relevant AI/safety providers to provide the requested feature. Parents should limit captures to the schoolwork and avoid unnecessary personal information. Phone-scan links are short-lived scoped credentials and should not be shared. Synthetic speech is generated from text and selected voice settings; it does not itself require recording the child's microphone. Downloaded lessons remain wherever the user saves them. Automated filters are not guaranteed to remove every identifying detail."

### Providers and Retention

Maintain a verified processor list with each legal provider name, function, data categories, location/transfer basis as relevant, and public privacy links. Disclose infrastructure and safety retention exceptions accurately. Explain ZDR only after approval and deployment verification. Document provider deletion requests and backup handling. Use a retention table approved by operations and counsel: data category, purpose, retention trigger, maximum duration, deletion method, limited legal-hold exception, and responsible owner. Exclude child content from ordinary analytics, promotional mail, and open-ended improvement uses unless separately lawful and disclosed.

### Rights and Other Regions

Explain parent access/export/correction/deletion/consent withdrawal and operational response procedures. Verify identity proportionately without collecting unnecessary new child data. List limitations and applicable appeal/complaint channels. If serving EEA/UK users, assess children's age thresholds, lawful bases by purpose, representatives, transfer safeguards, and DPIA needs; a generic GDPR paragraph is not an implementation. If serving additional countries, obtain jurisdiction-specific review. Assess applicable US state privacy and automatic-renewal rules, including minors' protections, rather than claiming universal compliance.

## Practical Legal-Protection Checklist

- [ ] Verify entity, formation state, physical address, telephone, privacy inbox, launch countries, and audience.
- [ ] Attorney approval of Terms, Privacy Policy, direct parental notice, and consent verification.
- [ ] Resolve refund promises without retroactively depriving existing customers of rights.
- [ ] Verify checkout disclosures, express authorization, cancellation, reminders, price-change notices, and upgrade credit calculations in the actual UI.
- [ ] Version and log Terms acceptance separately from privacy/child-data consent; preserve historical versions.
- [ ] Implement and test retention/deletion, including providers, backups, exports, and deleted-account records.
- [ ] Approve incident response, access control, provider contracts, and written security/retention programs.
- [ ] Approve ZDR and verify production API/model coverage before real under-13 personal data processing.
- [ ] Check IP ownership, contractor assignments, open-source licenses, logo/font/media rights, and trademark clearance.
- [ ] Consider cyber and technology errors-and-omissions insurance with a qualified broker.
- [ ] Ensure marketing, extension-store disclosures, support answers, checkout, Terms, and policy make consistent promises.
- [ ] Do not claim the company is 'fully legally protected', the product is 'hack proof', or policies alone establish compliance.

## Primary Research Sources

- COPPA notice and operator particulars: https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.4
- Parental verification and disclosure consent: https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.5
- Child-data retention/deletion program: https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.10
- Federal online recurring-charge requirements (ROSCA): https://www.law.cornell.edu/uscode/text/15/8403
- OpenAI under-18 API guidance (provider requirement, not a substitute for legal compliance): https://developers.openai.com/api/docs/guides/safety-checks/under-18-api-guidance

Counsel must check current law and state-specific requirements at the time of release. This review does not claim exhaustive worldwide coverage.
