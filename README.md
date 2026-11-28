# HP Home Improvements — Crew Management App (Phase 1 / v1.0)

Bilingual (`EN / ES`), mobile-first Progressive Web App for crew scheduling, time tracking, and Friday payroll exports.

## Stack
- **Frontend:** React + TypeScript + Vite (Installable PWA)
- **Hosting & Serverless Functions:** Netlify (`netlify/functions/`)
- **Database & Auth:** Supabase PostgreSQL + Row-Level Security + Free Phone/PIN & Texted Magic-Link Auth

## Quick Start
1. Run `supabase/migrations/001_initial_schema.sql` in your Supabase SQL Editor.
2. Push this repository to GitHub and connect it to Netlify.
3. Configure environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SITE_URL`).
4. Seed your first approver account, then add the remaining crew members directly from the Team tab.
