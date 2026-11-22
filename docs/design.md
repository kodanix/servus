# Interface design

[All guides](README.md) · [Home](../README.md)

Servus uses quiet surfaces, readable type and small amounts of color to identify
a feature. The direction takes inspiration from
[Hugging Face's model catalogue](https://huggingface.co/models): compact
controls and distinct task colors, without copying its branding.

## Themes and color

**Settings → Appearance** offers Dark, Light and Use system theme. Dark remains
the default. The choice persists in the current browser/desktop profile and
synchronizes between its windows. System changes apply only when that option is
selected. Settings remains reachable in the small-screen navigation. Dark
surfaces use navy blue; light surfaces use muted blue-gray rather than white.

`frontend/src/styles/tokens.css` owns all theme colors. Feature styles use
semantic variables for text, surfaces, borders and accents; overlays have
separate foreground colors. Avoid fixed dark colors in a component. Both themes
target
[WCAG's text contrast thresholds](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html);
the automated checks cover visible main-page text and controls, not a
certification of every possible screen state.

| Feature    | Accent | Icon meaning         |
| ---------- | ------ | -------------------- |
| Chat       | Blue   | Conversation bubbles |
| Projects   | Amber  | Folders              |
| Models     | Orange | Model library        |
| Train      | Violet | Adapter layers       |
| Automation | Teal   | Connected steps      |
| Insights   | Green  | Measured activity    |
| Extensions | Cyan   | Connected modules    |

`FeatureIcon` owns the icon/accent mapping shared with navigation. Icons have
transparent backgrounds. Labels and active-page indicators convey meaning
independently of color. Icons come from the existing open-source Lucide library.
The original Servus butler mascot is documented in [branding](branding.md).

## Layout and controls

On phones, the main navigation has a full-width scrolling row above a separate
row for both resource meters, Insights and Settings. Search uses its labeled
icon so it does not displace page links. `--mobile-navigation-height` is shared
by the fixed footer, page spacing and chat height; changes must keep the
composer above the footer, including safe-area insets. Shared shell styles own
the navigation layout; feature styles must not override `.sidebar`. Use logical
borders and spacing so RTL layouts retain the same usable width.

Extensions tabs wrap into two rows on phones. Model tabs wrap when translated
labels need more space. Chat Tools uses fluid cards with searchable categories
and expandable definitions; cards never require horizontal page scrolling.
Resource presets become full-width rows below 480 px. Task templates and
Insights statistics become single-column below 380 px to keep labels and values
readable. Tables, source code and workflow canvases retain intentional internal
scrolling.

- Settings sits at the bottom of the sidebar. The hardware/status row
  immediately above it opens Insights and indicates when that page is active.
  Both resource counters remain above these controls; compact windows retain an
  accessible CPU button for Insights instead of a main navigation entry.
- Settings uses compact rows, theme-aware controls and a single microphone
  checkbox with a device selector. Only the language picker contains search; it
  accepts native, English and localized language names. Explanatory text and
  advanced speech controls are kept out of this screen.
- Project cards use the available container width, from one column on small
  screens to more columns on wide windows. The redundant Workspace breadcrumb
  row is removed; page titles and the selected navigation item provide location.
- Common tasks remain visible. Context settings, model profiles, exports,
  archiving and deletion remain in the existing feature settings and disclosure
  panels.
- Background tasks use a compact spinner beside Settings. Clicking it opens
  progress and cancellation; it never automatically opens a popup. The chat
  model selector has its own preparation spinner. Errors remain visible.
- Chat code blocks have a language label, Copy code and Download code. Copy
  message keeps the entire original Markdown, including lists. Inline code stays
  inline. Clipboard failure is announced visibly.
- Statistics link to their relevant sections. The activity chart offers
  line/column views with the same values, keyboard slider and expandable table.
  Job outcomes use a proportional segmented bar with exact counts and
  percentages. Storage shows the largest categories and an explicitly aggregated
  Other files total; Storage retains the full file inventory.
- Extensions use responsive cards, readable configuration panels and visible
  on/off switch thumbs. Their controls use the same theme, menu and disclosure
  styles as the rest of the app.

## Motion and verification

Interactions use short transitions, generally 140–180 ms. New chat messages
arrive in 280–360 ms; existing messages do not replay their arrival on polling
or conversation opening. Insights values appear in 440 ms; bars reveal in 520 ms
and chart lines/columns in 600 ms. There are no animated invented counts.
`prefers-reduced-motion: reduce` disables transitions and animations, including
spinners; their accessible status remains available.

`frontend/tests/design-refinement.spec.ts` covers theme persistence,
system/cross-window behavior, keyboard selection, 320–2200 px project layouts,
contrast and accessible control names across seven main pages in both themes,
exact code copying/downloads, clipboard failure and chart exploration. Existing
browser tests cover settings, workflows, imports, archives and deletion. User
data is not used by these tests.
