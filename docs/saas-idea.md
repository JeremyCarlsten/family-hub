# Family Hub: SaaS opportunity

Status: discovery / business hypothesis, not an approved product spec or pricing decision. Companion to [product idea](idea.md). Discussion date: December 8, 2026.

## Product thesis

A connected family command center that turns the screens and smart devices a household already owns into a coordinated household, without requiring expensive proprietary hardware.

**Your family. Every screen.**

Many households have unused tablets, phones, e-readers or monitors. Instead of selling another dedicated appliance, offer the software that makes those devices useful together. A managed monthly or annual subscription could cover hosting, synchronization, integrations, updates and backups.

The mainstream customer is a busy parent who wants the convenience of a Skylight-style calendar without the upfront hardware expense. DIY hardware enthusiasts are an additional audience and a potential source of word-of-mouth, not a prerequisite for adoption. The hypothesis is that daily household routines drive recurring value and retention; this is not yet validated.

## Market and positioning

Existing products validate parts of the concept. The following were reference points from the initial discussion; independently recheck prices, capabilities and terms before making public comparisons.

| Product | Initial pricing reference (USD) | Positioning |
| --- | --- | --- |
| [Skylight](https://myskylight.com/) | Hardware plus optional $79/year plan | Dedicated family calendar |
| [Hearth Display](https://hearthdisplay.com/) | $699 hardware plus membership | Premium family organization |
| [DAKboard](https://dakboard.com/) | Free; paid plans around $6–10/month | Bring-your-own-device dashboards |
| [FamDisplay](https://famdisplay.com/) | $4.99–9.99/month | Family calendars on existing devices |
| [FamilyDash](https://familydash.app/) | $4.99/month or $34.99/year | Tablet family organization |
| [TRMNL](https://trmnl.com/) | $50 one-time BYOD license | E-ink dashboard ecosystem |

FamDisplay is a close direct competitor. DAKboard and TRMNL are useful references for display infrastructure, pairing and E-ink support. The opportunity is not to claim invention of BYOD calendars, but to make a multi-display family experience easy, useful and affordable. Investigate competitor display limits and household pricing as possible differentiation.

## The experience: one household, many displays

- Kitchen tablet or wall touchscreen: interactive calendar, chores, meal plan and household overview.
- Phone: personal agenda, quick updates and shopping list.
- TV or large monitor: glanceable week view.
- Retired Kindle or other E-ink device: personalized routines, schedule or chores.
- Mudroom or barn display: weather, animal-care routines and reminders.
- Alexa/Echo: hands-free queries, chore completion and grocery updates through a custom skill where supported; optional proactive announcements through a bridge.

Modern-device onboarding should be simple enough for a nontechnical parent. A candidate goal is to pair a tablet in under two minutes using a short-lived pairing code. No proprietary hardware or jailbreak should be required for mainstream use.

## Responsive and adaptive design

Do not simply shrink a monthly calendar to fit every screen. Adapt content density, layout, interaction and refresh behavior to the display's capabilities and purpose.

Possible device-profile settings:
- Household member or shared space.
- Widget selection and information priority.
- Orientation, viewport and resolution.
- Interactive or read-only mode.
- Color, grayscale and E-ink-friendly presentation.
- Refresh interval and day/night layouts.
- Permissions and visible information.

Use common household services and domain rules rather than separate product implementations for every device. Modern devices could use a responsive web app/PWA. Legacy displays could use a thin client pulling cached server-rendered images. Voice commands would use the same services with appropriate authorization. Device profiles should not be a substitute for server-side access control.

Publish a compatibility matrix with supported, experimental and unsupported devices. Avoid promising every old browser, TV or Kindle will work. Old Kindles are an attractive demonstration and optional integration, but firmware, jailbreaks, TLS and connectivity can create support costs. Test hardware before claiming compatibility.

## Subscription and packaging hypotheses

Charge per household, not per person. Let families experience the product before upgrading. A natural upgrade moment is adding personalized screens around the home.

| Capability | Free (candidate) | Family Plus (candidate) |
| --- | --- | --- |
| Price | $0 | $6.99/month or $59/year |
| Household members | Unlimited | Unlimited |
| Displays | One | Unlimited household displays, subject to reasonable usage limits if necessary |
| Family calendar and basic layouts | Included | Included |
| Basic chores | Included | Included |
| Personalized device profiles and advanced layouts/themes | Limited or not included | Included |
| E-ink integration | To validate | Included |
| Recurring chores, rotations, routines and rewards | To validate | Included |
| Meal planning and groceries | To validate | Included |
| Custom Alexa integration | To validate | Included |

These are hypotheses, not entitlements or commitments. Validate whether a second screen is a strong enough upgrade trigger, whether gating E-ink support undermines the acquisition strategy, and whether pricing covers ongoing infrastructure and support. A paid hosted service may coexist with self-hosted use, depending on the license and commercialization approach. Do not assume a subscription is required to use any code already distributed under the existing license.

## Illustrative revenue scenarios

At $6.99/month and $59/year with a 50/50 mix of monthly and annual subscribers, blended monthly revenue per paying household is approximately $5.95 (annual payments normalized over 12 months).

| Paying households | Gross MRR | Gross annualized revenue |
| ---: | ---: | ---: |
| 50 | $298 | $3,572 |
| 100 | $595 | $7,144 |
| 250 | $1,488 | $17,860 |
| 500 | $2,977 | $35,720 |
| 1,000 | $5,953 | $71,440 |
| 1,525 | $9,079 | $108,946 |
| 2,500 | $14,883 | $178,600 |

Rounded scenarios, not forecasts. Excludes churn, acquisition costs, discounts, hosting, payment processing, taxes, refunds and support. Annualized revenue is not necessarily cash collected in the same period. Build a unit economics model after obtaining real usage data.

## Hosting and technical implications

Commercialization changes the deployment tradeoffs in the original product idea. A candidate managed stack is:
- Next.js on Vercel.
- Supabase PostgreSQL, Auth and Realtime.
- Stripe billing.
- Short-lived pairing codes and revocable, narrowly scoped per-device credentials.
- Cached E-ink image rendering and delivery.
- Custom Alexa skill with verified requests and account linking.
- Optional local bridge for Home Assistant and legacy devices.

This is a candidate architecture, not an approved decision. Keep business logic portable, avoid duplicating hosted and self-hosted implementations, and evaluate whether maintaining a self-hosted distribution is worth its ongoing cost. A local-first or hybrid deployment may still be preferable for early household validation. Managed hosting does not automatically provide offline behavior; define what must continue to work during outages.

A device polling every five minutes makes 8,640 requests in a 30-day month. Avoid starting a fresh browser renderer on every poll. Generate images on data changes or scheduled time-dependent updates, cache them per authorized device/profile, support conditional requests where clients allow, and measure bandwidth, compute and cache hit rate. Prevent household data leaking through public caches or guessable image URLs.

Multi-household data isolation, permission enforcement, secure account linking, device revocation, backups, sync reliability, data export and deletion need consideration from the beginning. Evaluate applicable children's privacy obligations before collecting children's data or launching commercially. Child-facing screens must not require unrestricted internet access; a kiosk page is not a network restriction. Do not rely on Alexa speaker recognition alone for identity or parent authorization.

## Open source and commercial service

The repository is public. Explore selling convenience (managed hosting, backups, updates, remote access and supported integrations) rather than requiring customers to buy hardware. Review the existing LICENSE and rights already granted before choosing an open-source, open-core or other commercial model. Any changes to future licensing need deliberate review; this document does not change the repository license.

## Go-to-market

The before-and-after transformation is the marketing. Candidate demos and content:
- Turn a 13-year-old Kindle into a family dashboard.
- Make a family calendar with a spare tablet instead of buying dedicated hardware.
- Give kids personalized chore dashboards without giving them phones.
- Connect screens across the house.
- Complete chores through Alexa.
- Build a DIY Skylight alternative.

Publish practical device-specific setup guides and compatibility pages, plus content around family calendars, chore charts, routines and smart homes. Test parent-focused messaging against maker-focused messaging. Avoid unsupported claims of universal compatibility or guaranteed savings.

## Risks and mitigations

| Risk | Candidate mitigation |
| --- | --- |
| High competition | Differentiate around connected households, not just calendar views. |
| Legacy device support burden | Document a small tested compatibility matrix; treat obscure hardware as experimental. |
| Difficult onboarding | Test setup on ordinary spare tablets with nontechnical parents. |
| Subscription fatigue | Useful free tier and affordable annual pricing; validate willingness to pay. |
| Reliability and missed appointments | Clear sync status, retries, backups, freshness indicators and graceful degradation. |
| Child privacy and household data | Minimize collection; enforce roles, household isolation and device scope; evaluate legal requirements. |
| Feature creep | Prioritize family coordination rather than a generic dashboard builder. |
| Rendering and polling costs | Cache images, measure actual usage, apply fair usage policies if needed. |
| Third-party dependencies | Verify Alexa and Google capabilities, permissions, limits and terms; make integrations optional. |

## Validation plan

1. Get a calendar working on a spare tablet.
2. Prove personalized E-ink rendering on one old Kindle.
3. Build the smallest useful chore workflow.
4. Dogfood for 30 days. Observe whether family members use it without the developer prompting them.
5. Publish a demo and waitlist.
6. Recruit about ten outside households with their own devices.
7. Test actual willingness to pay at the proposed price, particularly the $59 annual plan.

Track pairing success/time, weekly active households, frequency of use without prompting, second-display activation, retention, support time, rendering costs and paid conversion. Establish success thresholds during discovery; no traction is assumed.

## Questions for grill-with-docs

- Is the initial objective a tool for one household, a managed SaaS, a self-hosted community product, or a staged progression?
- Which customer and use case should drive the first release?
- Is calendar + tablet the smallest paid-worthy outcome, or are chores and a second display essential?
- How do household membership and device pairing work without requiring children to have personal accounts?
- Which devices are officially supported at launch, and what is experimental?
- What is the free-to-paid upgrade trigger? What usage limits are economically necessary?
- Is self-hosting part of the product promise? What happens offline?
- Which licensing model respects the existing license and supports the business goal?
- What privacy, reliability, export and deletion expectations are required before a public beta?
- What evidence would justify investing in billing, Alexa, AI features and broader hardware support?

Use this document as input to the existing discovery workflow: grill-with-docs -> to-spec -> to-tickets -> implement -> review. Do not create a billing system or commit to a paid feature split until the product and business hypotheses have been discussed and validated.
