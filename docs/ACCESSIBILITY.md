# Accessibility

The target is WCAG 2.2 level AA. Colour contrast is checked by tests that read the real CSS tokens, in light and dark, and again with high contrast on. A change that lowers a ratio fails the build.

## What the app meets

- Text contrast of 4.5 to 1 or more: chat text, the placeholder in the input field, notices, chips, labels and the allowance line, including the line at the daily cap.
- Icon and control contrast of 3 to 1 or more: the mic icon, the send icon, the empty-send icon, the listening ring and the failure notice edge.
- A visible focus ring on every control. It is 2 px wide, at least 3 to 1 against the panel, the field, the strip and the page ground.
- Forced colours (Windows high contrast): the field and the buttons get real system-colour edges, the focus ring uses the system highlight colour, and disabled parts use the system grey.
- The OS preference `prefers-contrast: more` restores a 1 px edge on the field and the buttons with at least 3 to 1 contrast.
- Target size: the mic and send knobs are 36 px, above the WCAG 2.2 AA minimum of 24 px (SC 2.5.8). A test checks it.
- Reduced motion: the listening ring stays on and steady. Only opacity and transform ever animate.

## Accepted design choice

**The chat input field has no colour edge at rest.**

At rest the field sits on the panel with no plate behind it, as the hero's ask box sits on the page (RV25). Its edge is carried by shadow only: soft shadows draw it. By colour, the field is a pale fill on the panel, well under 3 to 1. WCAG 1.4.11 (non-text contrast) asks for 3 to 1 on the edge of a control.

The project owner chose this on 15 November 2026 for the look. It is a design choice, not an oversight, and it is the one place where the app does not meet the criterion by default. Everything else above stays gated at AA.

What still identifies the field at rest:

- The placeholder text, which is 4.5 to 1 or more.
- The mic and send buttons beside it, whose icons are 3 to 1 or more.
- The shadows themselves, which show the field as raised.
- The focus ring, which appears on focus and is 3 to 1 or more.

How to get a 1 px edge on the field and the buttons:

- Set your system to prefer more contrast (`prefers-contrast: more`).
- Use forced colours.

With more contrast, `--input-border-more` is 3 to 1 or more against the strip in light and dark. Forced colours use system edges.

This entry is pinned by the test `OWNER-ACCEPTED design choice` in `web/src/chat/chatCss.test.ts`. That test asserts the 1.00 ratio, asserts the opt-in edge still clears 3 to 1, and fails if this section is removed. If the look changes so the edge is always drawn, update the test and this entry together.

## Not yet checked

- Forced colours are checked from the CSS. Chromium also checks that Explore responds to the OS preference for more contrast.
- Narrow phone widths for the input strip have no automated check.
