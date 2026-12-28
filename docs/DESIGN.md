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

`components/gate.tsx` frames every step before the workspace: sign in, choose a workspace, the code, adding a second step, company sign-in, choosing your own password. The form always starts at the same height, so nothing jumps when a message appears. After the first step the account stays in view, with a button to change it. The foot of the page asks the service every minute whether it is well.

The right side (`components/showcase.tsx`) is the only place with a strong colour: the blue of the logo in three flat steps, with the D as large as the panel. On it lies the product itself, running off the edge, in light or dark like the rest of the page. The three pictures follow each other once and then stay; pointing at the panel holds them, pressing a tab stops them, and nothing moves for people who asked for less movement. The card in front shows an identity of the example company, and a test compares its score and findings with what the checks give. Below 1280 px the panel makes room for a row of logos.

The pictures are in `public/door`. When the product changes, take them again with `scripts/door-pictures.mjs`.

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
