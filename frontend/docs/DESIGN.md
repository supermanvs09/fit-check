# Design

The dashboard uses the design of the AI CMO: same colours, type, frame, panels, tables, drawers and dialogs. Tokens are in `src/app/globals.css` (light and dark), components in `src/components/ui.tsx`.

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

## Panels

A panel is a soft frame with a white card in it: title, one line and the actions stand on the frame, the content on the card. Without a title there is only the card. Dialogs and drawers stay white throughout: the thing itself comes first with its picture and name, then lines of label and value, then tabs, and the decisions at the bottom.

A picture that only says what kind of thing something is stands in a thin frame without colour. Colour is kept for a state: done, waits, dangerous.

Where the look comes from: the two references of the user, ChronoTask by Outcrowd (frame, menu, drawer) and Miakito by Dafolle (page head, number cards, notices), and the pages of products with the same kind of data: Vanta (rings, risk by area), Untitled UI (tables, drawers) and Oasis Security. Patterns were taken, never a page.

## The score

`/home` and `/posture` show the score as a half circle in a panel of its own, with the band written below it. The arc has the colour of the band. The three chart colours were tested for colour blindness, in light and in dark.

## The way in

`components/gate.tsx` is one deep card (`--deep`, in light and in dark) with the form on a sheet of paper inside it. The right part (`components/pitch.tsx`) has the name of the product with one line, a film, and the three trust marks of the company at the bottom.

The film (`components/film.tsx`) moves in two dimensions only and tells three things: a lock on a circuit board closes and lights up; an identity shows what it reaches; the worst of it becomes a finding that is approved and fixed. The three lines under it fill while their scene plays, so nobody needs a button. It plays three rounds and rests on the closed lock; who asked for less motion sees the lock only. The cards in it are the same cards as in the workspace. The lock is our own picture in four layers (board, bar, case, lit), made by `docs/art/lock.py` and `docs/art/layers.py`. The names in it are made up and it is hidden from screen readers. All times stand in `SCRIPT`.

These pages take the two blues of the logo, #0068ac and #00aeef, and the font Geist; the workspace keeps its own blue and Wix Madefor Display. The labels sit in the line of the field; that is used here and nowhere else. On a phone there is no film and its pictures are not loaded; the trust marks move under the form.

There is no button for company sign-in at the moment. The service still knows it: a workspace that asks for it sends people on to their company's page, and a failure comes back to this page with a sentence.

The page names no numbers of platforms, guardrails or standards, and no customer names or quotes without their consent. The trust marks (SOC 2 Type II, ISO 27001, 24/7 monitoring) are claims of the company in public: they may stand there only while they are true.

After the first step the account stays in view, with a button to change it. "Remember my email" keeps the address in this browser only, and only when it is ticked.

Messages never say whether an account or a workspace exists. When company sign-in fails, the page gets a code in its address and shows its own sentence for it, never the text of the address.

## The menu

| Place | Pages |
|---|---|
| Home | what needs a person first, score, platforms |
| Alerts | All alerts, For you |
| **Identities**: Inventory | Overview, Non-human, People, Credentials, Roles, Groups, Resources, Changes |
| Access graph | |
| Genome | No tabs. The number cards at the top choose what the page shows: all genomes, unusual (one identity at a time), learned, still learning, sign-ins |
| **Risks**: Posture | Overview, Scores, Guardrails |
| Credential exposure | only for those who may see it |
| Incident management | Incidents, Affected identities, Critical activity, Rules triggered. An incident has Attack story, Triggered events, Mitigations, Blast radius, Lateral movement, Activity |
| **Response**: Threat investigation | One case at a time: Overview, Incidents, Findings, Identities, Events, Files, Add logs |
| Remediation | Findings, Approvals, Fixes, Fixed |
| Reports | |
| Low: Integrations, Settings | Settings has a menu of its own |

It follows the work: what there is, what is wrong with it, what looks suspicious, fix it, report it. What an identity is measured against is called a **guardrail**, never a check, rule or control.

`src/components/places.ts` is the only list. The menu, the tabs, the bar on phones and the search all read it. Open, the menu shows the full Deep Algorithms logo; folded, only the D.

## A new platform

Add its logo to `components/brand-marks.ts`. Without one it gets its initial, never the logo of somebody else.

## Size, weight and edges

In a window narrower than 1440 or lower than 752 pixels, which is a 14 inch laptop at 100 %, letters and gaps step down together, so that as much stands on it as on a desk screen. Text weighs 450, what has to stand out 550 to 650. A panel has an edge that can be told from the page in light and in dark (`--edge`). A platform logo stands on a small plate, white in light and near black in dark; the dark parts of a logo turn light there.

