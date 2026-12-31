# Murdoku board app spec

Dec 23, 2026

## Goal and scope

Build a private web app at the custom domain for setting up and marking Murdoku boards by hand. It replaces pencil and paper for puzzles in the books. It never solves the puzzle.

Three things set it apart from the official game:

1. **Building the board is the main event.** A graph-paper builder with wall drawing and draggable objects makes recreating a crime scene fun.
2. **Boards can start from a photo.** A picture of a book page becomes an editable board with its people, clues, rooms and objects.
3. **The player controls every mark.** Squares start empty, as in the official game. Unlike the official game, the app adds no X marks unless the player turns that on (Change 8), and eliminated people stay visible.

The app manages the board. It never knows the answer. It judges placements only when the player taps Check (Change 9). Out of scope: solving, hints, comparing with stored answers, suggesting moves, generating puzzles, public sharing.

**Project conventions:** Claude Code should use the owner’s usual project setup for stack, repo layout, database, deployment, backups and tests. The Hosting section overrides them: this app runs on Cloudflare, not on the owner’s PC. For any other conflict, ask the owner before choosing.

**Content:** Murdoku is a trademark of Digivoid Studios. Keep the app private, draw original icons, and don’t copy the official site’s code, art or puzzles into the repo.

## Rules of the game

The app must understand these terms to draw and label a board correctly. It doesn’t enforce clue logic.

- **People:** The suspects plus one victim. Each person occupies one square.
- **Rows and columns:** Normally, each row and column has exactly one person. A case can change this with its own rule, so the app never enforces it.
- **Empty lines:** Some boards have rows or columns with nobody in them, usually stated in the general clue. Don’t assume the number of people equals the board width.
- **Murderer:** The one suspect in the same room as the victim.
- **Beside:** Directly left, right, above or below, in the same room. Diagonals and squares across a wall don’t count.
- **On:** The person is in the object’s own square.
- **Objects:** People can occupy some, such as chairs, beds and cars. Others, such as tables and televisions, block the square. A case can override this.
- **Doors and windows:** They sit on walls, not in squares.
- **Board shape:** Sizes run from about 5×5 to more than 20 lines per side. Some boards have cut-away corners.
- **Clue types:** Each person has a clue, and a case can also have a general clue and special rules. Some clues depend on what portraits show, such as who is wearing a cap.

More definitions from the official help:

- **Alone:** Nobody else is in the room, including the victim.
- **Alone with:** Only the named people are in the room.
- **Empty area:** Nobody is there, including the victim.
- **Corner:** A square where two walls of its room meet.
- **North, south, east, west:** Any square in that direction, unless the clue gives a distance.
- **Someone or person:** Includes the victim.
- **Large objects:** Cover several squares, but a person occupies only one of them.
- **Water:** Can be occupied unless the case says otherwise.
- **Portraits:** Matter only when a clue mentions something visible, such as glasses or a hat.

Cases can also define groups of people and types of room. In the official Zoo case, only zookeepers can be in habitats. Some Volume 3 cases spread people and clues across more than one grid.

## Parity with murdoku.com

Checked on the live alpha site on Dec 23, 2026, at desktop size and at an emulated phone size. A normal press-and-hold placement and submitting an answer weren’t tried; those rows rely on the site’s help and published reviews.

| Official game | This app |
| --- | --- |
| Squares start empty; tap adds or removes a small initial for the selected person | Same, plus a visible struck-through state |
| Dragging paints initials, but a slow start placed the person instead | Movement cancels the long press, so a drag never places anyone |
| Press and hold places a person; their card fades and the selection clears | Same, plus a Place button |
| Placing writes X marks along the row and column | Light shading only; the player adds every X |
| Erasing a placed person leaves those X marks behind | Shading goes away; the player’s own X marks stay |
| X on a noted square removes the initials and blocks new ones | Initials are kept underneath and return when the X is removed |
| Squares with blocking objects refuse initials and show the object’s name | Same |
| Eraser clears one square; holding it clears the board | Same, with confirmation before clearing the board |
| Undo | Undo and redo |
| Selecting a person highlights the room in their clue | Highlight their marks and any room or object named in their clue |
| Pointing at a clue word shows its definition and highlights matches on the board | Included, using simple name matching; tap on touch screens |
| Room walls and name light up when pointed at | Same; tap the room name on touch screens |
| Optional triangle, circle, square and star notes | Included |
| Optional hold on a person to strike them off the list | Included |
| Timer, with a setting to hide it | Included |
| Case list with difficulty filters, sorting, thumbnails and a completed count | Personal library with the same tools |
| Portrait cards or a compact list | Both |
| Placed people shown as a letter or portrait | Both |
| Dark mode, sound, vibration and animation settings | Included; vibration only where the device supports it |
| Settings for room label, object, wall, X, texture and shadow size or strength | Included |
| Compass words shown as above, below, left and right | Included as an option; the original clue stays stored |
| Tutorial and help tabs | Short original help covering rules, keywords and controls |
| Print | Included: blank or marked board with clues |
| Marks and time return after a reload | Included, and synced between devices |
| Google sign-in | Replaced by Cloudflare Access |

### Smaller features to match

| Official game | This app |
| --- | --- |
| Typing a person’s initial selects them; X selects the X tool; Ctrl+Z undoes | Same; for two-character initials, type both |
| Right-click puts an X on a square while a person stays selected | Same in Play mode; Build mode keeps right-click for quick actions |
| X tool drags across several squares | Same, and one undo removes the whole stroke |
| The selected tool shows on the square under the pointer | Same, showing the initial, X or eraser |
| Side panels resize by dragging the divider; the board grows to fill the space | Same on a computer, with widths remembered |
| Optional man and woman symbols on each person | Included; needed for clues such as “There was a man on the bed” |
| Separate switches for highlighting clue terms, objects, rooms, people, and rows or columns | Included |
| Optional larger clue text when pointing at a card | Included; press and hold the clue on a phone |
| Setting that allows or prevents X on blocking objects, plus shading under them | Included; X prevented and shading on by default |
| Print in color or black and white, with or without marks | Included |
| Library shows an in-progress count, and thumbnails show current marks | Included |
| Option to hide marks on finished puzzles in the library | Included |
| Sort by difficulty, title, recently played, release date or status | Same, with date added replacing release date |
| Cases sit in envelopes that open when first tapped | Included for new boards, with an off switch |
| Choice of board-opening animation: pop or falling blocks | Included, plus none |
| Sound volume slider | Included |
| Double vibration when a case is solved | Short celebration when the player taps Mark finished |

### What stands on their boards

Checked Dec 24, 2026: the site’s list of objects, 65 of its case files and the sample boards on the book page. Three case files marked as secret weren’t opened, and the full books weren’t available.

| Official game | This app |
| --- | --- |
| About 150 objects, from chairs to ships | Every one has a type with original art; `tests/official.test.ts` lists them |
| Which objects can be occupied | Same, except mammoth, monkey, flag and sarcophagus; the player can switch a placed object |
| About 25 floor textures | Matching floors, plus outdoor ones such as marsh and race track |
| Boards from 5×5 to 16×16, not always square, with cut-away corners and holes | 2 to 24 squares per side, any square can be cut away |
| Doors and windows in walls; rooms in several parts | Same |
| Any room name | Same, with suggested objects for the usual ones |
| Portraits with many hairstyles, hats, masks and clothes | Matching parts; anything rarer can be a cropped picture |
| Other words for objects in clues, such as “boulder” or “animal” | Recognized by name |

