# UI spec

## Dashboard builder (`/household/dashboards/<id>`)

Purpose: a Guardian builds what a Dashboard shows by adding, ordering and setting up Widgets.
Opened from: the Dashboards tab (`/household?tab=dashboards`), one link per Dashboard. Guardians only.
Shows:
- The palette (Registry.all() → each kind's label): Date, Weather, one "<Member>'s day" per Member, "Everyone's day", Note.
- The Dashboard's Widgets in order (Dashboard.widgets). Each row shows its label and key setting, e.g. "Weather · Forecast" or "½".
- A save bar: "Unsaved changes: Kindles still show the saved version" with Save, or "Saved. Kindles show this."
- A live preview on a portrait and a landscape Kindle, reflowed from the same order and fitted the way a Device would be.
Actions:
- Add a Widget (click or drag from the palette).
- Drag to reorder.
- Open a row in place to change its settings: Weather Style (Forecast / Right now); a Note's text and optional "show until" date; width (full / half).
- Remove a Widget.
- Save. Only saved versions reach Devices. Leaving with unsaved changes warns.
States:
- New Dashboard: starts with Date, Weather, Everyone.
- Unsaved changes.
- Busy day: day Widgets show fewer Events, "+N more".
- Stale: the out-of-date banner shows even without the Date Widget.
- No weather place: the Weather row says to set a place in Settings; the Kindle omits it.
- Empty: no Widgets yet.
- Loading and error: as on the other household pages.
On the Kindle:
- A Member's day with no Events says "Nothing scheduled".
- Everyone's day and Weather hide when there is nothing to show.
- A Note hides after its "show until" date.
- Removing a Member removes their day Widgets.
- A wide screen fills down the left column, then the right, balanced; half-width is ignored.
Settled:
- Ordered stack, reflowed per Device → [ADR 0001](docs/adr/0001-dashboard-is-an-ordered-list-of-widgets.md).
- Interface + registry → [ADR 0002](docs/adr/0002-widget-kinds-are-an-interface-and-registry.md).
- Shrink-to-fit and the forced stale banner → [ADR 0003](docs/adr/0003-every-widget-stays-visible.md).
- Existing Dashboards convert to the equivalent Widgets.
- Prototype: `src/app/prototype-dashboard-builder`.
