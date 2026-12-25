# Envi design

How Envi looks and behaves, for anyone (person or agent) changing the website, the dashboard or the docs.
The source of truth is the token block at the top of `web/app/(app)/globals.css`. If this file and the
CSS disagree, the CSS wins and this file needs fixing.

Envi Vault and Envi Authenticator are separate projects with their own screens. [VAULT-DESIGN.md](VAULT-DESIGN.md) is about an earlier Vault.

## The idea

The logo is a `.env` line with its value hidden: a black bar (the key) and three ember dots (the hidden
value). The interface follows it:

- Black and white do almost all of the work.
- Ember orange is the one colour. It marks the single most important action or state on a screen.
- Grays are true neutrals, with no blue tint.
- Type is tight Inter, for prose, code and keys alike.
- Dark mode is true black (`#000`), not dark gray.

The look aims to feel like a precise tool: calm, dense where it needs to be, and with nothing on screen
just for decoration.

## Colour

Always use the CSS variables, never raw hex in components. Both themes define every token, so a
component written with tokens works in light and dark without extra rules.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#fafafa` | `#000000` | Page background |
| `--surface` | `#ffffff` | `#0a0a0a` | Cards, panels, dialogs, inputs |
| `--surface-2` | `#f5f5f5` | `#141414` | Hover fills, table heads, quiet fills |
| `--surface-3` | `#ebebeb` | `#1f1f1f` | Pressed or nested fills |
| `--line` | `#e8e8e8` | `#222222` | Default borders and dividers |
| `--line-strong` | `#d6d6d6` | `#333333` | Input borders, hovered borders |
| `--text` | `#000000` | `#fafafa` | Headings, main text |
| `--text-2` | `#404040` | `#d4d4d4` | Body text, labels |
| `--muted` | `#737373` | `#a3a3a3` | Secondary text, descriptions |
| `--faint` | `#a3a3a3` | `#737373` | Eyebrows, placeholders, idle icons |
| `--primary` / `--primary-text` | black / white | white / black | Primary buttons |
| `--accent` | `#ff9b3d` | `#ff9b3d` | Ember, as a fill |
| `--accent-on` | `#000000` | `#000000` | Text on ember |
| `--accent-weak` | ember 16% | ember 14% | Selected rows, soft highlights |
| `--accent-line` | ember 45% | ember 45% | Selected borders |
| `--success`, `--warning`, `--danger`, `--info` (and `-weak`) | | | Status only |

### Ember rules

- The ember gradient is `linear-gradient(90deg, #ff5a1f, #ff9b3d 60%, #ffc07a)`. It is the logo's dots.
- Ember is a **fill with black on top**. Never use it as text colour on a light background: it fails
  contrast.
- One ember call to action per screen (`.button.accent`). A second one cancels the first. Everything else
  is primary (black or white), secondary (outlined) or ghost.
- Small ember marks are fine for state: the active nav item's left tick, the "Selected" badge, a selected
  card's border, the soft ring around a focused input, text selection.
- Red (`--danger`) is only for destructive actions and production badges. Do not use it for emphasis.

### Things that stay dark in both themes

The sign-in page's right-hand panel and code blocks on the landing page are always dark. Anything placed
on them uses fixed dark colours (see `.auth-aside .cli-box` in `globals.css`), not the theme tokens.

## Type

- **Inter** (`--font-inter`) for everything, 14px body, `letter-spacing: var(--tracking-body)` (-0.006em), including secret keys, values, commands, IDs and code.
- Headings are weight 600 with tight tracking: `--tracking-tight` (-0.019em) for h2/h3 and dialog titles,
  `--tracking-tighter` (-0.032em) for page titles (26px) and large numbers.
- Table heads: 12–13px, weight 500, sentence case, colour `--muted`. No eyebrow labels, uppercase or zero-padded numbers.
- Numbers that change or line up use `font-variant-numeric: tabular-nums`.

## Shape and depth

- Radii: `--r-sm` 6px (small chips, focus rings), `--r` 8px (buttons, inputs), `--r-lg` 12px (panels,
  cards, dialogs), `--r-xl` 16px (large landing blocks). Pills and badges are fully round (999px).
- Borders do the structural work, not shadows. A panel is `1px solid var(--line)` on `--surface`.
- Shadows are soft and rare: `--shadow-sm` for raised controls, `--shadow-lg` for dialogs and popovers.
- No coloured shadows, no glows, no gradients other than the ember one.

