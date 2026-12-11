# HR policies for the policy bot

Put one file per policy here as `.md` or `.txt` (e.g. `leave-policy.md`, `wfh-policy.md`).
The first `# Heading` line becomes the title. PDFs and Word files: convert to text first.

Optional header at the very top, for the Policies screen:

```
---
category: time_off        # time_off | money | conduct
effective: 2026-12-01
---
```

Editing a file and re-running the loader makes a new version (shown as v2, v3 … with the old ones kept).
Without `effective:`, a changed policy takes today's date.

Then load them: `cd supabase/seed && npm run policies`. Re-run after any edit; removed files are removed from the bot.

Policy files are gitignored (company-internal). Only this README is committed.
