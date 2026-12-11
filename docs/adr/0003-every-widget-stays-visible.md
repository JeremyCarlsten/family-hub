# Every Widget stays visible; day Widgets give up Events to fit the screen

Guardians can add as many Widgets as they like, and a busy day can hold more Events than a 758×1024 Kindle shows. We considered cutting the picture off at the bottom (Widget order as priority) and warning in the builder. We chose shrink-to-fit: before drawing, the renderer works out how many Events each day Widget may show so that every Widget fits, and the rest become "+N more". Nothing a Guardian added silently disappears on a busy day, at the cost of a sizing step in rendering: each Widget kind must say how much space it needs for a given amount of content. Separately, the "May be out of date" warning is not a Widget's choice: when a Dashboard's data is stale the Device shows it even if the Date Widget was removed.

_Settled in the Dashboard builder design interview, round 2 (2026-12-11)._
