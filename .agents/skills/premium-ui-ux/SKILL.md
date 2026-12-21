---
name: premium-ui-ux
description: >-
  Visual identity, layout hierarchy, component quality, and interaction standards
  for Creator Studio. Read before creating or modifying any UI page, layout,
  component, or styling.
---

# Premium UI/UX Standard

Creator Studio must look and feel like a focused, modern creator studio tool — calm, structured, fast to scan, and dependable — never like a noisy admin panel or generic gradient template.

## Visual & Layout Principles

1. **Creator-tool aesthetic:**
   - Clean neutral surfaces (subtle off-white/slate light mode or crisp dark studio surfaces if themed, with high-contrast legible text).
   - Hairline borders (`1px`) and soft, minimal elevation rather than heavy drop shadows.
   - Strong typographic hierarchy: clear page titles, scannable section headers, tabular numbers (`tabular-nums`) for durations, file sizes, resolutions, and upload percentages.
2. **Self-hostable channel identity:**
   - Display neutral studio branding (`Creator Studio`) until the owner connects their own YouTube channel; once connected, render the connected channel's title, handle, and avatar dynamically.
   - Never hardcode personal creator names or channel handles into components.
3. **Focus and restraint:**
   - Avoid excessive gradients, heavy glassmorphism, decorative animations, or controls that perform no real action.
   - Every button, badge, tab, and input must map to a genuine capability.
   - Keep infrequent options inside an expandable **Advanced Settings** section so primary screens remain calm.
4. **Responsive behavior:**
   - Desktop-first two-column or workspace layouts where preview + metadata + publishing controls are scannable without endless scrolling.
   - Cleanly collapses to a single-column stack on tablet and mobile without clipped controls or horizontal overflow.

## Required Component States

Every reusable component and view must explicitly handle:

- **Empty state:** Clear next step (e.g., drag-and-drop video prompt with supported format note).
- **Loading / In-progress state:** Real step-by-step progress or calm skeleton placeholders, never fake percentages.
- **Success state:** Crisp confirmation with the resulting next action (e.g., clickable YouTube link and copy button).
- **Error state:** Clear explanation in plain language plus an actionable recovery control (e.g., **Try again**, **Reconnect YouTube**, **Edit details**).

## Accessibility & Micro-interactions

- Keyboard-accessible buttons, dialogs, tabs, and dropdowns with visible focus rings.
- Minimum readable contrast (`>= 4.5:1` for body text).
- Smooth, brief state transitions (`150ms–200ms`) for drawers, modals, and status updates.
- Clear status pills with both colour and text/icon (never colour alone).
