# Audit: mobile usability

Snapshot of 2026-12-25 · Scope: admin back office, client portal, public site, shared media link and auth fields on touch screens from 360x640 to 430x932, with priority on flows that upload or pick an image inside a popup · Method: static reading of `src/` and of the installed `lost-ui` package. **Nothing was run or verified in a browser or on a device.** Pixel widths and heights are estimates computed from the CSS classes.

Trigger: a client reports that, on a phone, after uploading an image they cannot save or close the popup. The screen is unknown.

Each finding is labelled **Code** (the defect is visible in the code) or **Hypothesis** (needs a device test).

## 1. Summary

| Requirement | Status | Evidence |
|---|---|---|
| An image uploaded from a phone reaches the library | 🟡 | F1, F9 |
| Save, confirm and close stay reachable in popups (UI-7) | ❌ | F2, F3, F8, F10, F11, F12 |
| A running or failed upload is visible and can be left (UI-3, UI-4, UI-5) | ❌ | F4, F5, F6, F7 |
| Works at 360 px without overflow, tables adapt (UI-7) | ❌ | F2, F15, F16, F23 |
| Navigation usable on a phone | 🟡 | F13 |
| Calendar has a list alternative, drag has a button (UI-8) | 🟡 | F15, F24 |
| Touch targets of at least 44 px | 🟡 | F20 |
| No iOS zoom on focus | ✅ | section 2 |

Screens that upload or pick a file inside a popup: library upload (`library-page.tsx:494`), new version (`media-detail-page.tsx:347`), file picker and its upload popup (`media-picker.tsx:122`, `:220`), used by CMS image fields (`image-field.tsx:83`, also inside the entry dialog of `entries-page.tsx`), brand logo, publication evidence (`publish-dialog.tsx:150`) and content files (`file-strip.tsx`). Profile photo and the content drop area upload without a popup.

## 2. What is right (keep)

- Inputs, textareas and select triggers use 16 px on coarse pointers (`shared/ui/input.tsx`, `textarea.tsx`, `select.tsx`, and the `lost-ui` equivalents), so iOS should not zoom.
- The shared `DialogContent` has `max-h-[calc(100dvh-1.5rem)] overflow-y-auto` (`shared/ui/dialog.tsx:40`), so dialog content is scrollable, not cut.
- The `lost-ui` `Modal` keeps its footer outside the scrolling body.
- Buttons, tabs, checkboxes and menu items grow on coarse pointers.
- `viewport-fit=cover` is set; the `lost-ui` top bar and admin sidebar handle it, and the admin sidebar closes after navigation.
- Only one copy of the Radix dialog layer is installed, so nesting `lost-ui` and local dialogs should not break focus or pointer events.
- The server validates real file content and size before accepting an upload.

## 3. Findings

### Upload and popup flows

#### F1 · High · Photo uploads from iPhone are likely rejected (Code path; Safari behavior is a Hypothesis)

- Evidence: `src/lib/shared/media/resize.ts:17` and `:66` call `canvas.toBlob(..., "image/webp")` and never check `blob.type`. WebKit is expected to fall back to PNG when it cannot encode WebP. `use-media-upload.ts:137-140` uploads the blob declared as `image/webp`. `validate-upload.server.ts:81` rejects a derivative above `MAX_DERIVATIVE_BYTES` (2 MB, `limits.ts:32`). A 1600 px photo saved as PNG usually exceeds it.
- Risk: the file uploads completely, then fails with "O conteúdo do arquivo não corresponde ao tipo informado." and is discarded. Retrying fails again. Small images and screenshots may pass, which makes it look random. All iOS browsers use WebKit.
- Reproduce: iPhone, any upload popup, pick a camera photo, tap "Enviar".
- Recommendation: check the returned `blob.type`; when it is not WebP, encode JPEG (flatten transparency on a light background) or omit the derivative, declare the real content type (check what the presigned URL signs), and keep the result under the limit. A failed derivative should not discard a valid original.

