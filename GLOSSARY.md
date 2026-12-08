# Family Hub

A self-hosted household command center that shows one household's schedule and routines on the screens it already owns.

## Language

### Setup

**Deployment**:
One installation of Family Hub serving exactly one household, with all household-specific details supplied by its own configuration.
_Avoid_: Instance, tenant, site

**Operator**:
The person who installs and configures a Deployment; the only role with administrative control.
_Avoid_: Admin, owner, superuser

### People

**Member**:
A person in the household who appears on Dashboards and can be assigned things; a Member never needs to sign in.
_Avoid_: User, profile, account, family member

### Screens

**Device**:
A physical screen enrolled in a Deployment that shows exactly one Dashboard.
_Avoid_: Client, display, screen, kiosk

**Dashboard**:
A named, configured view of household information that one or more Devices show.
_Avoid_: Page, view, screen, layout

**Device Action**:
Something a specific Device is permitted to do on the household's behalf, such as marking a chore done or sending a message; never administrative.
_Avoid_: Command, permission, write

### Schedule

**Event**:
A dated happening imported from an external calendar; Family Hub shows Events but does not author them.
_Avoid_: Appointment, entry, calendar item
