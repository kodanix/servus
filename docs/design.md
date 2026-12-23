# Interface design

[All guides](README.md) · [Home](../README.md)

Servus should feel like a chat app people already know: open it, write, get
something back. The rules:

- **Say what it is, in plain words.** A page has a title, one sentence and one
  main button. No model names, file formats or engine terms unless the person
  switched on **Show expert options**.
- **Start from what people want to make.** Pages begin with a few tiles. Lists of
  what already exists are plain rows below them.
- **Every item in the menu has a name.** No icon-only navigation and no empty
  strips.
- **One strong color.** Orange marks the main action and the current page. Other
  colors only help to tell icons apart.
- **Movement answers an action.** Something opens, arrives or is finished.
  Nothing moves for decoration, except the bow tie while the app is opening.

## Themes and color

**Settings → General** offers Dark, Light and Use system theme. Dark remains
the default. The choice persists in the current browser/desktop profile and
synchronizes between its windows. System changes apply only when that option is
selected. Dark
surfaces use navy blue; light surfaces use muted blue-gray rather than white.

`frontend/src/styles/tokens.css` owns all theme colors. Feature styles use
semantic variables for text, surfaces, borders and accents; overlays have
separate foreground colors. Avoid fixed dark colors in a component. Both themes
target
[WCAG's text contrast thresholds](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html);
the automated checks cover visible main-page text and controls, not a
certification of every possible screen state.

Icon tiles take their color from `data-tone`. Labels and active-page indicators
convey meaning independently of color. Icons come from the open-source Lucide
library. The original Servus butler mascot is documented in
[branding](branding.md).

## Layout and controls

- **Menu.** Chat, Create, Files and Models, then **More** with Tasks,
  Automations, Train, Add-ons and Performance. The chats are listed below it. Two
  rings at the bottom show what Servus uses and how busy the whole computer is. The
  strip below them shows which model is awake and opens Settings. Below 760 px
  the menu is a drawer behind the button in the corner.
- **Window.** The desktop app draws its own title bar; the system's window buttons
  sit on top of it and follow the theme. There is no system title or menu line.
- **Opening screen** in `desktop/src/startup.*`: Servus rises out of a disc, a ring
  runs around him while the app loads, and it closes when the app is ready. Windows
  are shown only after their first picture is painted, so nothing flashes white.
- **Shared parts** in `frontend/src/shared/ui`: `PageHeader`, `Tabs`, `Tile`,
  `Menu`, `Modal`, `ConfirmDialog`, `EmptyState`, `Ring`, `SearchField`, `SettingRow` and
  `SwitchRow`. Use them before adding a new style. `.row-list` is the one list
  style for saved things; rarely used actions go into the **…** menu of a row.
- **Settings** is one dialog with sections. It saves immediately.
- **Chat** shows each step of Servus while it works and folds the steps away when
  the answer is there. Finished files and pictures appear as cards. Code blocks
  have Copy code and Download code; Copy message keeps the original Markdown.
- Tables, source code and the automation canvas scroll inside themselves; the page
  never scrolls sideways. Use logical borders and spacing so right-to-left
  languages keep the same layout.

## Motion and verification

Interactions use short transitions, generally 140–180 ms. New chat messages
arrive in 280–360 ms; existing messages do not replay their arrival on polling
or conversation opening. There are no animated invented counts.
`prefers-reduced-motion: reduce` disables transitions and animations, including
spinners; their accessible status remains available.

`frontend/tests/design-refinement.spec.ts` covers theme persistence,
system/cross-window behavior, keyboard selection, 320–2200 px project layouts,
contrast and accessible control names across the main pages in both themes,
exact code copying/downloads, clipboard failure and chart exploration. Existing
browser tests cover settings, automations, imports, archives and deletion. User
data is not used by these tests.
