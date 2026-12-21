---
name: ai-first-experience
description: >-
  Interaction, truthfulness, BYOK provider abstraction, and user-control
  standards for all AI-powered features in Creator Studio. Read before
  implementing or modifying AI prompts, schemas, content analysis, metadata
  generation, or thumbnail concepts.
---

# AI-First Experience

AI is the core time-saver of Creator Studio: it eliminates repetitive metadata writing while keeping the creator firmly in editorial control, powered by the self-hoster's own server-side AI credentials (BYOK).

## Core Principles

1. **Discoverable AI actions:**
   - Use clear, action-oriented labels: **Generate Metadata**, **Generate with AI**, **Regenerate**, and **AI Suggestions**.
   - Place the primary **Generate Metadata** action immediately next to the video preview and script/context area.
2. **BYOK Provider Abstraction & Honest Readiness:**
   - Read AI credentials (`GEMINI_API_KEY`, `GEMINI_MODEL`, `AI_PROVIDER`) exclusively on the server.
   - If the AI provider key is missing, preserve all user inputs and guide the owner cleanly to configure their server AI key rather than mocking AI output.
3. **Real, stage-accurate progress:**
   - Display genuine processing stages returned by the workflow (e.g., *Reading your script...*, *Analysing video details...*, *Generating title, description, and tags...*).
   - Never run fake timers, simulated progress bars, or placeholder animations pretending AI is working.
4. **Ground truth & zero hallucination:**
   - Prioritize source material in strict order:
     1. Associated script
     2. User-provided topic & context
     3. Extracted video metadata
     4. Audio transcription (when needed)
     5. Video frame analysis (when needed and supported)
   - Never invent facts not present in the source material. If context is insufficient (for example, no script and no topic note), prompt the creator cleanly to add a brief description or script before generating.
   - Adapt cleanly to Shorts and standard videos across creator niches (educational explainers, science, tech, coding, facts, fiction/fan theories) and explicitly distinguish official canon from fan theories or speculation when fictional lore is detected.
5. **Suggestions vs. confirmed edits:**
   - Clearly label AI-generated content as suggestions until reviewed or edited.
   - Every field (titles, short/long description, hashtags, tags, category, playlist, thumbnail text/concept, pinned comment, chapters) must be editable.
   - **Never silently overwrite manual edits.** If the user edits a field and then clicks **Regenerate All** or **Regenerate**, ask for confirmation or update only unedited fields unless explicitly confirmed.
   - Support single-field regeneration without discarding edits in other fields.
6. **Actionable error recovery:**
   - If the AI response is malformed, incomplete, or rate-limited, preserve the user's existing inputs, show a plain-language message, and offer **Retry** or manual editing.