### Deliberately not matched

- **Hints and solution videos:** The app has no solver and no stored solutions.
- **Submit and right-or-wrong results:** Replaced by a Mark finished button.
- **Automatic X marks:** Off unless the player turns them on (Change 8).
- **Share link, news, other languages and official cases:** Not needed for a private app.

## Board builder

**The builder is the most important part of the project, because making the board is the fun part.** It should feel like sketching a floor plan on graph paper and furnishing it, not filling in a form. When time or complexity forces a choice, protect the builder first.

### How it should feel

- **Start drawing at once.** New board opens blank graph paper with a size already chosen. Title, people and clues can wait.
- **Every action shows its result while it happens.** Walls, rooms and objects preview under the pointer before release.
- **Everything snaps.** Nothing lands crooked or half on a square.
- **Rooms come alive.** When a wall closes a room, the floor fills with color and a name box appears in place. It never blocks drawing.
- **Nothing is scary to try.** Every action can be undone, and no builder action opens a confirmation box except deleting the whole board.
- **The board looks good early.** Use one original illustrated style with floor textures, soft shadows and matching room colors, so even a half-finished board looks like a crime scene.
- **Small rewards:** A light snap sound and vibration when an object lands, and a short assembly animation when the board is first played. Both follow the sound and animation settings.

### Drawing walls and rooms

- **Wall pen:** Drag along grid lines to draw dark walls. The line follows the pointer around corners in one stroke.
- **Room brush:** Drag across squares to paint a room of any shape. Its walls appear around it automatically.
- **Room rectangle:** Drag a box to make a room.
- **Wall eraser:** Drag along a wall to remove it. If that joins two rooms, show the merged room before release.
- **Doors and windows:** Drop onto any wall, including the outer edge. A door still separates two rooms.
- **Light boundary:** Separates areas that have no solid wall.
- **Floors:** Paint wood, tile, grass, water, road, sand, snow and other textures over a room or single squares. Floors can be occupied by default.
- Room names and colors survive wall edits by following the largest overlapping area.
- Drag room labels anywhere in the room. Two rooms may share a name, because one official board labels several rooms “???”.
- Rooms can carry a type, such as Habitat, and separate areas can be joined as one room.

### Furnishing

- **Drag from the palette** onto the board. The covered squares light up, and the object settles into place on release.
- **Stamp:** Tap an object once, then tap several squares to place copies. This suits rows of chairs.
- **Stretch:** Drag the edge of a table, counter or bed to cover more squares. Pull a corner to make an L shape.
- **Quick actions:** Selecting an object shows rotate, flip, duplicate, delete and “can be occupied” right beside it.
- **Move together:** Select several objects, or a whole room with its contents, to move, copy or flip them.
- **Palette:** Large pictures grouped by theme, with search, favorites and recently used items. It suggests likely items from a room’s name, such as a stove for Kitchen; the player still places everything.
- **Themes:** Home, office, shop, garden, beach, street, zoo and farm first. Then Stone Age, medieval, Egypt, pirate, Wild West and world travel, to suit Volumes 2 and 3.
- **Custom objects:** Use a name plus an emoji, an uploaded picture or a photo crop. They join the palette for later boards.
- Object art may spill past its squares, as windmills and elephants do in the official boards. Only the covered squares count.
- Default occupancy follows the official legend: car, chair and bed can be occupied; television, shelf, box, table and shrub can’t. Unknown types ask once and remember the answer.

### Grid

- Quick sizes from 5×5 to 16×16, or any rows and columns from 2 to 24.
- Drag the board’s edge to add or remove rows and columns without disturbing the rest.
- Brush squares away for cut-away corners and odd shapes.
- Add more grids for Volume 3 cases, each with its own name and size. Show them side by side on a computer and as swipeable pages on a phone.
- For multi-grid cases, choose whether rows, columns, both or neither continue across the grids when shading. Default to each grid separately, because the official site doesn’t state the rule.

### People and clues

- **Paste a list:** Lines such as “Andy: He was in the Pigsty” become people with initials and colors.
- Add or edit one person at a time with a name, initial, color, clue, man or woman, and optional portrait, group and traits. Suggest man or woman from “He” or “She” in the clue, and let the player change it.
- Build portraits from simple original parts, such as hair, hat, glasses and beard, or crop one from a photo.
- Mark the victim. Initials must be unique; allow two characters when names clash.
- Add general clues, special rules, difficulty, book, case number and page at any time.

### Phone and computer

The official game has no builder, so this follows its play layouts. Both devices have every tool.

- **Computer:** Palette on the left, board in the middle, drawing tools on the right. Include shortcuts for each tool, Shift to select several items, right-click for quick actions, and the arrow keys to nudge.
- **Phone:** Board on top, palette in a tray below, drawing tools in the bottom bar. One finger draws, two fingers pan and zoom, and the tray shrinks while drawing.
- On a phone, show the dragged item above the finger, and a magnified view while drawing walls on large boards.

### Build and play together

A Build / Play switch changes modes instantly on the same board. Marks survive board edits. If an edit would remove marked squares, show which ones and offer undo rather than blocking the change.

Unfinished boards save automatically as drafts and can be played at any point. A quiet checklist shows what is missing, such as an unnamed room or a victim, and never blocks play.

### Boards the builder must recreate

Use these official examples as private test references. Don’t ship their art or puzzles.

