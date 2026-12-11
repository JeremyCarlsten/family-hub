# Family Hub

A self-hosted household command center that shows one household's schedule and routines on the screens it already owns.

## Language

### Setup

**Household**:
One family using Family Hub; it owns its Members, Devices, Dashboards and calendars, and nothing it owns is visible to another Household.
_Avoid_: Family, tenant, account, organization

**Deployment**:
One running installation of Family Hub, which may serve many Households.
_Avoid_: Instance, site, environment

**Operator**:
The person or business that runs a Deployment; operates the service but does not manage any Household's contents.
_Avoid_: Admin, owner, superuser

### People

**Member**:
A person in a Household who appears on Dashboards and can be assigned things; most Members never sign in.
_Avoid_: User, profile, account, family member

**Guardian**:
A Member who can sign in and manage their Household; a Household may have several, all with equal rights.
_Avoid_: Parent, admin, owner, user

### Screens

**Device**:
A physical screen enrolled in a Deployment that shows exactly one Dashboard.
_Avoid_: Client, display, screen, kiosk

**Dashboard**:
A named, ordered list of **Widgets** that one or more Devices show; each Device lays the same order out for its own shape.
_Avoid_: Page, view, screen, layout

**Widget**:
One piece of a Dashboard, such as a Member's day, the weather or a note, with its own settings and its place in the Dashboard's order.
_Avoid_: Block, tile, section, panel, card

**Note**:
A **Widget** showing a short message a Guardian wrote for one Dashboard, optionally only until a given date.
_Avoid_: Announcement, message, memo

**Weather Style**:
The weather **Widget**'s choice of how the weather reads: Forecast (the shown day's high, low and conditions) or Right now (the temperature and feels-like at this hour, with the shown day's high). A Dashboard without weather simply has no weather Widget.
_Avoid_: Weather layout, weather mode

**Device Action**:
Something a specific Device is permitted to do on the household's behalf, such as marking a chore done or sending a message; never administrative.
_Avoid_: Command, permission, write

### Schedule

**Calendar**:
An external calendar a Household imports Events from, mapped to particular Members or to everyone.
_Avoid_: Feed, source, integration

**Event**:
A dated happening imported from an external calendar; Family Hub shows Events but does not author them.
_Avoid_: Appointment, entry, calendar item
