# Design

The dashboard uses the design of the AI CMO: same colours, type, frame, panels, tables, drawers and dialogs. Tokens are in `frontend/src/app/globals.css` (light and dark), components in `frontend/src/components/ui.tsx`.

## Rules

- **A grey frame, a menu panel and one white sheet.** Thin lines, large calm type, almost no shadow. No gradients, glows or tints.
- **Blue** can be pressed. **Sky** shows how far something is. **Yellow** waits for a person, and is never decoration. **Green and orange-red** are outcomes, always with a word or an icon.
- **Severity** is a small sign with a word, never colour alone.
- **One family**, Wix Madefor Display. Titles and figures are large and regular, not bold.
- **Things have faces**: platforms their real logo, people an avatar.
- **Lists** lose columns when there is no room, least important first. Each column has a `cut` number. A drawer shows a record without leaving the list.
- **Plain words**, no codes where a name will do. A button names what it does.

## The score

`/home` and `/posture` show the score as a half circle in a panel of its own, with the band written below it. The arc has the colour of the band. The three chart colours were tested for colour blindness, in light and in dark.

## The menu

| Place | Pages |
|---|---|
| Home | what needs a person first, score, platforms |
| Inventory | Non-human, People, Credentials, Roles and groups, Resources, Changes |
| Posture | Score, Checks, Findings |
| Threats | Alerts, Behaviour, Activity, Exposed secrets, Investigations |
| Fixes, Access graph, Reports | |
| Settings | Integrations, Users and roles, Trusted accounts, Audit log |

`frontend/src/components/places.ts` is the only list. The menu, the tabs, the bar on phones and the search all read it. Open, the menu shows the full Deep Algorithms logo; folded, only the D.

## A new platform

Add its logo to `components/brand-marks.ts`. Without one it gets its initial, never the logo of somebody else.