#### F2 · High · "Salvar conteúdo" is pushed outside the content popup (Code; widths estimated)

- Evidence: `content-modal-footer.tsx:24-52` is a single non-wrapping flex row. In the planning step it holds "Fechar", "Conteúdo" and "Salvar conteúdo", all `whitespace-nowrap`, about 400 px with padding and gaps. The popup is `calc(100% - 2rem)` wide (`content-modal.tsx:52`): 328 px at 360, 361 at 393, 398 at 430.
- Risk: the primary button is partly or fully off the right edge; it is reached only by scrolling sideways.
- Reproduce: phone, calendar or content list, open or create content, planning step.
- Recommendation: let the footer wrap, or give Save its own full-width row below `sm`; drop the "Conteúdo" shortcut or make it icon-only with a label for screen readers. Consider a full-screen popup below `sm`.

#### F3 · High · In the file picker, "Usar" and "Cancelar" are below the fold (Code; heights estimated)

- Evidence: `media-picker.tsx:123-216` stacks header, search and "Enviar novos" (wrapping), a list with `max-h-[50vh]` (`:149`), pagination and a two-row footer: about 700 to 770 px against about 616 px available at 360x640. The footer and the close button (`dialog.tsx:47`, absolute inside the scroller) scroll with the content.
- Risk: swipes over the grid scroll the inner list, so the user sees no confirm button and may lose the close button too.
- Recommendation: make the popup a flex column with fixed header and footer and only the grid scrolling (`min-h-0 flex-1`), as `EditorSheet` already does; use `dvh`, not `vh`.

#### F4 · High · The upload popup has no completion step and does not select the new file (Code)

- Evidence: after success, `upload-dialog.tsx:163-182` shows "Fechar" and a disabled "Enviar". There is no "done" action. In the picker, `uploadFinished` (`media-picker.tsx:115`) only refetches; the user must close, find the file, tap it and then tap "Usar".
- Risk: the disabled primary button reads as "I cannot save".
- Recommendation: when nothing is queued or running and something succeeded, make the primary action finish and close (proposed label "Concluir", to be added to the UI glossary). In the picker, preselect the uploaded files up to `max` (product decision).

#### F5 · High · A stalled upload locks the popup (Code)

- Evidence: `browser-storage.ts:6-20` sets no `timeout` and exposes no abort. The server calls have no timeout either. While `busy`, `upload-dialog.tsx:104` ignores every close (X, Escape, outside tap) and "Fechar" is disabled (`:170`). The X still looks enabled. `sendUpload` is called without progress (`use-media-upload.ts:217`) and the bar receives no value (`upload-dialog.tsx:68`).
- Risk: on mobile data, or after the screen locks or the app goes to the background, the user is trapped with no feedback until they reload.
- Recommendation: stall timeout on the transfer that resolves as the existing network error; show percentage; offer a cancel action that aborts the request and calls `abortUpload`, or allow closing and hand the upload to the tray.

#### F6 · Medium · The upload tray covers the bottom of the page (Code)

- Evidence: `upload-tray-panel.tsx:147` is `fixed right-4 bottom-4 z-50`, `calc(100vw - 2rem)` wide, with a list up to `max-h-72` (`:174`). It stays after completion until dismissed, cannot be closed while busy (`:161`), ignores the bottom safe area, and the page reserves no space for it.
- Risk: up to about 330 px of a 640 px screen is covered, including buttons at the end of a page.
- Recommendation: start collapsed on small screens, add the safe-area offset, reserve bottom padding while visible, and dismiss it automatically when everything succeeded.

#### F7 · Medium · Inside the content popup, upload failures are invisible, and saving does not wait for uploads (Code)

