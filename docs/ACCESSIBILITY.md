# Accessibility

Target: **WCAG 2.2 level AA**, the standard used to judge websites under the ADA in the United States and similar laws elsewhere. The owner
asked for this because the product will be marketed abroad. The public statement is at `/accessibility` (`src/pages/public/Legal.tsx`).

**Do not write "ADA certified" or "fully compliant".** Nobody issues such a certificate for a website, and automated tools find only part of the
problems. An independent audit, with people who use screen readers, is still to be done (section "Still open").

## Rules for new code

- **Text** uses `ink-500` or darker on white. `ink-400` and lighter are for decoration only. White text needs `ok-700`, `warn-700`, `bad-500` or
  darker behind it.
- **Form fields and switches** have the `field` colour as their edge (3:1). Use the components in `src/components/ui.tsx`: they connect labels, hints and
  errors to the field.
- **Groups of buttons** that act as one field (`ChipSelect`, `TriState`) are named with `groupId`. Buttons that stay "on" have `aria-pressed`.
- **Icon buttons** have an `aria-label` that says what they act on ("Delete: Accountant at …", not "Delete").
- **Full-screen panels** use `Modal`, or `useDialog` with `role="dialog"`: focus goes in, Tab stays in, Escape closes, focus returns.
- **Focus ring:** set once in `src/index.css`. Do not add `outline-none` without a visible replacement.
- **Page changes** are announced and the focus moves to `<main id="main" tabIndex={-1}>` (`PageChange` in `src/App.tsx`). Every layout has one, with
  a `SkipLink` before it.
- **Headings** go down one level at a time. Add a hidden `h2` when a list of cards has no visible heading.
- **Wide tables** scroll inside a focusable, named region.
- **Movement** stops for people who ask their device for less motion. Anything that moves by itself needs a pause button.
- **Never by colour alone:** links in text are underlined, and scores and labels are always written out.

## Checking

```bash
node scripts/a11y.mjs https://<preview or production address>
```

It uses the Chrome on this computer and no local server. On every public and member page, at computer and phone width, it runs axe-core, looks for
sideways scrolling at 320 px (the same as 400% zoom) and checks that each Tab stop has a visible ring. It creates one throwaway account and deletes it.
Sign-up allows 10 accounts per hour from one address; after that the member pages are reported as "NOT checked".

## Still open

- A test by people who use screen readers (NVDA, JAWS, VoiceOver, TalkBack), and an independent audit with a VPAT report if a large buyer asks for one.
- The admin console uses the same components, but has not been run through the checker (it needs an administrator sign-in).
- PDFs are made by the browser's print function, so their tags for screen readers depend on the browser. Word files carry real headings.
- The live CV preview is hidden from screen readers on purpose; the form beside it has the same content.
