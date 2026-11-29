# EarnedVoice landing simplification

## Latest visual refinement

The channel presentation below supersedes the original status-labelled design: all eight configured channels now appear in both the hero orbit and the platform strip, without Available now / Coming soon badges. Actual integration availability remains unchanged in product data and the FAQ.

Channel badges now move smoothly along a circular path with upright labels, accompanied by counter-rotating accent dots, a rotating dashed ring, a breathing glow and the waveform. Pause/resume and reduced-motion support apply to every animation. Browsers without motion-path support retain the stationary badge layout.

Validation: all 172 tests, TypeScript, lint and production build passed. Browser checks at 360, 390, 768, 1024 and 1440 px sampled eight points in the animation cycle with no badge collisions or horizontal overflow. All eight strip logos and the absence of status labels were confirmed; pause and reduced motion were checked in the browser.

## Direction

Make the product understandable before asking visitors to explore every feature. Lead with one outcome, one signup action and one original animated visual.

TalentSpotify was reviewed in the browser. Its useful pattern is a clear left-hand promise and a focused animated visual on the right. OpsBrain could not be loaded; the supplied screenshot informed the circular composition only. No reference artwork, copy or code is reused.

Keep the approved Ivory and Burnt Orange brand, existing production destinations, four INR plans and product boundaries.

## Baseline audit

The local page had 15 main sections, approximately 1,860 visible main-content words, and a height of 13,637 px at a 1440 px desktop viewport. At 390 px it reached 22,117 px, with pricing starting at 15,179 px. Measurements include visible sample content, exclude collapsed details, and are layout observations rather than conversion evidence.

| Area | Finding | Decision |
| --- | --- | --- |
| Hero | Reputation-led headline does not immediately explain the product | State the content outcome and name planning, drafting and publishing |
| Narrative | Why, journey, features and trust repeatedly explain the same workflow | One short journey and one product overview |
| Visuals | Tall illustrative interfaces add reading and scrolling | Replace the hero interface with an original social-channel orbit |
| Integrations | Eight logos are shown equally despite only three available integrations | Label all orbit channels; show only available platforms in the publishing strip |
| Features | Five large illustrated rows delay pricing | Merge capabilities into concise, anchored cards |
| Planner | Full editable sample dominates the page | Keep it expandable, preserving controls and edits |
| FAQs | Fifteen questions repeat features and explanations | Show six purchase/onboarding essentials |
| CTAs | Many different labels lead to the same registration screen | Use Start free as the main signup action |
| Sales | Full contact form is a secondary journey | Preserve it for Scale and enquiries; do not change submission handling |

## Implemented page sequence

1. Hero: “Your ideas. A week of content.” Start free and See how it works.
2. Available platforms: Instagram, Facebook and LinkedIn, plus an upcoming-integrations note.
3. Four compact steps: Plan, Create, Publish, Measure.
4. Product overview: a brief-to-draft example, four capability cards and one responsibility note.
5. Expandable weekly planner sample.
6. Existing Free, Pro, Growth and Scale pricing and detailed comparison.
7. Six concise FAQ entries.
8. Existing contact form.
9. Short closing signup statement and existing footer.

## Animation and accessibility

- Central EarnedVoice mark, subtle circular paths, a moving accent dot and restrained waveform.
- Channel labels remain stationary and readable, with explicit Available now / Coming soon text.
- No fake connection buttons, video controls or live AI claims.
- A labelled pause/resume control stops decorative motion.
- Reduced-motion preferences disable all orbit animation.
- Use theme tokens in both light and dark modes. No new animation dependencies or remote image assets.
- Preserve all feature anchors, semantic text, keyboard controls and native disclosures.

## Product and conversion boundaries

- Do not promise reputation, engagement or lead guarantees.
- Do not imply upcoming integrations can connect or publish.
- AI output needs human fact and permission checks. Planning does not automatically publish.
- Post metrics and formats vary by platform and permissions.
- Free / Pro / Growth / Scale remain INR 0 / 499 / 999 / 4,999 with their existing allowances.
- Scale remains sales-only; other pricing CTAs retain their current registration destination. They do not claim a plan has already been selected.
- Preserve contact API handling, privacy preferences, SEO metadata, structured data and marketing tracking.

## Validation

Run TypeScript, lint, the full landing test suite and a production build. Check browser layouts at 360, 390, 768, 1024 and 1440 px, including channel-label collisions, horizontal overflow, dark mode, reduced motion, pause/resume, planner expansion and sample editing.

The intended result is materially less reading and earlier access to pricing, not an unverified conversion improvement. Existing tracking counts page views, signup clicks and contact clicks; completed registration and activation are not measured by this landing page. Any future attribution changes need a separate privacy-aware scope.

### Verified result

- TypeScript, lint, all 171 tests and production build passed. Final spacing-only correction also passed production compilation.
- Production browser checks at 360, 390, 768, 1024 and 1440 px found no horizontal overflow or overlapping channel badges in either theme. All section anchors resolve.
- Pause/resume, reduced-motion suppression, planner expansion, caption editing and collapsing were checked. Browser interactions on the inactive shared tab used dispatched clicks where normal clicks timed out.
- At 1440 px the default page is approximately 5,661 px tall with 641 visible main-content words; pricing starts at 2,647 px. At 390 px the default page is approximately 9,139 px tall and pricing starts at 3,663 px. This is roughly a 59% page-height reduction and 66% visible-copy reduction, with demos collapsed.
- Live signup, publishing, payment and contact delivery were not exercised. The local marketing request returned 403; successful tracking delivery is not verified.