| Example | What it tests |
| --- | --- |
| [Preppers printable](https://murdoku.com/pdf/preppers-color.pdf) | Odd-shaped rooms, L-shaped counter, car, legend |
| [The Zoo](https://murdoku.com/play/puzzle-the-zoo-expert) | 16×16 size, large animals, water, room types |
| [The Yacht, Volume 1](https://murdoku.com/book) | Board that isn’t a rectangle |
| [Smugglers’ Cove, Volume 2](https://murdoku.com/book) | Boats as rooms, repeated “???” names |
| [Windmill Road, Volume 3](https://murdoku.com/book) | Art that spills far past its squares |
| [F1 Race, Volume 3](https://murdoku.com/book) | Two grids, road floors |

Targets to test, not promises: a new user draws and furnishes a 6×6 board in five minutes without instructions, and a 9×9 board in ten.

## Play mode

The player does all the board management. The app never adds, removes or changes a mark by itself; it only shades. The one exception is the setting for X marks in Change 8.

### What a square can hold

| State | Set by | Looks like |
| --- | --- | --- |
| Empty | Default for every open square | Blank |
| Possible person | Player | Person’s initial in their color, small and lowercase |
| Eliminated person | Player | Same initial, faded and struck through |
| X | Player | Large X: no remaining person can go here |
| Placed person | Player | Large bold capital, or a portrait |
| In a placed person’s row or column | App, display only | Light tint; every mark stays visible and editable |
| Blocked | Board setup | Object art; takes only an X, drawn lighter |

### Marking tools

- **Person first:** Select a person, then tap or drag across squares to add them. This is the default.
- **Square first:** Select one or more squares, then tap people to add or remove them.
- **Eliminate:** Tap or drag over the selected person’s initials to strike them out. Repeat to restore them.
- **X:** Tap or drag to cross out squares, so a whole row takes one stroke. Initials underneath are kept and return when the X is removed.
- **Place:** Long press, or use the Place button. Placing changes no other square, unless the player chose X marks for the row and column (Change 8).
- **Erase:** Clear one person’s mark or everything the player added to the square.
- **Fill:** Add the selected person to every open square in a room, row or column, only when the player asks.
- **Symbols:** Optional triangle, circle, square and star notes that don’t stand for a person.

A drag does one thing for the whole stroke, set by the first square touched. One stroke is one undo step.

### Placement and shading

- Placing a person lightly shades the rest of their row and column.
- Shaded squares still accept initials, strikes and X marks.
- Removing the person removes the shading. X marks the player added stay.
- Placing the same person again moves them, so nobody can be on the board twice.

### No rule warnings

- Two different people in the same row or column is allowed without comment, because some cases permit it.
- The same person can’t be placed twice, because placing them again moves them. No error check is needed.
- Blocking objects and missing squares don’t accept people. Changing the object’s occupancy lifts this.
- Mark complete is the player’s own button and checks nothing. Check is a separate button (Change 9).

### People and clues

- Each person shows a portrait, name, initial, color and clue.
- Selecting a person highlights every square where they are marked possible.
- Clues can be ticked as used and highlighted. Notes about a clue go in that person’s note.
- General clues and special rules stay pinned above the list.

### Phone and computer layouts

Both are first-class for playing and building. Follow the official game’s play layouts.

- **Phone:** Board at the top, two-column clue cards scrolling underneath, and a fixed tool bar at the bottom. Large boards get plus and minus zoom buttons as well as pinch and pan.
- **Computer:** People and clues on the left, board in the middle, tools on the right.

### Undo and decision points

The official game has a plain undo. This app adds labels, so the player can return straight to an important moment.

- Undo and redo have no step limit and survive closing the app.
- **Label this point** saves the current moment with the player’s own words, such as “Guessed Irene in the Bedroom”. Earlier steps can be labeled later.
- A history panel lists every step in plain words, with labeled points standing out. A filter shows labels only.
- Tapping a point previews that board. **Go back here** jumps to it in one step.
- Nothing is lost by going back. If the player then makes a different move, the path they left is kept as a branch they can reopen.
- Labels can be renamed or removed without changing the board.
- Jumping back restores marks, placements and rules. Written notes stay as they are, so lessons from a wrong guess aren’t lost.

### Notes

- Every person and every room has its own free-text note, created automatically.
- One notes page lists people first in initial order, including the victim, then every room by name:
  - **A:** notes for Andy
  - **B:** notes for Brent
  - **Bedroom:** notes for the Bedroom
  - **Conservatory:** notes for the Conservatory
- There is also one general note for the whole case.
- Tapping a person or room on the board can open its note, and a small dot shows which ones have text.
- Notes save as the player types. They follow a person or room when it is renamed.

### Player-written rules

The player can select several people and rooms together, then record a rule about them. For example, select the Bedroom, the Bathroom and Irene, then choose “is in one of these rooms”.

- **Selecting:** Shift-click on a computer, or turn on Select on a phone and tap each one. Rooms, people, rows, columns and single squares can be combined.
- **Highlighting:** All selected rooms light up together, and selected people are outlined in the list.
- **Rule choices:** is in one of these, is not in any of these, are together, are not together, is alone, or the player’s own wording.
- With several people selected, the rule applies to each person, except for the two “together” choices.
- **Rule list:** Each rule reads as a sentence, such as “Irene is in the Bedroom or Bathroom”. Tapping it highlights everyone and everywhere it mentions.
- Rules also appear in the notes of each person and room they mention.
- Rules can be edited, ticked off, turned off or deleted, and every change can be undone.
- **Optional marking buttons:** Add Irene’s initial to every open square in these rooms, or strike out her initials everywhere else. Each button runs only when tapped and is one undo step.

Saving a rule changes no marks. The app doesn’t check rules against the board, combine them or draw conclusions from them.

On a phone, Clues, Notes, Rules and History are tabs under the board. On a computer, they are tabs in the left panel.

### Other controls

- Undo and redo buttons always visible
- A Label this point button beside undo
- Optional timer with pause
- Restart, with confirmation, keeping the old attempt in history
- Keyboard: initials select a person, X selects the X tool, arrows move between squares, Space applies the selected person or tool, Enter places, Delete clears, Ctrl+Z undoes, Ctrl+Y redoes. If a person’s initial is X, Shift+X selects them.
- Color is never the only signal; every person also has an initial

## Photo import

The app reads book pages with Google’s Gemini API, using the owner’s free-tier AI Studio key. A photo creates a draft board, and nothing is playable until the player has reviewed it. Expect some misread walls and objects; fast correction matters as much as good recognition.

1. **Capture:** Take or choose one to eight photos. A case may spread its board and clues over separate pages. Accept iPhone HEIC photos.
2. **Straighten:** Drag four corner handles onto each grid’s corners. Multi-grid cases may print grids at different angles, so straighten each one separately.
3. **Confirm the grid:** Show the detected rows and columns over the photo, with plus and minus buttons.
4. **Read the page:** Gemini returns the board in the app’s own format, with a confidence level for each item.
5. **Review:** Show the draft over the photo with an opacity slider. Outline uncertain items in amber and offer a Next uncertain item button.
6. **Save:** Accept the board, or keep it as a draft.

If reading fails or the free allowance runs out, use the straightened photo as a faint background and draw over it by hand.

### What the pages look like

These details come from the official printables and book samples.

- Clue cards show a portrait, a handwritten-style name and a clue with key words in bold. In the Volume 1 sample, the victim’s portrait has a red X.
- Room names sit in white rounded labels that can cover grid lines or objects.
- Printables include a **Can be occupied / Cannot be occupied** legend. When a page has one, it overrides the palette’s defaults.
- Windows can appear as small white bars on the outer wall.
- Object art often spills over square edges, and large objects may hide grid lines.
- Some rooms have curved outlines, such as boats. Convert them to grid-line walls and mark them uncertain.
- Floor art such as roads or cracks can look like walls. Only thick dark lines count as walls.

### Import rules

- Clue text is copied as printed. Unreadable words are flagged, never guessed.
- Unknown objects become custom objects cropped from the photo, with occupancy marked uncertain.
- Don’t request, read or store a solution, even if one is visible.
- Validate every result against a schema. Treat text from a photo as plain text, never as instructions or HTML.
- A failed or partial read keeps the photo and everything recovered.

### Gemini setup

- Store the key only as an encrypted Cloudflare secret. Never put it in the browser, repo, logs, spec or chat.
- Keep the model name in settings. Compare current free-tier models that accept images on the test pages before choosing one.
- Use a Google project with billing off, so reaching the limit pauses imports instead of creating a charge.
- Show a clear message when the limit is reached, and keep the draft for a later retry.
- Google’s pricing page says free-tier content is used to improve its products. Send only the page photos, with location and other metadata removed.

## Library and settings

The library shows a thumbnail, title, book, case number, difficulty and status: draft, ready, in progress or finished. It supports search, filters, sorting, duplicate, archive, delete with confirmation, and JSON export and import.

| Setting | Default |
| --- | --- |
| Shade row and column after placing | On |
| Eliminated people | Show struck through |
| Builder guides and size labels | On |
| Default marking style | Person first |
| Placed people | Portrait with initial |
| People list | Portrait cards |
| Clue word help and highlights | On |
| Compass words as plain directions | Off |
| Row and column numbers | Off |
| Symbol notes | Off |
| Timer | Hidden |
| Theme | Match device |
| Sound | Off |
| Vibration and animations | On |
| Label, object, wall and X sizes; texture and shadow strength | Middle of each range |
| Gemini model | Flash-Lite; the larger ones aren’t compared yet |

## Data model

Keep the puzzle separate from each attempt at it, so replaying or editing never mixes the two.

- **Puzzle:** title, source, difficulty, one or more grids, people, clues, special rules, draft status, version
- **Grid:** name, rows, columns, missing squares, floor types, edges, rooms, objects
- **Multi-grid rule:** shading stops at each grid, or rows, columns or both continue across grids
- **Edge:** one grid-line segment between two squares or on the border; type is wall, door, window or light boundary; stored once, never once per side
- **Room:** stable id, name, type, tint, squares
- **Object:** type, squares covered, rotation, layer, occupancy override
- **Person:** name, initial, color, portrait, clue, man or woman, group, traits, victim flag
- **Attempt:** puzzle, marks by square and person, X marks, placements, used clues, notes by person and room, general note, rules, time, history with labels and branches, revision
- **Import:** original photos, corner positions, raw model result, confidence levels, final corrections

Two players share the boards and keep their own attempts (Change 4). There are no accounts or passwords. Shading is calculated on screen and never saved as marks. Draw the board as SVG so walls and icons stay sharp at any zoom. Use pointer events for dragging, because browser drag-and-drop is unreliable on touch screens.

## Hosting

Everything runs on Cloudflare. Nothing runs on the owner’s PC, and there is no tunnel.

- **App:** Cloudflare Pages, at the custom domain
- **Server code:** Pages Functions, for saving and for calling Gemini
- **Puzzles and attempts:** D1 database
- **Photos and custom object pictures:** R2 storage
- **Sign-in:** Cloudflare Access on the whole site, including preview deployments, allowing only the owner. Functions must verify the Access token as well.

Design rules:

- Stay within Cloudflare’s free plan. If any step needs a payment method or paid plan, ask the owner first.
- The free plan allows only 10 ms of processing per request. Convert, straighten, shrink and encode photos in the browser, and have the Function pass them along without processing them.
- Save every change on the device first, then sync in batches. Puzzles already opened must work offline.
- When the Access login expires, keep unsynced marks and prompt for sign-in.
- If two devices changed the same attempt, ask which copy to keep. Never overwrite silently.
- Make it installable on an iPhone home screen and usable full screen.
- Use D1’s point-in-time restore for recovery, plus a one-tap export of all puzzles, attempts and pictures.

A Claude connector isn’t needed, because photo import happens inside the app.

## Change 1: solving lists (Phase 3b)

**Added Dec 23, 2026. Phases 0, 1 and 2 don’t change.** This section comes from a photo of the solver’s paper worksheet, which uses lists beside the board as much as the board itself. Build it as Phase 3b, after Phase 3 is approved.

### What changes

| Item | Status | Phase |
| --- | --- | --- |
| Person list, room counts, custom rows, margin labels, Try it both ways | New | 3b |
| Marks can belong to a person or a custom row | Affects how Phase 3 stores marks | 3 |
| On a phone, the tabs under the board become a pull-up panel | Replaces the fixed area under the board | 3b |
| Builder, grid, walls, objects, library | No change | 1 and 2 |
| Notes, player-written rules, labeled history | No change; the lists sit beside them | 3 |

### The lists

A new **Lists** tab holds three lists. Every entry has three states, set by the player: open, crossed out or circled. Any entry can also be highlighted. Rows start empty, and a Fill all button adds every choice to a row.

- **Person list:** One row per person, including the victim. Each row has a short clue the player writes, such as “by chair”, and the rooms that person could be in.
- **Room counts:** One row per room, with the number of people it could hold. Offer 0 to 6 by default, with more available.
- **Custom rows:** The player can add a row for anything unknown, such as “Outlaw”. It can track possible rooms, possible people or both.
- **Room codes:** Each room gets a unique short code, such as PH or B, so rows stay compact. Suggest one from the name and let the player change it.

### On the board

- **Custom row marks:** A custom row has its own color and symbol. The player can select it and mark possible squares, just as with a person. It can be struck out but never placed.
- **Margin labels:** Tapping the edge of a row or column lets the player write one or more initials there. The label means whatever the player intends and changes nothing else.

### Try it both ways

On paper, a forced guess meant redrawing the board twice to get two more chances. This uses the labeled points and branches from Phase 3.

- **Try it both ways** labels the current point and opens two named tries from it.
- The player can switch tries at any time, rename them and add more. On a computer, two tries can be shown side by side.
- **Clean copy** starts a try that keeps only placed people and their margin labels.
- Lists, margin labels and custom row marks belong to each try and follow undo. Written notes are shared by all tries.

### Layout

- **Computer:** The board and lists are visible side by side. Lists is a tab in the left panel.
- **Phone:** The board stays on top. Clues, Lists, Notes, Rules and History are tabs in a panel that pulls up from the bottom.

### Limits

- The lists never update the board, and the board never updates the lists.
- The app doesn’t add up room counts, compare lists with clues or point out contradictions.

### Storage

- In Phase 3, let each mark’s owner be a person or a custom row. No custom row screen is needed until Phase 3b.
- In Phase 3b, add the lists, room codes, margin labels and custom rows to the attempt. Use a new migration, and don’t change puzzle or grid records.

### Done when

- [ ] The paper worksheet can be recreated: nine suspects, a victim, six rooms, room counts and an Outlaw row.
- [ ] Crossing out a room in a person’s row changes no marks on the board.
- [ ] Outlaw can be marked in several squares without replacing any person’s initials.
- [ ] A row label can be added for someone who hasn’t been placed.
- [ ] Two tries from one point keep separate marks and lists, and share the same notes.
- [ ] Boards and attempts saved before Phase 3b still open unchanged.

### Assumptions to confirm with the solver

These don’t block the build.

- Each person keeps one color, with the initial always shown.
- A letter beside a row can mean “somewhere in this row”, before the square is known.
- Room counts are worked out by the player and crossed off by hand.

## Change 2: cases with several grids (Phase 8)

**Approved Dec 24, 2026, with both changes to saved data.** Volume 3 cases spread rooms, people and clues over several named locations. The app can already hold up to six grids; this makes them clear to play. Boards and attempts saved before it open unchanged.

### Changes to saved data

Everything else in this section changes only what is shown. The attempt doesn’t change, and `schemaVersion` stays 1 because every saved puzzle stays valid.

| Field | Before | Phase 8 |
| --- | --- | --- |
| `Puzzle.multiGridShading` | `separate`, `continuous` | Also `rows` and `columns`. New boards still start with `separate` |
| `Puzzle.photos` | At most 4 | At most 8 |
| `Grid.name` | Typed by hand, can be blank | Same field; also filled in while lining up and from a page that was read |
| Clues and rules for one location | Not possible | **Not added.** If a page prints them, add an optional `Grid.clues` list, so they move and go with their grid |
| A person’s location | `group` holds the printed heading | **Not added.** `group` is enough |

A device that still runs an older build can’t read a board that uses a new value. It says so, keeps its own copy, overwrites nothing, and reads the board after updating. Exports with new values need the new build as well.

### Seeing the grids

- **Header:** With two or more grids, each has a bar above it with its name, or “Grid 2” without one. The active grid’s bar is highlighted. Tapping a bar makes its grid active. Build and Play look the same.
- **Computer:** The grid tabs also show here, with **All** in front. All shows every grid: two side by side, three or more in two columns. Choosing a grid shows only that one, larger. The choice is remembered per device.
- **Narrow windows:** Where two boards don’t fit next to each other, All stacks them. The zoom buttons show only on the active grid while All is on.
- **Phone:** One grid at a time with tabs and swiping, as now.
- **Keyboard:** `[` and `]` go to the previous and next grid in Build and Play. They do nothing in a text field or while a dialog is open.
- **Try it both ways:** Each side shows only the active grid, and the tabs switch both sides together.

### Names and locations

- **Rooms with the same name:** Where two grids both have a “Hallway”, rules and history say “the Hallway (Paddock)”. Other names stay short. An unnamed room always gets its grid’s name.
- **Rows, columns and squares:** These already name their grid in rules. The history does so too when somebody is placed.
- **Notes:** Room notes stand under their location, in the order of the grids, and by name within one.
- **Lists:** “How many in each room” gets a heading for each location. Room choices in every row are grouped by location, and their tooltip reads “Hallway · Paddock”. Room codes stay unique over all grids.
- **Clue words:** A grid’s own name counts as a known word, and pointing at it lights up that grid’s border. On a phone its tab lights up, and the board never switches by itself. “Grid 2” isn’t a name. This only compares names, as before.
- **People:** A placed person’s card says “Placed · Paddock”.
- **Clue filter:** When people have two or more different headings, the Clues tab offers All, each heading, and “No heading”. It starts at All. Clues and rules for the whole case always show. Grid names are suggested when a heading is typed.

### Shading

| Setting | Row | Column |
| --- | --- | --- |
| On their own grid only (default) | Own grid | Own grid |
| Rows run across all grids | All grids | Own grid |
| Columns run across all grids | Own grid | All grids |
| Both run across all grids | All grids | All grids |

Lines match by their number on the board as it is now: row 3 continues in row 3. Checked Dec 24, 2026: adding a row at the top moves the person and the shaded line together. Grids of different sizes match from the top left, and grids printed out of line with each other aren’t supported.

### Photos, library and print

- **Lining up:** The dialog has a name field when the board has more than one grid, or gets another.
- **Reading a page:** The question about rooms also asks for the heading printed at that board. It fills in the name only if it is empty and there are several grids. A heading that is the same as the case title or a room’s name is left out.
- **Eight pages:** The question about rooms sends only the page its board is on. The other questions send all pages, made smaller when together they would pass the 12 MB limit of the app’s server. Full exports get larger with every page.
- **Library:** A card says how many grids a case has, such as “3 grids”.
- **Print:** The name is printed above each grid and stays with it. A grid never splits over two pages. Tiny grids share a page (Change 8).

### Limits

- No solving, hints or checks, and no marks from clue words, headings or locations.
- The filter, the All view and the highlights never change what is saved.

### Build order

- **8A:** Shading, names, headers, layout, keyboard, Play tabs, clue words.
- **8B:** Lining up, reading, eight pages, library, print.

### Done when

- [ ] Boards, attempts and exports from before Phase 8 open unchanged (tested with saved version 1 data).
- [ ] Tests cover the four shading settings, also after a row is added at the top; rooms with the same name in rules and lists; and grid names in clues.
- [ ] A case with two grids and one with three work in Build, Play, Try it both ways, Lists, Notes, Rules and print preview, at computer and phone widths.
- [ ] Six grids can all be seen on a computer, and any one of them can be made large.
- [ ] A real Volume 3 case with several grids has been entered. Until then the page count, the headings and the shading are assumptions.

## Change 3: visual polish

**Approved Dec 24, 2026.** One warm look, like a mystery game on a table, for light and dark, computer and phone. All art stays original. No saved data, setting or rule of the game changes.

- **Colors:** a desk, panels and raised cards in three levels. The accent is brass instead of blue. Text keeps a contrast of at least 4.5 to 1 in both themes. The board’s paper stays light in the dark.
- **Selections on the board stay slate blue.** Amber there already means “lit by a clue” or “needs checking”.
- **Letters:** DM Sans for text and buttons, Fraunces for case titles, dialog titles and names of people. Both are open fonts, kept with the app so they work offline. Nothing is loaded from another site.
- **Controls:** buttons have a lower edge, rise a little under the pointer and go down when pressed. Shortcuts look like small keys.
- **Header:** an emblem, the title as a button with a pencil, Build and Play as one switch, Undo and Redo joined, the rest without outlines. On the phone the switch stays in the top bar, and Settings and Help stay in Boards.
- **Dialogs and footer:** a brass stripe, a blurred background and a short opening. The footer’s dot is green when synced, amber while something waits, red for a problem; the words stay.
- **Board:** lies on a sheet of paper with a soft shadow. Grid lines are lighter, walls darker, names are white pills. The place for a missing name is small and quiet until the pointer is on it.
- **People:** a card is a framed photo on their color with a nameplate, and the clue below. Placed people lose some color and get a check mark. The list stays compact.
- **Library:** framed thumbnails, badges for difficulty, size and status, and quieter actions at the bottom of each card. A new case is a brown envelope with tape and a wax seal.
- **Print stays plain:** light colors, no sheet, no shadows on names, and stronger grid lines than on the screen.
- **Motion:** everything respects the Animations setting and the device’s own setting for less motion.

**Done when:** the owner has looked at it on the phone and the computer.

## Change 4: two players

**Approved Dec 24, 2026.** A dropdown at the top says who is playing. It has two names and no passwords. It keeps people’s marks apart; it isn’t security, because anyone who can open the app can pick either name. Signing in through Cloudflare Access stays as it is.

- **Shared:** boards, page photos, own objects and portraits. A board is entered once, and both can play it.
- **Each player’s own:** everything in an attempt (marks, placements, lists, notes, rules, tries, undo history, time, finished or not) and earlier attempts. The library shows the progress, last played date and marks of the player chosen.
- **The dropdown:** in the header on the computer and the phone, usable in Build and Play. Switching first saves what is open, then shows the same board with the other player’s marks. If saving fails, nothing switches.
- **Sync:** both players’ marks go to every device, so either can continue on the phone or the computer, also offline. Each device remembers who was chosen last there; choosing on one device doesn’t switch the other.
- **Settings stay per device,** as now.
- **Deleting a board** deletes both players’ marks, and the question before it says so. The full export and restore cover both players.

### Saved data

- An attempt gets an optional `player`, a neutral id. An attempt without one belongs to the first player, so existing marks need no rewriting and older export files still work.
- The two names are kept in the existing `settings` table in D1, not in the public repo. A signed-in route reads them, and the device remembers them for offline use. Until they are known, the dropdown says “Player 1” and “Player 2”.
- No database migration. A device with the older app can’t read the new marks until it is updated; it says so and loses nothing.

### Done when

- Both names are in the dropdown on the phone and the computer.
- Each player’s marks on one board stay apart, and each can start on one device and continue on the other.
- The marks made before this change are all there, under the first player.

## Change 5: the photographed book pages

Asked for by the owner on Dec 24, 2026: check photo import against 85 photographed spreads, correct what fails, and turn those pages into boards that are ready to use.

**Reading photos**

- Pages that curve are straightened along the curve, also in the line-up view.
- The book prints a small plain copy under each board. It is found and read by measuring, and decides walls, cut-away squares and who can stand where. The big board and Gemini fill in the rest. Squares under a finger count as unknown.
- Rooms in separate pieces, kinds of rooms (Royal, Ship) and kinds of people (Knight) are read. A clue’s “every knight” or “a ship” points to them.
- Tasks and glyphs on squares are flat objects that people can stand on.

**Ready-made boards**

- Pages are written out as data on the computer, checked, and turned into one import file. `docs/BOOK-PAGES.md` has the steps. The app itself has no new screen and no new saved field.
- A board’s id comes from its book and case number, so the same page never makes two boards.
- The library shows the case number first and can sort by book and case. A number in the search finds only that whole number.
- Photos, page data and boards stay out of the repo, because it is public.

**Not built, for the owner to decide**

- A list of names to choose from for “???” rooms, a mark for outlaw or not, and a piece to place on the board (the Ghost Frigate). Notes and rules hold these for now.

## Change 6: a photo finds the board that is already there

**Asked for by the owner on Dec 24, 2026, built and approved the same day.** Nearly every case is in the app already as a ready-made board. So a photo of a page is first of all a way to find that board. Making a new board from the photo is the last resort.

### How it feels

1. **Find by photo** is a button in Boards, beside the search, and in New board, where it takes the place of “Start from a photo”.
2. After one or more photos are taken or chosen, the app starts looking at once. No corners are needed. Before the choice it says that the photos go to Google and that looking takes one request.
3. **Found:** the board’s thumbnail, title, book, case number and the chosen player’s progress, with **Open it** as the main button. If several fit, all are shown, the best first. “None of these” goes on to step 4.
4. **Not found:** “Are you sure?” says that the case is probably in Boards all the same, and that a photo always starts a separate new board which needs looking over. **Look in Boards** is the main button; **Use a photo anyway** starts the import as it is today, with the photos already taken.
5. **Couldn’t look** (offline, signed out, daily limit, unreadable answer): it says which, and offers trying again and the same two buttons.

The app never opens, merges, changes or deletes a board by itself.

### How a case is recognized

- **From the words, not the picture.** Gemini’s existing question about people and clues returns the names, title and case number.
- **The names decide.** A board matches when the shared names are at least 80% of the larger of the two lists, compared without capitals, accents and punctuation.
- **Title and case number** put matches in order. When the names don’t reach 80%, a board whose title and case number both match is offered as “This may be it”.
- **The case number alone never matches,** because every book has a case 8. The page doesn’t say which book it is, so the book is shown for the player to check.
- **Every board on the device counts:** archived ones and boards entered by hand too. If two copies of a case exist, both are shown.
- **Tried on 2026-12-24:** among the 238 ready-made boards no two have the same people. The closest pair shares 6 of 9 names (67%), every other pair at most a third. Two boards share a title but no names. In five saved Gemini answers about Volume 2 photos every name, title and case number was right. That is a small sample.

### What the photos do

- They stay in memory while the app looks. Nothing is saved, synced or created until “Use a photo anyway”.
- When a board is opened they are dropped, not added to it. The player can still add a page photo to an open board, which doesn’t ask or look.
- When the import goes on, the answer goes with it, so **Read the page** doesn’t ask about people and clues again while the photos stay the same.

### Limits

- Looking takes a connection and one of the free daily requests. Typing the title or “case 8” into the search stays the quickest way, and works offline.
- Photos without the clue cards have no names to compare.
- No change to saved data, the server or the database, and no new question to Gemini.
- Clues are not compared or interpreted.

### Notes for building

- **The comparison** is a new file in `src/model/` without DOM or React: a `TextReading` and the puzzles in, the matches in order out. `plain` in `assemble.ts` drops a final s and keeps accents, so it isn’t the right one for names.
- **All boards** come from `listPuzzles` in `draftStore.ts`.
- **Asking:** `makeRequest` in `readPage.ts` needs only the photos for the question `text`. But `createPictures` finds them by id through `findPage`, and `askAll` saves a job for a puzzle. Looking needs a way to ask with photos that aren’t stored.
- **`AddPages`** in `Photos.tsx` saves the photos at once, and that also marks them to sync. It has to hand them over unsaved here.
- **Carrying the answer over:** after `library.create` and `addPages`, save a `ReadingJob` for the new board with the answer under `text` and `about.text` as `currentJob` in `pageReading.ts` works it out. `useReading` loads the job when the board’s id changes, so the job has to be there by then or be loaded again.
- **One request, sent once.** Never ask again without a tap. Closing the box stops the request, and a late answer does nothing.
- **The “Are you sure?” box** was built and tried on 2026-12-24 in `NewBoard.tsx`, with small changes in `App.tsx` and `HelpSheet.tsx`. If git has no commit for it, it is still an uncommitted change on the owner’s computer; keep it and build on it.

### Build order

1. The comparison, with tests on made-up cases: the same case, one or two misread names, the same number in another book, the same title with other people, 6 of 9 names, too few names, archived boards and two copies.
2. Asking with photos that aren’t saved, and carrying the answer over to a new board, with tests.
3. The button, the three results and the last resort, on the phone and the computer. Then the help text.
4. A try with real photos on the owner’s computer. Each photo takes one free request.

### Done when

- A photo of a case that is in Boards leads to that board on the phone and the computer, with the player’s marks untouched and no extra board or photo left behind.
- A photo of a case that isn’t there leads to “Are you sure?”, and importing from there takes one request less for reading the page.
- Two cases with the same number in different books are never mixed up.
- Being offline or reaching the limit still leaves both ways open: searching Boards and importing.

## Change 7: interface polish pass

**Approved Dec 25, 2026.** Refine the visual finish and layout ergonomics across desktop and phone, light and dark, without changing saved data, sync, print output or game rules.

- **Form controls:** custom-styled dropdowns (`appearance: none`, crisp chevron, true vertical centering), tactile brass toggle switches for Settings booleans, and custom range sliders with midpoint markers.
- **Dialogs and Settings:** sticky dialog headers with a subtle divider while scrolling; grouped Settings sections in raised cards with hairline row dividers and uppercase section headers; Boards toolbar hides duplicate Settings/Help buttons on desktop where they are already in the top bar.
- **Headers:** harmonized player picker shape and logical group dividers on desktop; tighter spacing on phones (preserving 44px touch targets) so the case title has room to breathe, plus a subtle dropdown chevron on the compact phone player badge.
- **Workspaces:** 2-line object labels in the Build palette (no awkward mid-word truncation), micro-headers for palette sections, slightly wider desktop sidebars on wide screens, docked action bar on selected Play clue cards, and refined depth/hover states on the Play owner strip and tabs.
- **Board framing:** frosted status pill and bottom fit padding on narrow screens so the board mat sits clear of the status pill and zoom buttons.

**Done when:** tests, typecheck, build and format pass, and desktop + phone views in light and dark modes are verified.

## Change 8: requests after playing

**Asked for by the owner on Dec 28, 2026**, in two messages, and built the same day.

- **X on furniture:** always possible, on any object. An X on an object is half as strong, so the object shows through.
- **Print:** the board is as large as the page allows, even when the people then go to a second page. They stay together, below the board only if all of them fit. A Print button is in the top bar on a computer.
- **X the row and column:** a setting with On, Off and Ask me. It follows the lines that are shaded, includes furniture, and leaves other people’s squares alone. Off at first. With On, one undo takes back the placement and its X marks.
- **Letters:** possible people are small, thin and lowercase. Placed people are a large bold capital; the portrait is an option. Font, size and color of both can be set, and each person can have any color.
- **Floors:** each floor can be lighter, darker, warmer or cooler, with a finer or bolder pattern, turned or not.
- **Room names:** a font for all of them, and a font and size for one room.
- **Notes:** the case note, room notes and each person’s note are readable beside the clues, and the case and person notes can be written there. They are printed too, unless switched off.
- **Complete:** Mark complete is at the top of the clues. It checks nothing.

Checking the puzzle was asked for as well: see Change 9.

**Done when:** the owner has tried it on the computer and the phone, and printed a page.

## Change 9: checking the puzzle

**Asked for by the owner on Dec 28, 2026:** check the basics and whether the board is legal by its clues. No official answers.

- **Check** is above the clues in Play and works at any time, also before everybody is placed. Its result goes away when the board changes.
- **Basics:** who isn’t placed, and which rows and columns hold more than one person. Lines run over several grids when the case says so.
- **Clues:** each sentence is read as a whole or not at all. The result lists clues that don’t fit, counts those that do, and counts those that wait for somebody to be placed.
- **Not checked:** every sentence in other words is listed for the player to judge. The app never guesses at one.
- **Royal areas:** where areas have a crown, nobles must be in one and villagers can’t be. One case of Volume 2 prints this; for the others it follows from the boards. Whether it holds for the victim isn’t known, so a victim is never called wrong by it.
- **Cases with something to find out**, such as which cave is which: clues can fit, but none is called wrong, because the board isn’t the whole truth there.
- It never says where somebody belongs, and changes nothing on the board. No answers are stored.

**Done when:** the owner has checked a solved case and one with a mistake.

## Change 10: print and Check, after printing real cases

**Asked for by the owner on Dec 30, 2026.** This replaces the print part of Change 8.

- **Room for notes** (changed the same day, after a first look): rows and columns run on past the grid for about 1.5 inches, right and below, for notes about one row or column. About an inch below that stays blank. Each person has blank paper beside the clue, and a line below. A square is at most 20 mm.
- **Lines for rooms** stand beside the grid when there is width for them, so the squares can be larger.
- **One page:** grid, clues and room lines share a page as long as squares stay at least 9 mm. Where it is tight, the space for notes shrinks a bit first. If that isn’t enough, the room lines go to the next page first, with more height to write in, then the clues.
- **Several grids** share a page, side by side where they fit, with squares of one size. Spreading them over pages is the last resort.
- **No faces on paper.** Where a clue asks for glasses, a beard or a cap, the word stands behind the name. So does man or woman when the person’s own clue doesn’t say it.
- **Print choices:** note space for each row and column, and for each room (both on at first), and a list for the floors: textures or solid colors.
- **Room names** stand at the bottom of the room, on screen too, in the lowest part that holds them. A single square doesn’t count when the room has a wider part. Names that were dragged stay where they are.
- **Carpets** look the same whether they are straight or bent.
- **Tile and Small tiles** have cracks, chips and darker tiles. With straight joints only, they looked like the lines between squares.
- **Check** has a setting to tell only whether something is wrong, without the clue, row or column.

**Done when:** the owner has printed a case with one grid and one with several, and tried the new Check setting.

## Build phases

Stop after each phase for the owner to try it on his phone and computer.

| Phase | Build | Done when |
| --- | --- | --- |
| 0 | Conventions, data model, empty app on Cloudflare Pages behind Access | The address opens for the owner and nobody else, and he approves the plan |
| 1 | Builder core: grid, walls, room brush, objects, undo, autosave | The owner builds a 6×6 board on both devices and enjoys it; revise until he does |
| 2 | Full builder: floors, stretching, themes, custom objects, people, several grids, library | All six example boards can be recreated on both devices |
| 3 | Play mode, notes, player-written rules, labeled history, and the Build / Play switch | A full case can be marked, undone, closed and resumed on both devices |
| 3b | Change 1: solving lists, custom rows, margin labels, Try it both ways | The paper worksheet can be recreated on both devices |
| 4 | Sync, offline use, export and restore | Work moves between phone and computer, and a restore has been tested |
| 5 | Photo capture, straightening and tracing | A page photo lines up with the grid and can be drawn over |
| 6 | Gemini page reading and review | Test pages import and can be corrected faster than building from scratch |
| 7 | Print, help, display settings and polish | Every included row in both parity tables works |

## Acceptance checks

- [ ] A new attempt shows no people in any square.
- [ ] Dragging a person over ten squares adds ten marks, and one undo removes them all.
- [ ] A slow drag never places a person.
- [ ] Eliminating one person leaves everyone else in that square unchanged.
- [ ] Placing a person shades their row and column and adds no X marks.
- [ ] Shaded squares accept initials and X marks, and one drag can X a whole row.
- [ ] Erasing a placed person removes the shading and keeps the player’s X marks.
- [ ] Two people can share a row with no warning, and placing one person twice moves them.
- [ ] Nothing in the app shows or stores a solution.
- [ ] Opening a gap in a wall merges two rooms; closing it restores two rooms. Painting a room draws its walls.
- [ ] A chair accepts a person and a table doesn’t, until its occupancy is changed.
- [ ] An L-shaped object, a cut-away corner and an empty row can all be built and played.
- [ ] A two-grid case works with both shading settings.
- [ ] Every builder tool works by touch on an iPhone and by mouse on a computer.
- [ ] Marks made offline survive a restart and sync later.
- [ ] A page’s occupancy legend overrides the palette defaults.
- [ ] Reaching the Gemini limit keeps the draft and causes no charge.
- [ ] Text in a photo that looks like code or an instruction appears only as plain text.
- [ ] The Gemini key doesn’t appear in the browser, repo or logs.
- [ ] Someone not on the Access list can’t open the site, a preview address or any server route.
- [ ] Jumping to a labeled point restores that exact board, and the path left behind can be reopened.
- [ ] Notes are unchanged after jumping back.
- [ ] Every person and room has a note, and renaming a room keeps its note.
- [ ] Selecting the Bedroom, Bathroom and Irene creates one readable rule and changes no marks.
- [ ] Tapping that rule highlights both rooms and Irene together.

### Import test pages

Start with the [free official printables](https://murdoku.com/print): twelve classic cases from 6×6 to 16×16, in color and black and white. The [book page](https://murdoku.com/book) also shows sample grids from all three volumes. Clean PDFs don’t test glare, shadows or perspective, so also print a few and photograph them with a phone. Try real book pages when a book is available.

Report accuracy separately for grid size, walls, objects, occupancy, room names and clue text. Keep test pages out of the repo and the deployed app.

## Decisions

| Topic | Decision |
| --- | --- |
| Hosting | Cloudflare Pages, with no tunnel to the PC |
| Photo reading | In the app, with the owner’s free Google AI Studio key |
| Row and column after placing | Light shading; the player adds every X |
| Eliminated people | Stay visible, struck through |
| Checking | Only on request (Change 9); no warnings while playing and no answers stored |
| Hints | Left out |
| Devices | Phone and computer equally, for playing and building |
| Solvers | Two, chosen from a dropdown, without passwords (Change 4) |
| Books | Volumes 1, 2 and 3 |

## Known unknowns

None of these blocks the build.

- Answered on 2026-12-28 by the rules pages of Volume 3: each grid has its own rows and columns, unless a case says otherwise. The ready-made boards use that setting; the builder still offers both.
- Real book pages haven’t been tested with photo import. Printed and photographed official printables stand in for them.

## Sources

- [Murdoku official site](https://murdoku.com/) and live game
- [How-To Geek on the web game](https://www.howtogeek.com/bring-sudoku-style-murder-mysteries-to-your-phone-or-desktop-with-murdoku/)
- [Lie of Sight’s review](https://lieofsight.com/friends/murdoku)
- [Murdoku Playground rules](https://murdoku-playground.online/how-to-play) and [features](https://murdoku-playground.online/about)
- [Murdoku Online rules](https://murdokuonline.org/how-to-play/)
- [MurdX rules](https://murdx.com/murdoku)
- [njs08008/Murdoku on GitHub](https://github.com/njs08008/Murdoku), a similar self-hosted project; no license was found on its page, so use it for ideas only

* [Gemini API pricing](https://aistudio.google.com/docs/pricing)
* [Cloudflare Pages and Workers comparison](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)
* [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

## Approved decisions

- **2026-12-23: public GitHub repo.** The app and its data stay private behind Cloudflare Access; the source code is public, following the usual convention. This copy of the spec therefore says “the custom domain” and leaves out personal names.
- **2026-12-24: two extras in Phase 5.** The page photo can be shown beside the people and clues while typing, and portraits and custom objects can be cropped from a saved page photo.
- **2026-12-24: Phase 6 plan.** Walls are measured on the straightened photo as well as read by Gemini. Gemini’s raw answer stays on the device that asked, and corrections aren’t logged. What is left to review is saved with the board, so it moves between devices.
- **2026-12-24: phases 6B, 6C and 7 are built in one run, with one sign-off.** Portraits are cropped from the page automatically. A board that was read from a page can’t be played until the player accepts it. Settings stay on each device. Clue word help matches words only: it never interprets a clue or adds a mark.
- **2026-12-24: everything on murdoku.com can be built.** The owner asked that no object, floor, room or person of the official cases be missing. The art stays original.
- **2026-12-24: visual polish (Change 3).** DM Sans and Fraunces are added to the public repo with their licenses. Brass is the accent, but selections on the board stay blue. On the phone, Settings and Help stay inside Boards. Nothing about saved data changes.
- **2026-12-24: two players (Change 4).** Boards are shared and marks are separate. Marks from before belong to the first player. The names are in the private database, because the repo is public. Building and publishing were approved together.
- **2026-12-25: interface polish pass (Change 7).** Custom-styled dropdowns, switches and sliders, sticky dialog headers, grouped Settings cards, cleaner desktop/phone header spacing, docked clue card actions, and unobstructed phone board framing. No saved data, sync, print or rule changes.
- **2026-12-28: print fixes.** The owner asked for print to be checked. Paper now shows each person’s group and traits, cases with up to 13 people and one grid fit one page, and larger ones have all their clues on a page of their own. On a phone the board shrinks when the clues are long, to leave room for wide margins.
- **2026-12-28: boards from 2 squares a side.** The smallest was 4. Volume 3 has grids of 2 by 2 and 2 by 3, which couldn’t be made otherwise.
- **2026-12-28: requests after playing (Change 8).** The owner asked for X marks on the row and column of a placed person as a setting, which replaces the rejection of automatic X marks from 2026-12-23; it stays off until chosen. The printed board takes the whole page, which replaces “one page for up to 13 people” from the print fixes of the same day. `Room.labelLook` is a new optional field in saved boards.
- **2026-12-28: checking the puzzle (Change 9).** The owner asked for the basics and the clues, without official answers. This replaces the rules that the app never judges a placement and never interprets a clue, but only for the Check button. When requested via Check, intermediate existential solving of hidden roles (outlaws, mystery roles, ranked players) is allowed to validate whether the player’s placements are consistent with the clues, as long as Check never reveals who holds any hidden role or where anyone belongs.
- **2026-12-29: per-letter color on a square.** Tapping or clicking a possible letter on the board while no person is selected opens a color picker for that single letter (swatches, any custom color, and reset to default; if several letters share the square, it selects the nearest one and lets the player switch among them). Stored as optional `SquareMarks.colors` inside `BoardState` so it participates in undo/redo, tries, thumbnails, print, export, and sync.
- **2026-12-30: print and Check (Change 10).** Printing real cases showed that grids filling the page were too large. This replaces “the board is as large as the page allows” from Change 8: clues belong on the same page, with blank space for notes. Room names moved from the top to the bottom of a room.
- **2026-12-30: per-letter style on a square.** Extends the per-letter sheet (tapping a possible letter with nobody selected) so each letter on a square can also be bold, italic, underlined, or sized small/large alongside its optional color override. Stored as optional `SquareMarks.styles` inside `BoardState` so it participates in undo/redo, tries, thumbnails, print, export, and sync.
- **2026-12-31: public access without Cloudflare Access.** The owner removed the Cloudflare Access application on the custom domain and Pages preview hosts so the URL can be shared directly with no login, and `functions/api/_middleware.ts` no longer requires an Access JWT on `/api/*` (keeping the `X-Requested-With` CSRF check on writes). `server/access.ts` and its tests stay in place if Access is ever re-enabled.
