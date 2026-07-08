Spawn the global `doc-keeper` custom subagent to update documentation for the latest commit.

The subagent must:
- Inspect the latest commit with `git show --stat --oneline HEAD` and `git show --name-only --format= HEAD`.
- Read the changed files relevant to documentation.
- Update `README.md` when committed behavior, commands, setup, tools, project structure, configuration, or user-facing capabilities changed.
- Update `AGENTS.md` when durable repository conventions, validation commands, project layout, or agent workflow expectations changed.
- Update any active implementation plan document currently being implemented, especially files under `docs/superpowers/plans/`.
- Keep edits focused. Do not rewrite docs for style alone.
- Do not edit generated files.
- Do not commit changes; the Git hook will stage and commit documentation edits after this run.
- If no documentation updates are needed, leave the working tree unchanged and say so.

