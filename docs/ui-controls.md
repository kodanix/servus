# Shared selection controls

[All guides](README.md) · [Home](../README.md)

Servus uses one styled `Select` across selection fields throughout the
application, including model filters, generation settings, chat settings and
profiles, training, automation, extensions, Insights and Activity.
`SuggestionInput` supplies the same menu style for free-form extension
collections. Native disclosure markers use one shared chevron style in the
shared styles.

## Source and dependencies

- `frontend/src/shared/ui/Select.tsx`: controlled single and multiple selection,
  option labels, empty/disabled states and dialog portal handling.
- `frontend/src/shared/ui/SuggestionInput.tsx`: filtered suggestions with
  arbitrary new values allowed.
- `frontend/src/shared/ui/select.css`: navy surfaces, orange highlights/check
  marks, focus rings, menu sizing and touch targets. Page CSS only adjusts field
  layout and compact sizing.
- Base UI 1.9, MIT: handles ARIA semantics, keyboard navigation, typeahead,
  focus restoration, dismissal and collision-aware positioning. All dependencies
  and notices are included in the normal open-source inventory. No external
  service or hosted UI is involved.

## Usage

```tsx
import { Select } from "../../shared/ui/Select";

<label>
  Quality
  <Select value={quality} onValueChange={setQuality}>
    <option value="quick">Quick draft</option>
    <option value="balanced">Balanced</option>
    <option value="best">Best quality</option>
  </Select>
</label>;
```

`option` children are declarative data; the component renders styled Base UI
items instead of native option menus. Strings and numbers are accepted as
values. Single-select callbacks receive a string; parse numeric values
explicitly at the call site. Empty-string choices such as “None” remain valid.
For a multi-select, pass `multiple`, a string array and an array callback. A
useful `placeholder` explains what an empty selection means. Empty controls and
controls with no enabled choices are disabled automatically.

Associate every field with a visible wrapping label, `htmlFor`/`id`, or an
explicit `aria-label`. Use `disabled` on options for unavailable choices. Long
trigger text truncates with its full value available in a tooltip; menu text
wraps. Menus scroll and flip above the trigger when needed. Native modal dialogs
receive their own portal so the menu remains interactive in the browser's top
layer.

Use `SuggestionInput` when users can also enter a new value. Supply `value`,
`onValueChange`, and `suggestions`; ordinary input props, including `maxLength`,
remain available. Do not use a select for arbitrary text entry.

## Verification

`frontend/tests/dropdowns.spec.ts` covers keyboard/typeahead selection,
preserving values on Escape, outside dismissal, native-dialog focus and
layering, mobile positioning, long-list scrolling, multi-select choices and
free-form suggestions. Existing browser tests use `tests/select-helper.ts` to
interact with visible options rather than hidden form inputs.

Run from `frontend`: `npm.cmd run build`, then `npx.cmd playwright test`. Tests
use an isolated workspace on port 7866. Visual evidence is saved under
`artifacts/dropdowns-*.png`.