## Components

All styles are plain CSS classes in `web/app/(app)/globals.css`, grouped by area. Tailwind is installed
but the app does not use utility classes; keep to the existing class names and add new rules next to the
area they belong to. The docs site has its own copy of the tokens in `web/app/docs/docs.css` (it deploys
separately), so a token change goes in both files.

| Need | Use |
|---|---|
| Main action | `.button.primary` (or `.button.accent` if it is the screen's one ember action) |
| Other actions | `.button.secondary`, `.button.ghost`; `.button.large` for 44px auth and hero buttons |
| Destructive | `.button.danger` in a confirm step, `.button.danger-text` or `.button.ghost.danger` inline |
| Icon only | `.icon-button` (36px square), always with `aria-label` |
| Status label | `.badge` in sentence case, only for a state someone must notice (`.prod`, `.pending`). Do not badge the default state. |
| Page header | `.page-title` with `h1` and the page action on the right. No eyebrow or subtitle that repeats the title. |
| Section | `.panel` with `.panel-head` |
| Project numbers | `.insight-list` rows on Insights, each linking to the screen behind the number. Overview has one row of plain figures (`.ov-figures`): secrets, keys and the plan. No tiles, icons or trend arrows. |
| Lists | `.data-table` (`.secrets-table` adds the rotation column, `.access-table` the role/scope columns) |
| Sections inside a project | `ProjectTabs` in `dashboard/project-tabs.tsx`: Secrets, Rotation, Access, Audit log, Insights, Settings, Agents |
| Project library | Projects has name and description search and a grid/list switch. New project opens a sheet. |
| Agent approvals | `ApprovalCard` in `dashboard/approval-card.tsx`, only in the bell (`dashboard/inbox.tsx`): the command, why it asks, the facts, then Allow once, Always allow and Deny. `allow` renames the first button, as in Unlock secrets. |
| Secrets toolbar | Filter, sort on the Key column heading, Show all, Refresh, Copy all and the Add secrets menu for new keys, uploads and pasted values. |
| Per-secret rotation | `.rotation-switch` arms the schedule; the Rotation tab lists active schedules by environment with frequency, confirmed replacement and turn-off controls |
| Sign-in providers | `.oauth-stack` of full-width labeled `.oauth-button` rows, one per row |
| Project and environment pickers | `.context-bar` with `components/select.tsx` |
| Forms in a dialog | `.dialog` with `label > input` (labels sit above fields, 12px, `--text-2`) |
| Feedback | `components/toast.tsx`; errors stay longer than notices |
| Loading | `components/loader.tsx`, `.spinner` inside buttons, skeletons for stat numbers |
| Command palette | `.palette` centred near the top, above sheets. One input over grouped rows; arrow keys move, Enter runs, Esc closes. |

### Docs site

The sidebar opens with a filter box (Cmd/Ctrl+K focuses it from anywhere) and collapsible
groups. An Inter group label sits above each page title. The right rail highlights the section
being read. Code blocks carry a copy button. Sidebar, tokens, and square corners stay Envi;
only the furniture is Linear-style.

### Dialogs

Use `FormDialog` for centered dashboard forms. Give the first field `data-initial-focus` and show validation errors inside the dialog. For a one-time key, require Done before dismissing it. Keep secret entry in the right-hand editor.

Dialogs open as a sheet from the right edge (`.dialog-backdrop` > `.dialog`): full height, 480px wide,
sliding in over 320ms with `cubic-bezier(.32, .72, 0, 1)`. On phones the sheet takes the full screen.
Closing plays it backwards in 220ms: wrap every close handler in `leave()` from `web/lib/sheet.ts`, which slides
the sheet out before React removes it. The last button or action row sits at the bottom edge of the sheet.
Clicking the backdrop closes it, except while a request is in flight. A dialog holding unsaved input asks
before it throws the input away.

### Icons

Use `web/components/icons.tsx` on the landing page, docs, dashboard and Vault. Size icons at 15–17px in buttons and 17–18px in navigation.
Do not mix in other icon sets, except brand marks (GitHub, Google) drawn as inline SVG.

## Motion

- Fast and purposeful. Hover and colour changes: 150ms ease. Entrances: 200-320ms, ease-out or the sheet
  curve above. Nothing bounces on hover.
- Things enter from where they come from: toasts rise from the bottom, sheets slide from the right,
  swapped text fades and slides a few pixels.
- Every animation has a `prefers-reduced-motion: reduce` rule that turns it off.

## The homepage and product pages

`/`, `/authenticator` and `/vault` share `web/app/(app)/envi.css`. They use the look of the Secrets page: one framed 1200px column, one ember phrase in the headline, and product windows over the ember strands.

- Show the product, not a description of it. `components/landing/product-windows.tsx` holds a window for each product, built from markup so it stays sharp. Windows are dark in both themes, hidden from screen readers, and use made-up names and values only.
- The home headline says what Envi is for, across all products. It never leads with the account or with one product.
- The home hero has all three windows. `product-stage.tsx` slides the chosen one to the front. To release a product, set `live` in `web/lib/products.ts`.
- `/authenticator` opens on the visitor's own system. `components/landing/device-picker.tsx` has the switcher, how to get the app and a picture of it on that system. The command comes first where a downloaded file gets a warning. The stickers around the headline are sites whose codes it keeps, and go away below 1000px.
- Windows respond to their own width with container queries. A narrow window drops its side parts. Never shrink the text to fit.
- `components/product-mark.tsx` draws the product marks. Each moves the same bar and three dots: Secrets is the Envi logo, Authenticator a ring, Vault a corner. Use `plain` on ember.
- Every product gets the same space on the home page: the same section, the same kind of button, a scene of the same size. The order everywhere is the order in `lib/products.ts`: Vault, Authenticator, Secrets.
- Give each section a different scene. Don't repeat the same card twice on a page.
- "What Envi can see" says plainly what our servers can and cannot open. Keep it true when a product changes.
- Say "Coming soon" for anything people cannot use yet, and never describe it as working today.
- Motion shows how the product works: a code types itself in, a task gets approved. With reduced motion every scene shows its finished state.
- Check these pages in Safari as well as Chrome, from 320px up, and with the dashboard sidebar collapsed.

## The Secrets page

`/secrets` uses a framed column, a headline beside a masked dashboard preview, and one ember action in the hero.

- Highlight “secrets” with a flat ember fill. Use the dashboard button shapes, navigation icons and selected row in the product preview. The dotted waves pause offscreen and stay static with reduced motion.
- Place the GitHub mark beside the theme toggle. The dismissible ember banner links to Envi Cloud at /billing. Compare self-hosting with Envi Cloud Individual, PayGo and Team.
- Three sections pair a short text with a plain product window: access, approvals and audit log. Key limits, installation and hosting follow. No decorative wiring, icons or arrows on links.
- The page reveals each illustration or text group once as it enters view. Content stays visible without JavaScript, with reduced motion, and on direct anchor navigation.

## Layout

- The dashboard groups links by workspace, project and administration. Below 901px, the top bar menu replaces the sidebar. Quick search opens the command palette on workspace routes.
- Dashboard: fixed sidebar (collapsible), a thin top bar, and `.product-page` content up to 1160px wide
  (28px side padding, 16px on phones). Page title, then the context bar, then the project tabs,
  then panels with 16px gaps. Overview skips the context bar: it is the project library.
- Marketing pages: sections up to 1200px wide with 24px side padding and large vertical gaps (128px).
- The page never scrolls sideways. Long keys and values truncate with an ellipsis or scroll inside their
  own box.
- Below 560px, dialogs go full screen and grids collapse to one column. Check every change at 390px wide.

## Writing in the interface

- Plain words, short sentences, sentence case ("Add secret", not "Add Secret").
- Say what happens, not what the system is: "We email you a short-lived code", not "OTP authentication".
- Button labels are verbs. Empty states say what will appear and how to make it appear.
- No emoji anywhere in the product or the docs.
- Never show a secret value unless the person asked to reveal it; mask with dots by default.

## Accessibility

- Text contrast at least 4.5:1. This is why ember is never text on white.
- Every icon-only control has an `aria-label`; decorative SVGs have `aria-hidden="true"`.
- Focus is always visible: a 2px outline in `--text`, offset 2px. Focused inputs get a `--text` border
  and a 3px `--accent-weak` ring instead.
- Everything works with the keyboard. Enter submits; in the add-secrets dialog Enter in the key field adds
  the pair.

## Brand assets

Logo files live in `web/public/` (`envi-logo-with-text-light-mode.png`, `-dark-mode.png`, `envi-icon.png`,
favicons, `apple-touch-icon.png`). Use `components/brand.tsx` to show the logo; it switches with the theme.
Logo rules: the dots always sit under the bar, only the dots carry colour, and keep one dot's width of
clear space around the mark.

## Vault workspace

The Vault app groups branding, theme and workspace selection in the sidebar. At 900px and below, Vault and the dashboard share MobileSidebar. Keep the Vault workspace switcher, navigation and utility links inside the drawer and the theme control in the top bar. Keep Inter for the interface, with 28–38px page titles at weight 620, 14px record names and 12–13px secondary details. Use tabular figures for counts. Ember marks primary actions and the current desktop destination. Agency client initials keep their tone when the list is filtered or sorted. On narrow screens the contact moves under the client name.

Shared product icons live in `web/components/icons.tsx`. Draw on a 24-unit grid with solid faces, negative space, 1.9-unit rounded strokes and optional 22% secondary fills. Use currentColor so the glyph follows its control in both themes. Keep accessible names on the controls. The shared sheet, select, toast and theme controls use the same artwork.

## Envi dashboard

Use the Vault type scale, neutral sidebar, raised active row with an ember dot and flat ember actions. At 900px and below, open the same navigation and account controls in a modal left sidebar. Keep the content scrollable at short heights and preserve keyboard focus on dismissal. Hide the duplicate project tabs at this width.

Keep the masked key list first on Secrets. The bell beside the profile is the one place to answer agents: commands to allow, secrets to add and access to review, for every project the person manages. Its count is what still waits. Don't show the same request elsewhere. Agent tools holds the values one environment still needs and its always-allowed commands. Keep completed requests collapsed.

Write only what someone needs to act. Say each fact once per screen, keep state in the URL, and make the whole row clickable when it opens something. The dashboard follows the chosen theme. Its light and dark colours are one list of tokens at the top of `dashboard/experiment.css`, shared with dialogs and menus, so never write a colour directly. Use `--accent-text` for ember text: it turns to the normal text colour on light. Account settings live at `/dashboard/account`, inside the sidebar; `/settings` redirects there.


## Documentation navigation

Use the topic mapping in `web/components/docs/topic-icon.tsx` for the sidebar and guide cards. Keep topic icons beside their labels, the active row raised with an ember dot, and the search input above the collapsible groups. Below 761px the topic list slides in from the left. Long commands scroll inside their code blocks so the copy control stays visible.

### Theme controls

Default to System and follow OS changes live. Only the public pages and the docs header show
the quick theme switch. Settings → Account offers System, Light and Dark. Store
explicit choices per origin in this browser. Returning to System clears the override.

## Dashboard controls

Within the dashboard use 2px button corners, 36px minimum height (40px on narrow screens), 4px field corners and 8px panels. Use solid ember for primary actions, bordered neutral secondary actions and ghost buttons for navigation. Keep destructive actions in a separate section. A dot grid identifies an agent across views. An active key indicates permission, never a running task. The sidebar and mobile drawer share one project selection.

Dashboard typography uses Inter at 14px with 1.5 line height for body text and 13px with 1.4 line height for secondary text. Reserve monospace for code and identifiers. Use tabular figures for timestamps and changing counts. Selected agents have a heavier name and an ember mark. Only keyboard focus gets an outline.


## Docs redesign (2026-12-21)

The docs follow a Mintlify-style layout in Envi tokens: sticky top bar with a centred search pill,
one tab per product under it, a left sidebar that holds only that product's groups, right "On this page" rail with an ember active tick,
and a Secrets hero (headline, CTAs, dark terminal panel) above Start-here card grids. The first page, "How Envi fits
together", covers all products. Search looks through every product. The button at the top right opens the product you are
reading about. A new product adds itself to `DOCS_PRODUCTS` and `docsNav` in `web/lib/docs-nav.ts`. Ember stays
the single accent; both themes work through the same tokens in `web/app/docs/docs.css`.

## Account and agent controls

Settings uses a horizontal, keyboard-navigable tab strip with one visible panel. Keep the selected section in the URL fragment. On narrow screens only the tab strip scrolls horizontally. Account menus align to the right edge of topbar triggers and open above rail triggers. Text field sizing excludes switches. Distinguish recent MCP check-ins, CLI-reported task outcomes and queued deployment decisions.
