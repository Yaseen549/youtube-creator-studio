# Creator Studio — Project Rules & Permanent Guidelines

These rules govern every phase of design, implementation, refactoring, and documentation for **Creator Studio**, an open-source, self-hosted, BYOK (Bring Your Own API Keys) AI-powered YouTube video preparation and publishing platform.

---

## 1. Permanent Rule Directory (`.agents/rules/`) — Always Enforced

Permanent project rules live in `.agents/rules/` and apply **automatically across every phase, API route, UI component, test, documentation update, and Git operation**. You MUST read and follow all four files before making changes:

- [`.agents/rules/architecture.md`](.agents/rules/architecture.md) — Next.js App Router + JavaScript only, SQLite (`DATABASE_PATH`), local filesystem storage (`STORAGE_PATH`), Gemini AI, YouTube Data API + Google OAuth; **no Supabase**, no mandatory external database, no SaaS assumptions.
- [`.agents/rules/security-and-secrets.md`](.agents/rules/security-and-secrets.md) — Server-side secret isolation, no `NEXT_PUBLIC_` secrets, `.gitignore` hygiene, input/file/path validation, owner auth + CSRF protection.
- [`.agents/rules/ui-language.md`](.agents/rules/ui-language.md) — Creator-friendly plain language; never expose raw env variable names, secret identifiers, or internal infrastructure jargon in the UI.
- [`.agents/rules/github-safety.md`](.agents/rules/github-safety.md) — Local commits permitted when authorized; **never `git push`, force-push, publish releases, or add a `LICENSE` without explicit user confirmation**.

If a skill conflicts with a permanent rule, **the permanent rule takes precedence**.

---

## 2. Mandatory Project Skills (`.agents/skills/`) & Activation Rules

Skills live in `.agents/skills/`. Before acting on any task in a domain below, consult the matching `SKILL.md`:

| Skill | Responsibility | Activate Automatically Before... |
|---|---|---|
| [`open-source-readiness`](.agents/skills/open-source-readiness/SKILL.md) | BYOK env config, zero personal identifiers/secrets, self-hosting setup docs, license governance | Adding/modifying env vars, config loaders, external integrations, setup docs, or branding |
| [`premium-ui-ux`](.agents/skills/premium-ui-ux/SKILL.md) | Visual identity, neutral creator-tool layout, responsive design, required component states, accessibility | Creating or modifying any UI page, layout, component, or styling |
| [`ai-first-experience`](.agents/skills/ai-first-experience/SKILL.md) | Grounded AI workflows, structured outputs, factual accuracy, manual-edit protection, real progress states | Designing or modifying AI prompts, schemas, content analysis, metadata generation, or thumbnail ideas |
| [`creator-workflow`](.agents/skills/creator-workflow/SKILL.md) | Direct `Select Video -> Generate Metadata -> Review & Edit -> Publish or Schedule` flow | Designing or changing navigation, dashboard entry points, video import, drafts, or publishing screens |
| [`plain-language-product`](.agents/skills/plain-language-product/SKILL.md) | Creator-friendly copy free of raw infrastructure jargon in ordinary UI | Writing any user-facing label, button, helper text, banner, status message, or error state |
| [`publishing-safety`](.agents/skills/publishing-safety/SKILL.md) | Explicit confirmation, default-Private privacy, OAuth vs. API-key separation, duplicate prevention, safe retries | Implementing or modifying Google OAuth flows, uploads, thumbnail attachment, scheduling, or retries |

---

## 3. SQLite Migration & Schema History Rules

1. **Migration source of truth:** Versioned SQLite migrations live in [`src/lib/db/migrations.js`](src/lib/db/migrations.js) and execute automatically in ascending version order via [`src/lib/db/initialize.js`](src/lib/db/initialize.js), tracked in the `schema_migrations` table.
2. **Migration-first changes:** Never alter SQLite tables without adding a new versioned migration and updating `docs/DATABASE_SCHEMA.md` and `docs/DATABASE_CHANGELOG.md`.
3. **Immutable applied history:** Never silently edit an already-released migration; append a new migration version to modify existing structures.
4. **Local-only database access:** All SQLite queries run strictly on the server with parameterized statements and transactions where atomicity is required.

---

## 4. Permanent Product Experience Rules

1. **One primary action:** The main dashboard prominently features **Create a New Video** so the creator can start immediately without navigating settings menus.
2. **The central workflow:** Build the core creation experience around:
   `Select Video -> Generate Metadata -> Review & Edit -> Publish Now / Schedule / Save as Draft`
3. **AI does the repetitive work:** Clicking **Generate Metadata** automatically analyses the video/script and populates title options, short/long descriptions, hashtags, search tags, category, playlist suggestion, thumbnail text/concept, pinned comment suggestion, and audience suggestion. Never invent facts missing from the source material; ask clearly when context is missing.
4. **Clear publishing & scheduling controls:**
   - Offer **Publish Now**, **Schedule**, and **Save as Draft** as primary actions.
   - Keep **Privacy** (`Private`, `Unlisted`, `Public`) visually and conceptually separate from **Scheduling** (date, time, editable user timezone). Default privacy to `Private`.
   - Keep `IMAGE_PROVIDER=none` initially; support manual thumbnail upload, preview, and validation.
   - Require a compact confirmation summary before any upload begins.
5. **Uncluttered interface:** Hide infrequent technical or advanced controls inside collapsible Advanced Settings sections.
6. **Truthful, plain-language feedback:** Show real progress states and never expose raw technical internals in ordinary UI copy.
7. **Preserve user control:** Every generated field is editable and individually regeneratable. Never overwrite manual edits without explicit confirmation. Support safe retries without creating duplicate YouTube videos.
