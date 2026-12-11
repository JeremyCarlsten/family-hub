# A Dashboard is one ordered list of Widgets, laid out by each Device

Guardians will build Dashboards by dragging Widgets. A Dashboard can be shown on several Devices of different shapes (portrait and landscape Kindles today), and every Device gets a server-rendered picture made with flexbox only. We considered free placement, a snap grid with one arrangement per screen shape, and fixed templates with regions. We chose a single ordered list of Widgets, some marked half-width, which the renderer reflows for each Device: one column on a tall screen, two on a wide one, as today. Guardians arrange each Dashboard once, a new screen shape never starts blank, and the stored shape matches how pictures are already drawn. The cost is less control over exactly where things sit on a given screen. Moving to positions later would mean a data migration and a new editor, so this is hard to reverse.

_Settled in the Dashboard builder design interview, round 1 (2026-12-11)._
