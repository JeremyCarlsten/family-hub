# Domain map

Settled structure only. Open questions live in the design interview; words live in [GLOSSARY.md](GLOSSARY.md).

## Dashboard and Widgets (round 1, 2026-12-11)

See [ADR 0001](docs/adr/0001-dashboard-is-an-ordered-list-of-widgets.md) and [ADR 0002](docs/adr/0002-widget-kinds-are-an-interface-and-registry.md).

```mermaid
classDiagram
  class Dashboard {
    name
    widgets: Widget[]
  }
  class Widget {
    id
    kind
    settings
    width: full | half
  }
  class WidgetKind {
    <<interface>>
    kind
    label
    defaultSettings
    checkSettings(settings)
    measure(content, width, maxEvents) height
    load(household, settings, day) content
    render(content, space) element
  }
  class Registry {
    get(kind) WidgetKind
    all() WidgetKind[]
  }
  class Device {
    width
    height
    orientation
  }
  Dashboard "1" *-- "many" Widget : arranges, in order
  Widget ..> Registry : looked up by kind
  Registry o-- WidgetKind
  Device --> Dashboard : shows, reflowed for its shape
```

## Drawing a Device's picture (round 2, 2026-12-11)

See [ADR 0003](docs/adr/0003-every-widget-stays-visible.md). One Widget per Member plus a separate Everyone Widget; a new Dashboard starts with Date, Weather and Everyone; existing Dashboards are converted to the equivalent Widgets.

```mermaid
sequenceDiagram
  participant D as Device
  participant H as Hub
  participant R as Registry
  participant K as WidgetKind
  D->>H: check in (its size and orientation)
  H->>H: load Dashboard.widgets, Household, Calendars, weather
  loop each Widget, in order
    H->>R: get(widget.kind)
    R-->>H: kind
    H->>K: load(household, settings, day)
  end
  H->>H: fit: lower maxEvents until every Widget's measure() fits the screen
  H->>H: stale? add the out-of-date banner, Date Widget or not
  H->>K: render(content, space) for each Widget
  H-->>D: grayscale PNG
```
