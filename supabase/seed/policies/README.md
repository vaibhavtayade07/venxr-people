# HR policies for the policy bot

Put one file per policy here as `.md` or `.txt` (e.g. `leave-policy.md`, `wfh-policy.md`).
The first `# Heading` line becomes the title. PDFs and Word files: convert to text first.

Then load them: `cd supabase/seed && npm run policies`. Re-run after any edit; removed files are removed from the bot.

Policy files are gitignored (company-internal). Only this README is committed.