- Evidence: files dropped or picked for upload in the content editor go to the tray (`file-strip.tsx:356`), which sits under the popup overlay and cannot be tapped while the popup is open. The strip shows only queued and uploading items (`:281-284`), so a failed one disappears. Save and close do not consider pending uploads (`content-editor.tsx:139`); if the editor unmounts, the file goes to the library but is not attached (`file-strip.tsx:316`).
- Risk: "I uploaded the image and it was not saved". Combined with F1 it vanishes with no message.
- Recommendation: show failed items with their message and retry in the strip; while this editor has pending uploads, disable Save with the reason (UI-13) and include them in the unsaved-changes guard.

#### F8 · High · Image thumbnails in the editor block scrolling (Code; impact needs a device)

- Evidence: `file-strip.tsx:141` puts `touch-none` on the drag handle, which is the whole card header and thumbnail. At phone widths the grid `minmax(10rem, 1fr)` (`:374`) has one column, so each card fills the width.
- Risk: a swipe that starts on an uploaded image drags it instead of scrolling; with several images the user can struggle to reach what is below.
- Recommendation: restrict the drag handle to a small grip of at least 44 px and keep the thumbnail `touch-auto`. The "Mover para antes/depois" menu already covers reordering without drag.

#### F9 · Medium · Some camera photos are refused with a misleading message (Code; frequency is a Hypothesis)

- Evidence: images above `MAX_PIXELS` (40 million, `validate-upload.server.ts:42`, same limit in the SQL) are refused only after the full upload; 48 and 50 MP camera modes exceed it. Dimensions are searched only in the first 65,535 bytes (`:6`, `:54`); a JPEG with large EXIF or XMP blocks can have them later. Both return "content does not match the type".
- Recommendation: check dimensions on the device before sending (or downscale), give a specific message (new text must go to the error registry), and read further into JPEG files.

#### F10 · Medium · The on-screen keyboard may cover footers of centred popups (Hypothesis)

- Evidence: the dialogs are centred with `top-[50%]` and sized with `dvh` (`shared/ui/dialog.tsx:40`, `lost-ui` `Modal`); on iOS, `dvh` does not shrink for the keyboard. The picker's search field is the first focusable element and may open the keyboard on Android.
- Affected: publication record, entry, share, redirect, invite and similar form dialogs.
- Recommendation: test first; if confirmed, anchor dialogs to the top or render them as a full-height sheet below `sm` (a library request for `Modal`).

#### F11 · Medium · Editor actions overlap the fields in the content popup (Code; wrapping estimated)

- Evidence: `content-editor.tsx:377` places status and actions `absolute right-4 top-3`, with only `pt-16` reserved (`:375`). Two text buttons, the badge and the menu (`content-actions.tsx:149`, `flex-wrap`) wrap to two or three rows at 360 px.
- Recommendation: put them in normal flow below `sm`.

#### F12 · Medium · Popovers may be unscrollable or cut off (Hypothesis)

- Evidence: the multi-select list (`multi-select-field.tsx:100-112`) is portaled outside the dialog that locks scrolling, so touch scrolling may not work inside it. The filter popover is `modal` with `max-h-[70vh]` plus a footer (`list-filters.tsx:73`, `:102`); opened from the middle of a short screen, "Aplicar" may fall outside.
- Recommendation: make the popover modal where it lives in a dialog; limit filter height by the available-height variable of the popover, or use a bottom sheet below `sm`.

### General

#### F13 · High · The portal menu stays open after choosing a page (Code)

- Evidence: the links in `portal-sidebar.tsx:111`, `:133`, `:142` never close the mobile sheet (no `setOpenMobile` in `components/portal`), and the sheet hides its close button (`shared/ui/sidebar.tsx:188-192`).
- Risk: the client taps "Calendário", sees nothing change, and must guess to tap the narrow strip outside the 18 rem panel.
- Recommendation: close the sheet on navigation, as the admin sidebar does.

#### F14 · High · The approval decision bar covers the end of the page (Code; overlap estimated)

- Evidence: `portal-approval-page.tsx:301` is `fixed inset-x-0 bottom-0` below `sm`, after `PortalComments` (`:298`), with no spacer and no safe-area padding.
- Risk: "Comentar" is partly hidden at the bottom of the page, and "Aprovar" sits next to the iPhone home indicator.
- Recommendation: reserve bottom padding equal to the bar while it is shown and add `env(safe-area-inset-bottom)`.

