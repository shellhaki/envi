# Envi Vault design reference

> **Replaced.** This describes an earlier Vault that was part of this app. The Vault people use today is its own project:
> [envilabs/envi-vault](https://github.com/envilabs/envi-vault). The earlier code is still in `web/` and `server/`.

Research and design direction · 2026-12-19

Start here when designing Vault screens. [Envi design](DESIGN.md) and the tokens in `web/app/(app)/globals.css` define the shared visual system. The Envi Vault Product Specification defines ownership, permissions and product scope. The product architecture below reflects the maintainer's decision.

## Product and hosting

- One Envi Next.js application in `web/`. Serve Vault at `vault.envisecrets.com` with host-aware routing. Vault owns its navigation, page titles and URLs within that application. Envi Cloud and the public Envi site keep their current entry points.
- One backend at `api.envisecrets.com`. Add Vault capabilities to the existing API with explicit Vault resource and access boundaries. Confirm identity, session and authorization contracts before reusing them.
- One Vault product with Personal, Business and Agency workspaces. The current workspace is a named scope for every list, search, edit and access action. Client portal access belongs to an assigned contact and website, independent of agency staff membership.
- Useful route sketches on the Vault host include `/app`, `/app/w/:workspaceId/vaults`, `/app/w/:workspaceId/clients/:clientId/websites/:websiteId`, `/portal/:portalId` and `/invite/:inviteId`. These are design references. An opaque ID locates a record and the API checks access independently.

## Visual direction

Use the existing Envi dashboard as the closest reference. The homepage and client demo provide the public-facing side of the same identity.

| Surface | Treatment |
| --- | --- |
| Workspace | Thin header, collapsible sidebar, quiet neutral surfaces, one-pixel dividers and dense, legible rows. Show the workspace name and type above navigation. |
| Vault browsing | Workspace navigation, a searchable item list and a durable detail pane on wide screens. Collapse to list → detail on phones with an obvious back target. |
| Website management | Clients list and a focused site detail. Match the hierarchy of an Envi Cloud project page. Put identity and state beside the site name, then use tabs for details, credentials and publication. |
| Creation and sharing | Reuse Envi's side sheets for short structured tasks. Use full-screen sheets on phones. Keep the confirmation action near the audience and scope summary. |
| Client portal | Use the current mobile handoff as the base. Keep the client and agency names at the top, with one column and generous touch targets. Use real site data and links as the content. |
| Sign-in and invites | Center a short form under the Envi Vault identity. Show the agency/client context and intended email when appropriate. Ask only for the step the recipient needs now. |

Use Inter, Envi's black/white and gray tokens, and ember for the active selection or most important action. Reuse Lucide, typography, spacing, focus and button conventions. Use text for states such as Draft, Published and Revoked. Keep gradient treatment for the main action or a small brand moment. Use restrained transitions for sheets and selection changes, with reduced-motion support. Preview light and dark modes and actual phone widths.

## Research and what to use

These references inform interaction and hierarchy. Envi supplies the appearance and components.

| Reference | Pattern worth using | Envi Vault application |
| --- | --- | --- |
| [1Password sidebar](https://support.1password.com/sidebar/) | Show the active account above its vault list. The article includes desktop and mobile examples. | The switcher sits in the existing sidebar position. Group choices by Personal, Business and Agency. Keep search, recently viewed items and draft writes scoped to the selected workspace. |
| [Apple Passwords on Mac](https://support.apple.com/guide/passwords/the-passwords-app-mchl901b1b95/mac) and [iPhone](https://support.apple.com/guide/iphone/use-passwords-iphd18e98624/27/ios/27) | Sidebar → list → detail on a wide display, with categories and shared groups easy to find on phones. | Use familiar list/detail navigation. Keep reveal and copy explicit, keyboard reachable and touch accessible. Keep usernames and URLs separate from protected values. |
| [Linear Search](https://linear.app/docs/search) and [issue selection](https://linear.app/docs/creating-issues) | Quick keyboard navigation, filters and distinct selection. | Adapt Envi's existing quick search and row selection. Display the record path in results and keep a visible search entry point for mobile. Use real item icons and labels to distinguish clients, websites and vaults. |
| [1Password organization vault permissions](https://support.1password.com/create-share-vaults-teams/) and [item moves](https://support.1password.com/move-copy-items/) | Show who can access a vault and explain the destination audience on a move or copy. | Show the people, groups and vaults affected before saving a change. Flag ownership or audience changes in the confirmation. |
| [Bitwarden shared folder permissions](https://bitwarden.com/help/shared-folder-permissions/) | Make access levels and hidden fields visible in the admin UI. | Give viewing, revealing and managing access separate meanings. Show the effective role and its source, such as a direct grant or group membership. |
| [1Password specific-recipient links](https://support.1password.com/share-items/) and [item links](https://support.1password.com/item-links/) | Make the recipient and purpose visible when copying a link. | Put invited contacts and delivery options beside Copy portal link. Vault's portal is a stable destination whose content follows current publication and grants. Keep invitation state separate from portal access. |
| [ManyRequests client preview](https://help.manyrequests.com/en/articles/5432325-getting-started-with-manyrequests) and [Client Portal navigation](https://client-portal.io/support/how-the-menu-works-in-client-portal-ac6ju) | Show staff the client's perspective and keep client navigation short. | Use “Preview as [contact]” with an exit control. Use the client projection of the site data in preview. Open directly to the site when a contact has one site. Offer “My websites” when they have several. |

## Component design brief

| Component | Compose from Envi | Design requirements |
| --- | --- | --- |
| Workspace switcher | Sidebar, context picker, select and menu | Show active workspace name and type. Keep creation separate from switching. Preserve context on reload. Clear the previous workspace's item selection and secret visibility when switching. |
| Vault list and search | Project library, list toolbar, palette and table rows | Show title, item type and an appropriate secondary label. Mask secrets everywhere in a list. Design first-use, loading, no-match and restricted states. |
| Item detail and edit | Panel, detail fields, form and sheet | Show the active vault and intended audience near the title. Put **Reveal**, **Hide** and **Copy** beside the protected field, each with accessible names and feedback. Include locked, reauthentication-required, denied and copy-failed states. |
| People, groups and access | Users table, select, role labels and confirmation sheet | Show subject, scope, role, status and grant source. Show the effect of removal on future Vault access. Company and agency membership have their own scopes. |
| Clients and websites | Project library, project header, tabs and sheets | Show client name, contacts and website count. The site detail holds live site, domain/registrar, ownership, renewals, hosting, admin links and support. Keep private notes in staff views. |
| Publish website details | Site detail, action confirmation and status | Show the effective portal content, selected site and contact audience. Save a draft independently from publishing. Report Draft, Published and Unpublished in text. |
| Grant a shared login | Item detail, recipient selection and sheet | Start with Agency only. Show exact site, selected client contact or audience, and the complete record they will receive. Prefer a separate client-facing record where the agency keeps internal fields. |
| Invite and revoke | Invitations table, form, toast and confirmation | Show intended address, site and status. Support send/retry, copy link and revoke. Preview, invitation delivery and ongoing access each need their own state. |
| Client portal | Existing handoff panel, links, buttons and inline feedback | Show Overview, Access and Support in reading order. Prioritize Open website, admin link and Get support. Keep Shared logins separate. Protect reveal/copy behind the appropriate verification step and hide staff controls. |
| Activity and handoff/export | Activity table, filters, confirmation sheet | Show actor, action, scope and time with no secret values. For handoff, identify ownership, renewals and included published records before exporting. |
| Settings and recovery | Settings panels, sessions table and status copy | Show workspace ownership and device/session state clearly. Design recovery and reauthentication states alongside the reviewed security design. Delay exact quotas, rates and platform claims until settled. |

## Two starter compositions

**Agency website desktop**

```text
[Fieldwork Studio · Agency ▾]  Clients / Palm & Flour / Website
                               Palm & Flour         [Preview as…]
 Home                          Published for 1 contact
 Vaults                        Overview   Credentials   Portal access
 Clients                       ┌─────────────────┬──────────────────┐
 Websites                      │ Live site       │ Ownership        │
 People                        │ Admin dashboard │ Renewals         │
 Activity                      │ Support         │ Hosting          │
 Settings                      └─────────────────┴──────────────────┘
```

**Client phone**

```text
Envi Vault
Palm & Flour · Fieldwork Studio
Your website details
  Open website
  Domain and renewal
  Admin dashboard
Shared logins
  WordPress admin
  ••••••••      Reveal    Copy
Support
  Contact Fieldwork Studio
```

A client coming from email or WhatsApp sees the invited-address check first. After approval, return them to the same site. If they later switch workspaces or revisit the portal, present the appropriate destination and authorization state. The [live fictional handoff](https://envi-vault-handoff-demo.apienvi.workers.dev/) is a layout and interaction reference. Its demonstration email check has no production authorization semantics.

## First design pass

1. Draw the workspace shell, switcher and Agency Clients list in desktop and mobile widths.
2. Design one website detail with overview, credentials and portal-access states. Prototype the transition from draft to published and a separate login grant.
3. Design the sheet for granting a login, the contact-specific preview and the invitation states. Include wrong address, expired invite and revoked access.
4. Check the same site as an agency editor, the intended client and a second client. Confirm who sees each field and which actions are available. Confirm that a website publication can exist without any shared logins.
5. Apply the same shell and vault list/detail patterns to Personal and Business after the Agency workflow is legible.

Use Palm & Flour, Fieldwork Studio, a second fictional client and reserved example domains in design fixtures. DNS, production deployment, API contracts and encryption implementation are separate work.
