# GitHub and Repository Safety Rules (Permanent)

**Purpose:** Keep repository publishing and remote history strictly under user control.

## Mandatory Rules

- Local Git operations (`git status`, `git diff`, `git add`, `git commit`) are permitted when required by the task.
- Creating local commits does not require permission when the task authorizes them.
- **Never execute `git push` without explicit user confirmation.**
- **Never force-push without explicit user confirmation.**
- **Never publish GitHub releases, packages, or repository contents without explicit confirmation.**
- **Never create or publish a public repository without explicit confirmation.**
- Always inspect `git status` and staged files before committing.
- Verify that secrets, `.env.local`, SQLite databases, uploaded videos, and private assets are excluded before committing.
- A previous approval to initialize Git or commit locally does not authorize pushing.
- If publication is appropriate, prepare everything locally and ask the user before proceeding.
- Never choose or commit an open-source `LICENSE` file without explicit user approval.
