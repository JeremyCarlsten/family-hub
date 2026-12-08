# Family Hub: product idea

Status: discovery, not an approved specification. Working title only.

## Problem and opportunity

Households juggle schedules, chores, school events, meals and shopping across disconnected apps. A shared wall calendar helps, but dedicated hardware is expensive and only useful in the room where it lives. Phones are not an appropriate interface for every household member, especially in families that restrict unsupervised internet access.

Build a family command center inspired by Skylight Calendar that reuses existing devices: a central touchscreen, phones, retired Kindle e-readers and Echo speakers. One household has one shared source of truth, presented through interfaces appropriate to each person and location. A family should not have to buy proprietary hardware or maintain a mandatory subscription for core local functionality.

## Product principles

- Design for glanceability and touch on a shared wall display, not just a desktop browser.
- Let family members see the information relevant to them without needing unrestricted internet access.
- Reuse hardware where possible. Integrations are optional capabilities, not prerequisites.
- Prefer simple workflows, one source of truth and thin device clients over separate apps that duplicate business rules.
- Preserve local functionality during internet outages if local deployment is chosen. Make stale external data obvious.
- Protect household and child information; keep real household data and credentials out of the public repository.

## Experience to explore

### Shared wall display

A color-coded family calendar with day, week and month views; today's agenda; recurring chores; meal plan; shopping list; family announcements; and an optional idle photo view. Touch should support common actions quickly without requiring a phone. Consider a low-cost touchscreen driven by a mini PC or similar hardware.

### Family management

Parents can manage household members, shared calendars, schedules, assignments, recurring chores, rotations and announcements. Consider child-specific access, parent approval for reward redemption, and shared versus private events. Household members may have differing permissions. Do not assume every child has a phone or personal email account.

### Chores and rewards

Define recurring chores, assign them to individuals or rotate them across members, track completion and optionally award points toward parent-managed privileges. Explore schedules for home and farm chores. Handle overdue tasks, missed days, exceptions, verification, and undo without creating unnecessary administration or shaming children.

### Meals and groceries

A weekly meal plan, saved meals and recipes, shared grocery list, and possible grocery suggestions derived from the meal plan. Allow quick updates from the wall display, phones and voice interface. Treat automatic generation as an optional later feature.

### Satellite E-ink displays

Repurpose old Kindles (including the first-generation Paperwhite EY21, subject to firmware and jailbreak feasibility). Each device may have a profile with assigned information, orientation, resolution and refresh frequency. Example locations: child bedroom (chores, schedule), mudroom/barn (weather, animal chores), home office (agenda). Start with read-only displays.

An approach to test is server-rendered monochrome PNGs pulled periodically by a thin Kindle client. This avoids reliance on ancient browser JavaScript and TLS compatibility. Evaluate on real hardware, including battery, sleep, Wi-Fi reconnection, refresh behavior and firmware-specific constraints. Restrict child-facing devices to the necessary local service using network controls and device lockdown; a kiosk page alone is not an internet-access restriction. Use scoped per-device credentials and no public unauthenticated household-data endpoints.

### Alexa and voice

Use existing Echo devices as a complementary interface. Explore a custom skill for questions such as today's schedule, dinner, assigned chores and reward balances, plus commands to mark chores complete or add an item to the application's own shopping list. Shared devices require explicit household/member identification and safeguards; speaker recognition is not sufficient for authorization. Confirm child-profile compatibility and avoid relaxing parental restrictions.

A custom skill generally needs an internet-accessible HTTPS endpoint or Lambda and appropriate request verification and account linking. Investigate how to connect it securely to a local installation without directly exposing the home server. Do not assume native Amazon shopping list integration is available. Alexa reminders have separate permission requirements; test feasibility before committing.

Optional Home Assistant bridge for announcements such as upcoming chores, dinner being ready, or schedule reminders. Verify current Alexa Devices capabilities, account requirements and reliability. Include opt-in, quiet hours and sensible announcement content. Voice and announcements should fail gracefully when internet access is unavailable.

### Google Calendar

Explore importing selected family calendars and presenting an aggregated view. Clarify one-way versus two-way sync, recurring events, all-day dates, time zones, duplicates, conflicts, permissions and stale/offline behavior. Using the same Google Calendar with Alexa may provide useful native voice features before a custom skill exists. Keep external calendar authorization server-side and narrowly scoped.

### Future ideas

School newsletter parsing with parent-approved event suggestions; weekly family briefings; meal suggestions based on busy evenings; chore reallocation suggestions; configurable weather and farm widgets. These are not MVP commitments. Avoid sending household data to AI providers without explicit consent.

## Candidate initial slice

A wall-friendly calendar showing a small set of locally stored or sample events, with a minimal device profile and a basic parent-controlled way to update the data. Decide whether Google Calendar sync belongs in the first slice during grilling. Consider an early hardware proof of concept for a Kindle and a separate Alexa feasibility spike. Do not commit to all features before validating the core experience.

## Deployment options (open decision)

- Local-first candidate: Next.js Node server on an always-on home computer, eventually packaged in Docker. Local persistent storage, LAN access for displays, straightforward Home Assistant connectivity and possible offline operation. Requires backup, updates, secure remote access and home-network reliability.
- Hosted candidate: Next.js on Vercel with a managed database and authentication as needed. Easy remote access and deployment previews; cloud availability is required for core functions unless a separate offline strategy is built. Connecting to private LAN services and legacy devices requires a bridge. Serverless filesystems are unsuitable for a persistent SQLite database.
- Hybrid candidate: local core with a minimal authenticated cloud relay for Alexa and remote access. Added complexity and synchronization/security tradeoffs; only add when justified.

Initial recommendation, not a decision: keep the Next.js app portable and validate a local installation first. Vercel can be considered for previews or later services. Do not choose a database, authentication provider, sync protocol, queue, Docker composition or cloud gateway until the relevant requirements are clarified.

## Questions for grill-with-docs

1. Who is the first user and what is the first complete, valuable interaction? What makes this preferable to a calendar app or Skylight?
2. What is the minimum wall display experience? Is a personal dashboard part of the first release?
3. What is the source of truth for events, chores and other data? What offline behavior is required?
4. How are household membership, children, shared devices, parent-only operations and privacy represented? What can unauthenticated display devices see or do?
5. Do chores need recurrence, rotations, rewards or approval immediately? What are completion and missed-day semantics?
6. Which existing calendars and Alexa devices are in scope? What are acceptable limitations for voice identity and child profiles?
7. What hardware, operating system and network restrictions apply to actual wall displays and Kindles? Is a local device agent needed?
8. What is the expected remote access model, backup/recovery plan and hosting budget? Is self-hosting a product requirement or just the first household's deployment preference?
9. Is this intended for one household, public self-hosted use, or a future commercial service? What license and support expectations follow?
10. What should be explicitly out of scope, and what observable outcomes would make the first slice successful?

## Research starting points

- Next.js deployment and self-hosting: https://nextjs.org/docs/app/guides/self-hosting
- Matt Pocock skills: https://github.com/mattpocock/skills
- Alexa custom skills: https://developer.amazon.com/en-US/alexa/alexa-skills-kit
- Home Assistant Alexa Devices: https://www.home-assistant.io/integrations/alexa_devices/
- Google Calendar API: https://developers.google.com/workspace/calendar/api/guides/overview
- Kindle modding: https://kindlemodding.org/
- KOReader: https://github.com/koreader/koreader

Treat integration feasibility and third-party project compatibility as research tasks, not validated features.
