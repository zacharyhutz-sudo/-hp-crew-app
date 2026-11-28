-- ============================================================================
-- Run this ONCE after creating your first Auth user (Owner / Approver) in:
-- Supabase Dashboard -> Authentication -> Users -> Add user -> Create new user
-- Email: <10digitphone>@crew.hp.internal  (example: 5551234567@crew.hp.internal)
-- Password: <6-digit PIN>
-- Check "Auto Confirm User"
-- Then paste that User UID below and run this query.
-- Once signed into the app, add remaining approvers, office, and crew
-- directly inside the app's Team tab.
-- ============================================================================

INSERT INTO public.profiles (id, full_name, phone_e164, role, preferred_lang, is_active)
VALUES (
  'PASTE-OWNER-AUTH-USER-UUID-HERE',
  'Owner Name',
  '+15550000000',
  'approver',
  'en',
  true
)
ON CONFLICT (id) DO UPDATE SET role = 'approver', is_active = true;
