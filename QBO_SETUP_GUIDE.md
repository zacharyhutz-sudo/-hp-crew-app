# QuickBooks Online (Sandbox → Production) Setup Guide

Follow these steps after running `005_qbo_and_margin_schema.sql` in Supabase and pushing `hp-crew-app-qbo-margin-patch.zip` to GitHub.

## Step 1: Create Your Free Intuit Developer App (Sandbox)
1. Sign in at **https://developer.intuit.com** (you can use an Intuit account).
2. Click **Dashboard → Create an app → QuickBooks Online and Payments**.
3. Name the app (e.g., `HP Home Improvements Crew Sync`) and select the **`com.intuit.quickbooks.accounting`** scope.
4. Open **Keys & credentials (Development / Sandbox)** and copy:
   - **Client ID**
   - **Client Secret**
5. Under **Redirect URIs**, add your Netlify callback URL:
   - `https://hpcrewapp.netlify.app/api/qbo-callback`
6. Under **App Settings → Reconnect URL** (required by Intuit's refresh-token policy), enter:
   - `https://hpcrewapp.netlify.app`
7. Click **Save**.

## Step 2: Add QuickBooks Environment Variables in Netlify
In **Netlify → Site configuration → Environment variables**, add these **server-only** variables (do NOT prefix with `VITE_`):

| Variable | Value |
| :--- | :--- |
| `QBO_ENV` | `sandbox` *(change to `production` later when live)* |
| `QBO_CLIENT_ID` | Your Intuit Development Client ID |
| `QBO_CLIENT_SECRET` | Your Intuit Development Client Secret |
| `QBO_REDIRECT_URI` | `https://hpcrewapp.netlify.app/api/qbo-callback` |
| `QBO_DEFAULT_PAYMENT_ACCOUNT_ID` | *(Optional, for pushing Purchases)* QBO Bank/Credit Card Account ID |
| `QBO_DEFAULT_EXPENSE_ACCOUNT_ID` | *(Optional, for pushing Purchases)* QBO Job Supplies Expense Account ID |

Trigger a fresh Netlify deploy so the new functions pick up the variables.

## Step 3: Connect & Test Against Your Intuit Sandbox Company
1. Sign in to `hpcrewapp.netlify.app` as an **Approver**.
2. Open the left sidebar → **Payroll & Admin → QuickBooks**.
3. Click **Connect QuickBooks Online** and authorize your Intuit Sandbox company.
4. Once redirected back with a green **Connected (sandbox)** badge:
   - Click **Load QBO Employees** and map each crew member to their QBO Employee record.
   - Click **Pull Accepted Estimates Now** to verify accepted QBO Estimates automatically import into **Jobs** (with QBO Estimate #, address, and contract total).
   - *(Automatic sync also runs every 30 minutes via `qbo-scheduled-pull.ts`.)*
   - Approve a test shift in **Time review**, then click **Push Approved Time** and confirm the `TimeActivity` appears in QuickBooks Sandbox.
5. Open **Payroll & Admin → 30% Margin**, enter sample hourly labor costs, and verify each job's live margin % and `< 30%` alerts calculate cleanly.

## Step 4: Switch to Production (HP Home Improvements Live QBO Plus)
1. In the Intuit Developer Portal, open **Keys & credentials (Production)** and complete Intuit's short production questionnaire (select single-company / private internal app).
2. Add the same Redirect URI (`https://hpcrewapp.netlify.app/api/qbo-callback`) and Reconnect URL under **Production**.
3. In Netlify Environment Variables, update `QBO_ENV=production` and replace `QBO_CLIENT_ID` and `QBO_CLIENT_SECRET` with your **Production** keys, then redeploy.
4. Have the owner click **Reconnect QuickBooks Online** once and authorize HP Home Improvements' live QBO Plus company.