## Charts

Something over time is an area: a line over one flat tint of its colour, never columns and never a fade. A normal range is a pale band behind it, and a day that stands out is a dot. In a row of a table the same shape stands alone, without axes. What ranks actions, networks or countries of one identity is a list with the share as a number, and what was never there before says New.

What a whole is made of is a **ring** (`Wheel`): the total in the middle, the parts beside it with their number, and each part opens its list. Two things in one view, as area and severity, are a **grid of squares** (`Areas`), darker where there is more, and each square opens exactly the findings it counts. Found and fixed are added up over the time shown, as two lines, so that the gap between them is what is left; single days with one tall point say nothing.

What an identity did lately is held against its normal in a radar with six traits: actions, hours, calls, failures, networks, countries. The dashed ring is normal. Whatever fits lies on the ring, so a healthy identity always draws the same even shape, and each step outside it is one more thing that is new, in orange. Beside it stands the same as a table: trait, normal, new lately.

## A finding

What is wrong stands on the left and what to do about it on the right, so neither pushes the other away. Everything can grow:

| What | At first | After that |
|---|---|---|
| Facts | 6 | Show all |
| Names in one fact (`Label: a, b, c`) | 6 | Show all in place; above 24 with a search; can be copied |
| Consequences | 4 | Show all |
| Steps | 6 | Show all |
| Acts through it | 6 | Show all, and how many are not listed |

Details, other findings of the same identity, what acts through it, standards and history are tabs below. Missing text, steps, score, standards or owner each have a sentence of their own. The drawer has the same parts as tabs.

The texts come from three columns, one item in each line: `description` (`Label: what was seen`), `risk_explanation` (`Tag: what it can lead to`), `remediation` (one step in each line, and one line that starts with `Where:`). Text without labels is shown as sentences.

## Findings, fixes and changes

- **Findings** start with causes, not with a list: one row for one cause, with how many there are and one button that prepares the fix for all of them. Each identity still gets a fix of its own that has to be approved.
- **Fixes** is a board of open work only: drafts, to approve, to carry out, waiting for proof. What is done stands below as a list.
- **Changes** is a list of pieces of work on the left and one of them on the right, with before and after side by side and what followed from it.
- **Access graph** starts with the most dangerous ways, drawn from a weak place to what it reaches.

Types and categories are plain text. Colour is left for danger, waiting and success.

## Graphs

`components/lanes.tsx` draws the access graph, the blast radius and large lateral movements. No library, no pattern behind it.

- Columns have names and stand from left to right, so a line needs no arrowhead. It starts and ends at the edge of a card, runs only between two columns and never behind a card.
- Cards stand as near as possible to what they are linked with, in the order that crosses the fewest lines.
- What comes in large numbers is one card, such as "153 machines". It opens in place, with a search. The gravest things stay outside. When many lead to many it folds earlier, so that there are never more than about twenty lines.
- Choosing a card lights up its links and says on the other cards what the link means. What it is stands in the strip below, never over the graph.
- Red is what was critical. A thick line can change something, a thin one can use or read it.

## The attack story

`components/flow.tsx` is the graph: a column is how far the attacker was by then, from top to bottom is time, and what may come next stands apart with broken lines. "Play it" shows the steps one after the other. A card opens the step at the side. A column with more than five steps folds its middle.

`components/story.tsx` is the same step by step, and what a phone shows. Read from top to bottom it answers three questions: how far did the attack come (five marks, the same for every incident), what happened (the chain), and what is this one step (who, how, to what, drawn; then what it is, what it gives, what stops it, what the logs show). Full lines happened. Broken lines did not: they branch off the last step, because they are alternatives and not a row. One step is open at a time; arrow keys and "Play it" go through them. On a phone and a small tablet a step opens over the list.

## Motion

Something moves only to confirm what a person did or to show where a thing went: a button gives way under the finger, a copied sign turns into a tick, numbers roll to their new value, a drawer comes from the side it belongs to, an arrow of the story draws itself in the direction of the attack. 100 to 420 ms, only `transform`, `opacity` and lines, no library. What cannot be taken back at once has to be held (`HoldButton`), with the mouse, the finger or the keyboard. With reduced motion nothing moves.

## What the pages are tried with

Names of 110 characters without a space, sentences of 250, counts in the millions, empty lists and missing values, from 320 to 2560 pixels, light and dark.
