# The picked look

Picked by the owner on 15 Nov 2026, from a sheet of three directions.

## What was picked

Direction B, "Night studio".

- The graph fills the screen. Rounded panels float over it.
- Depth comes from tone, layered soft shadows and light, not from borders.
- One accent colour, violet. It marks the traced ownership chain and the mic, nothing else.
- Light is the default theme. Dark is the demo theme. Both are complete.

## What was borrowed from the other directions

- From direction C: the range caveat. Under an ownership range we say it is a range from the filed bands, not an
  exact figure.
- From direction C: the quiet refusal. When the data cannot answer, the reply is set in the normal body font at the normal
  answer size (owner ruling RV24 dropped the serif), in muted text on a calm chip, so a refusal reads differently from an answer without using red.
- From direction A: the band label beside each traced link on the graph.

## Choices made with the pick

- Corners are rounded, 10 to 12 px on cards and popups, to match the landing hero. No pill-shaped panels.
- The logo is the split lockup, one file for light and one for dark. The header shows the lockup alone, with a small
  "powered by Relate" under it. The full line "VEIL, powered by Relate" is the link's accessible name and the page title,
  from the first paint.
- Until the brand switch lands: the V is the chat mascot only. It is not the logo.
- Superseded (D-59, the brand switch is on): the two bullets above (header, chat mascot) are history. The header holds the VEIL lockup (D-62: the Relate credit has since left it), and Archie is the chat persona.
- On a small laptop the Cypher folds behind "Show Cypher", and the company card stays on the first screen.
- Nationality sits on the person row in the cards, not on graph labels.
- The daily count ("N of 50 today") sits small by the input on every answer.
- Faint context edges stay. A high-contrast switch makes them stronger for anyone who needs it.
- A pulse of light travels along the traced chain when an answer arrives, and the nodes light up in order. It
  echoes once and then holds. With reduced motion the chain appears in its final state.
- Answer cards build themselves: parts arrive in order, numbers count up, chains draw. With reduced motion they appear
  complete.
- The ask box is a raised field with real depth. Its outline and focus ring stay visible at 3 to 1 or better.
- The light theme's halo on the chain uses the darker violet with a wider stroke, because the sheet's light glow read
  as weak.

## Why

- It read as the most product-like direction and the strongest first look, most of all in dark.
- It shares its colours with the landing hero, so the site and the app look like one product.
- Every text pair is 4.5 to 1 or better in both themes, and again with the high-contrast switch on. The lowest is
  4.68 to 1.

## Credit and marks

- The footer carries the credit: the Relate logo alone (owner #667, no "powered by" words), named "Relate by Neo4j", linking to relatedb.ai.
- Until the brand switch lands, no Relate or Neo4j logo or mascot is used. A logo slot exists and stays empty until written permission arrives.
- Superseded (D-59): the Relate logo and Archie ship in every build, with the organiser's permission.

## Fonts

All self-hosted, all under the SIL Open Font Licence 1.1, each with its licence text beside the file. Figtree for all
interface and chat text, Bricolage Grotesque for headings, JetBrains Mono for Cypher and code only. The chat input is round 2 option 2, neumorphic (the owner's pick); its tokens are the `--input-*` set and the losing options are deleted.

## Where the look lives

`tokens.css` (colour, radius, spacing, elevation, light, the input options), `typography.css` (fonts and sizes), `motion.css` (durations, easing,
reduced motion, the alive-motion tokens). A later change of look is a change to these files. `header.css` styles the
shell's brand bar and footer credit, and `ask.css` the ask box field, from the same tokens.