#### F15 · High · The calendar keeps 7 columns on phones and has no list (Code)

- Evidence: `calendar-grid.tsx:74`, `:85` are always `grid-cols-7`; on mobile the view is forced to week (`use-calendar-state.ts:21`) but uses the same grid. At 360 px each day is about 46 px, so titles and times are unreadable. No list alternative exists (UI-8). Applies to admin and portal.
- Recommendation: below `md`, render the week as a vertical list of days with full-width entries and the same add actions.

#### F16 · Medium · Tables only scroll sideways (Code)

- Evidence: `shared/ui/table.tsx:6` with `data-table.tsx:230`, `:274`: row actions are in the last column, off screen.
- Recommendation: below `sm`, hide secondary columns or render stacked cards in `DataTable` (check `lost-ui` first).

#### F17 · Medium · Calendar entry preview reacts to hover and focus on touch (Hypothesis)

- Evidence: `calendar-entry-preview.tsx:107-112` opens a popover on mouse enter and focus around a chip that also opens the details dialog on tap.
- Risk: preview and dialog open together, or the preview reopens when focus returns.
- Recommendation: enable the preview only for fine pointers.

#### F18 · Medium · Side sheet footers ignore the bottom safe area (Code; tappability is a Hypothesis)

- Evidence: `shared/ui/sheet.tsx:33` adds safe-area padding, but `editor-sheet.tsx:49` overrides it with `p-0` and the footer (`:58`) has only `py-4`.
- Recommendation: add the safe-area padding to the footer.

#### F19 · Medium · The close button of the portal post dialog may scroll away (Hypothesis)

- Evidence: `feed-post-dialog.tsx:170` is a full-screen scrolling dialog with a translated container; its `fixed` close button (`:181`) may behave as absolute and has no top safe-area offset.
- Recommendation: keep the button outside the scrolling element.

#### F20 · Low · Small touch targets (Code)

- Evidence: emoji remove button 24 px (`emoji-picker-field.tsx:66`); `lost-ui` `Modal` close 32 px (`node_modules/lost-ui/dist/components/elements/modal/modal.js`); inline text links in the CMS-driven site header and footer.
- Recommendation: enlarge locally; record the `Modal` one in `docs/lost-ui-requests.md`.

#### F21 · Low · Confirmation dialogs have no maximum height or side margin (Code)

- Evidence: `shared/ui/alert-dialog.tsx:36`. A long text in landscape would be clipped with no scroll.
- Recommendation: same height and scroll rules as `DialogContent`.

#### F22 · Low · "Tentar de novo os que falharam" does nothing for refused files (Code)

- Evidence: the button shows for any failure, but `use-media-upload.ts:229-232` skips files refused by type or size.
- Recommendation: show it only when something can be retried.

#### F23 · Low · Three status tabs may be wider than 360 px (Hypothesis)

- Evidence: `list-toolbar.tsx:31` does not wrap or scroll; the users page has three tabs with icons.
- Recommendation: allow horizontal scroll inside the tab list.

#### F24 · Low · Content board drag on touch (Hypothesis)

- Evidence: `content-board.tsx:107-114` combines draggable cards with `touch-manipulation` inside two scroll directions; the card has no move button (moving is possible by opening the content).
- Recommendation: test on a device; if drag and scroll conflict, disable drag on coarse pointers or add a move menu using the allowed moves.

### Stacked layers

#### F25 · High · Touching a toast over a popup closes the popup (Code)

- Evidence: `shared/ui/dialog.tsx` and `sheet.tsx` treated any outside interaction as a dismissal, and a modal popup left the toasts without pointer events, so the touch reached the overlay. The `lost-ui` `Modal` already ignores floating layers.
- Risk: dismissing an upload error closes the popup or asks "Sair sem salvar?".
- Recommendation: toasts receive pointer events and popups ignore interactions on them.
- Also changed: popovers opened from fields are modal (scroll inside popups), and the monthly feedback popup does not open over another dialog.

