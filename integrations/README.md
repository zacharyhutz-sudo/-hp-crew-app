# Connect Ella to HP Crew

Use a private OpenClaw gateway owned by the person managing the schedule. Run these commands under the same operating system account as the gateway. The plugin is limited to requests marked as owner requests, with group, channel and subagent session markers filtered out. Keep the gateway and its chat allowlist restricted to trusted people. Only use this integration in private messages. Schedule data, including site addresses and assignment notes, may reach your model provider.

## Install once

1. Extract Ella-HP-Crew.zip on the gateway computer. In Terminal, open the extracted Ella-HP-Crew directory containing setup.mjs and hp-crew. Run the following commands.

   ```sh
   openclaw --version
   openclaw agents list
   openclaw plugins install ./hp-crew
   ```

2. Note Ella's **agent ID**. A gateway with a single default agent typically uses `main`. The plugin was installation-tested on OpenClaw 2026.12.18. Review the local plugin source and confirm the install prompt. If the CLI specifically requests --force for this trusted local path on a first install, check that hp-crew is not already installed and run `openclaw plugins install ./hp-crew --force`. Review any capability prompts individually. Never override a security scan failure.
3. In HP Crew, open the sidebar (More on mobile), choose your name, then **Integrations → Ella → Manage**. Only active approvers can manage this. Generate a key. This leaves access off. Keep the screen open. The key is shown for two minutes.
4. Run `node setup.mjs`. Enter the agent ID, then paste the new key at the hidden prompt and press Enter. Don't paste it into an AI chat, text, email, or command line. Clear your clipboard. The helper writes the key to ~/.hp-crew/ella.json under the gateway user account. Protect this file and use a private gateway. To replace a key, repeat steps 3 and 4.
5. Hide the key and choose **Read only**. Run these commands.

   ```sh
   node check.mjs
   openclaw gateway restart
   openclaw plugins inspect hp-crew --runtime
   ```

   If you start the gateway manually, restart it as you normally would. The local check reads the schedule and prints only connection status. Confirm the runtime reports no load error. If the gateway uses a plugin or tool allowlist, include hp-crew and its tools hp_crew_schedule and hp_crew_change for Ella only. Keep owner verification enabled.
6. Start a fresh private owner chat with Ella. Ask “Use hp_crew_schedule to tell me who is working tomorrow. Make no changes.” Compare the result to the schedule board. If the local check passes but Ella cannot use the tools, check the gateway account, agent ID, owner identity, runtime inspection and tool allowlist.
7. Select **Review every change**. Ask Ella to submit a real, intended change. Refresh Activity & approvals, inspect the before and after values and approve or reject. Refresh the schedule board after approval. No crew texts are sent by this integration.
8. Select **Read & write** when ready for direct single changes. Removals, requests with multiple changes, employee swaps, changes to acknowledged shifts, and requests within 60 seconds of an automatic write still require approval. Ask Ella to send related changes together. Separate calls outside that window are separate actions. Approval requests expire after 24 hours. Conflicts are checked at execution, including approval. The whole batch must succeed. Ambiguous same-day times can block changes. Use the regular schedule board to resolve conflicts.

## Control and recovery

- **Off** pauses access. **Revoke key** disconnects Ella. Changing modes, rotating or revoking a key cancels pending requests. Remove the local credential after permanent disconnection.
- Use **Refresh** to see pending changes. **Undo** reverses an applied request if the shifts still match, are current or future, and do not conflict. Later edits or acknowledgements block undo.
- All dates and times use America/New_York. Reads cover up to 31 days at a time, up to 90 days back and 366 days ahead. Changes are restricted to today through 366 days ahead, at most 25 per request.
- The API exposes active employee names, active job numbers, titles, addresses and related assignments. Assignment notes are visible. It does not provide payroll, timecards, financial fields, access codes or user management.
