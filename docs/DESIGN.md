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

`components/gate.tsx` is two cards on a quiet page for every step before the workspace: the step on the left, with the logo close above its title, and what the product does on the right (`components/pitch.tsx`: "NHI Security" with one sentence, a small window with a film, then seven things the product does).

The right card is one deep surface (`--deep`) in light and in dark, with thin lines between the points. The film (`components/film.tsx`) moves in two dimensions only: a lock on a circuit board closes and lights up, its sign becomes an identity, the identity shows what it reaches, the worst of it becomes a posture finding, and the finding is fixed. The lock is our own picture in four layers (board, bar, case, lit), made by `docs/art/lock.py` and `docs/art/layers.py`. The names in the film are made up and it is hidden from screen readers. All times stand in `SCRIPT`. It can be paused, and who asked for less motion sees the closed lock until they press play.

These pages take the two blues of the logo, #0068ac and #00aeef, in light and in dark; the workspace keeps its own blue. The sentences are set in Newsreader, the buttons in capitals of one width, and the labels sit in the line of the field; these are used here and nowhere else. Under 1024 px only the left card stays: no film, and its pictures are not loaded.

There is no button for company sign-in at the moment. The service still knows it: a workspace that asks for it sends people on to their company's page, and a failure comes back to this page with a sentence.

The page names no numbers (platforms, checks, standards), no certificates, and no customer names or quotes without their consent.

After the first step the account stays in view, with a button to change it. "Remember my email" keeps the address in this browser only, and only when it is ticked.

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