## 4. Plan (ordered, small steps)

1. Test F1 on an iPhone and collect the client's device, screen and message. Then fix the derivative encoding (F1) with unit tests.
2. Content popup footer and actions (F2, F11).
3. File picker layout (F3).
4. Upload popup: completion action and preselection (F4, F22).
5. Upload timeout, progress and cancel (F5).
6. Content files: scroll trap, visible failures, Save while uploading (F8, F7), then the tray (F6).
7. Portal menu and approval bar (F13, F14).
8. Calendar list on phones (F15, F17).
9. Photo size and dimension checks (F9).
10. Safe areas, popovers, keyboard, post dialog (F18, F12, F10, F19).
11. Tables and Low findings (F16, F20, F21, F23, F24).

Open product decisions: should uploaded files be selected automatically in the picker (recommended: yes)? Should the phone calendar be a list (recommended: yes)? Should an upload continue after its popup is closed (recommended: yes, through the existing tray)?

Permissions, server calls and business rules stay the same, except F1 and F9, which change what the client sends or what the server accepts.

## 5. Status of each finding

| Finding | Severity | Basis | Status |
|---|---|---|---|
| F1 | High | Hypothesis (code path confirmed) | fixed in code (2026-12-25), not verified on a device |
| F2 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F3 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F4 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F5 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F6 | Medium | Code | fixed in code (2026-12-25), not verified on a device |
| F7 | Medium | Code | partly fixed (2026-12-25): failures show in the strip and saving waits; a file still uploading when the person changes step goes to the library without being attached |
| F8 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F9 | Medium | Code | fixed in code (2026-12-25), not verified on a device |
| F10 | Medium | Hypothesis | open |
| F11 | Medium | Code | fixed in code (2026-12-25), not verified on a device |
| F12 | Medium | Hypothesis | fixed in code (2026-12-25), not verified on a device |
| F13 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F14 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F15 | High | Code | fixed in code (2026-12-25), not verified on a device |
| F16 | Medium | Code | fixed in code (2026-12-25), not verified on a device |
| F17 | Medium | Hypothesis | fixed in code (2026-12-25), not verified on a device |
| F18 | Medium | Code | fixed in code (2026-12-25), not verified on a device |
| F19 | Medium | Hypothesis | fixed in code (2026-12-25), not verified on a device |
| F20 | Low | Code | partly fixed (2026-12-25): emoji button; the `Modal` close button is a library request |
| F21 | Low | Code | fixed in code (2026-12-25), not verified on a device |
| F22 | Low | Code | fixed in code (2026-12-25), not verified on a device |
| F23 | Low | Hypothesis | fixed in code (2026-12-25), not verified on a device |
| F24 | Low | Hypothesis | open |
| F25 | High | Code | fixed in code (2026-12-25), not verified on a device |

## 6. Limits of this audit

- Static reading only: no browser, device, emulator, e2e test or build. Nothing here was observed running.
- Only the code paths of F1 and F2 were re-checked by a second reader; the other findings rest on one pass.
- Sizes are estimates; fonts, browser bars and the 106% root size on touch screens change them.
- Not reviewed line by line: auth pages beyond their shared fields, the public landing sections, metrics charts and report builder, notification pages, roles and policies screens, the CMS section forms.
- The removed image and video editors are out of scope.
- The client's phone, browser and screen are unknown, so the cause of their report is not confirmed.
- Implementation (2026-12-25): `lint`, `typecheck`, `format:check`, Vitest, `check:consistency` and `check:docs` pass. Build not run and e2e not written, by owner decision (resources). No new unit test covers these changes. Still open: F10 and F24 (need a device). Cancelling an upload cannot interrupt the first server request, only what follows it. A JPEG preview (F1) copied to the public bucket is labelled `image/webp` by `r2-storage.server.ts`.
