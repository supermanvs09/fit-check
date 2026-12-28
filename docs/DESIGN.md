# Design

The dashboard uses the design of the AI CMO: same colours, type, frame, panels, tables, drawers and dialogs. Tokens are in `frontend/src/app/globals.css` (light and dark), components in `frontend/src/components/ui.tsx`.

## Rules

- **A grey frame, a menu panel and one white sheet.** Thin lines, large calm type, almost no shadow. No gradients, glows or tints.
- **Blue** can be pressed. **Sky** shows how far something is. **Yellow** waits for a person, and is never decoration. **Green and orange-red** are outcomes, always with a word or an icon.
- **Severity** is a small sign with a word, never colour alone.
- **One family**, Wix Madefor Display. Titles and figures are large and regular, not bold.
- **Things have faces**: platforms their real logo, people an avatar.
- **Lists** lose columns when there is no room, least important first. Each column has a `cut` number. A drawer shows a record without leaving the list.
- **Everything answers the pointer.** What can be pressed rises a little, and its icon moves the way the action goes. What only informs gets a firmer edge, never a lift. In a chart the part you point at stays and the rest steps back. The classes are in `globals.css` under "hover": `btn`, `icon`, `nav`, `item`, `lift`, `panel`, `cell`, `pick`, `parts`. Touch screens and reduced motion get none of the movement.
- **Numbers come first.** A list starts with a row of three or four numbers, with a small line for the month where there is one.
- **Plain words**, no codes where a name will do. A button names what it does.

## The score

`/home` and `/posture` show the score as a half circle in a panel of its own, with the band written below it. The arc has the colour of the band. The three chart colours were tested for colour blindness, in light and in dark.

## The way in

`components/gate.tsx` is two cards, used by every step before the workspace: sign in, choose a workspace, the code, adding a second step, single sign-on, choosing your own password. The left card holds the logo, a short title and the form. The right card says in one sentence what the product is for, shows the rack, and names three numbers.

The rack (`components/rack.tsx`) is a drawing: one key for each platform, with the platform's real logo, in flat colours and one ink line. A new platform gets a key there. A key swings when the pointer passes, and not for people who asked for less motion. The rack takes the room that is left, so the page does not scroll on a small laptop. Under 1024 px one row of keys lies above the form; on very short screens it goes.

The three numbers are counted in the catalogue of the service. `TestSignInPageCountsRight` fails when the page says something else. Never put a number here that nobody can check, and no customer names or quotes without their consent.

The form keeps its place from step to step. After the first step the account stays in view, with a button to change it. "Remember my email" keeps the address in this browser only, and only when it is ticked. The foot of the card asks the service every minute whether it is well.

Messages never say whether an account or a workspace exists. When company sign-in fails, the page gets a code in its address and shows its own sentence for it, never the text of the address.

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
