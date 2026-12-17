# Homeowner portal rollout

Apply 20261216_home_project.sql once, after 20261216_home_requests.sql. The migration moves the existing request handler into the private schema and wraps it with the same public signature and service-only permissions. Keep both functions. Existing invitations, sessions, sharing choices and submissions remain in place.

## Sharing a job

Open Jobs → Customer portal → Share. Review phase names, dates and the target finish before enabling the timeline. Enabling team sharing includes current and future eligible work orders on that job. Review company and trade names before sharing. Check Preview.

Preview each job file for personal details, including contact information in the file itself. Choose a milestone for a progress photo if desired. Sharing uses the original private file. Unsharing removes portal access. Signed links expire after one minute.

QuickBooks estimates are read on opening the estimate panel for a linked job. Check the customer and project before publishing a dated summary. A summary is a snapshot. To replace it, unshare the old one and share again. Manual estimates and synced invoices remain separate.

Save an existing form or selection as a template. The title and questions or choices are available to all approvers across jobs. Keep names and project-specific details out of templates. Answers and attachments are excluded.

## Optional emails

Configure the following Netlify production function variables, then redeploy.

- RESEND_API_KEY holds the sending key for the Resend account.
- HP_ALERT_FROM holds an address on a verified sending domain.
- HP_PORTAL_ORIGIN is the canonical HTTPS site origin without a path.

Set these only in the production context. Keep the key out of Vite and the repository. The home-alerts scheduled function checks for pending mail every five minutes. Check the Netlify function logs for failed delivery. Each message has a stable retry key, with up to five attempts within 23 hours. Delivery goes to a single recipient. Emails contain a generic prompt and the site address without a sign-in token.

Each approver can opt in for each job under Email alerts using a confirmed account address. A homeowner with an email on file can opt in at the bottom of that project's home screen. Editing a homeowner resets their opt-in. Alerts cover customer submissions for staff, plus shared items, published overviews and changed invoice snapshots for homeowners. Changes to schedules and team lists appear inside the portal.

## Verification

Run npm run build and node tests/home-alerts.cjs. Run node tests/home-project.mjs with @electric-sql/pglite installed locally. The tests use local data and simulated providers. For live smoke tests use a designated test project with owner-controlled email addresses, confirm both opt-outs, and revoke the test invitation when complete.
