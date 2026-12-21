---
name: creator-workflow
description: >-
  End-to-end UX flow rules keeping the creator journey direct and uncluttered.
  Read before designing or changing navigation, dashboard entry points, video
  import, metadata review, drafts, or publishing screens.
---

# Creator Workflow

The entire product revolves around getting a finished video from the creator's device onto their connected YouTube channel with minimum friction and maximum clarity.

## Primary Workflow Sequence

Always preserve this direct four-step progression on the main creation workspace:

**Select Video -> Generate Metadata -> Review & Edit -> Publish or Schedule**

1. **Dashboard entry point:**
   - Prominent **Create a New Video** call-to-action above the fold.
   - Show dynamic YouTube channel connection status, recent drafts, upcoming scheduled videos, and recent published videos at a glance.
   - Never force a creator through setup screens before they can prepare a video locally; require the YouTube channel connection only when publishing, and surface missing BYOK setup clearly on Connections (`/integrations`).
2. **Step 1 — Select Video & Context:**
   - Drag-and-drop or browse local MP4 file, immediately inspect video preview and key specs (duration, resolution, FPS, aspect ratio, file size).
   - Attach or paste the script (or brief topic context) right alongside the video.
3. **Step 2 — Generate Metadata:**
   - One click on **Generate Metadata** populates all metadata fields and thumbnail ideas.
4. **Step 3 — Review & Edit:**
   - Creator picks from title options (3+ suggestions), tweaks descriptions, tags, hashtags, category, playlist suggestion (manual assignment in v1), pinned comment, and attaches/previews the thumbnail.
   - Non-essential settings stay tucked in **Advanced Settings**.
5. **Step 4 — Publish, Schedule, or Save as Draft:**
   - Three clear actions: **Publish Now**, **Schedule**, **Save as Draft**.
   - Keep Privacy (`Private`, `Unlisted`, `Public`) separate from Scheduling (`Date`, `Time`, `Timezone`).
   - Show live upload/processing status and the final clickable YouTube URL once confirmed.
