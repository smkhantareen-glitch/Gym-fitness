# Yahya Fitness — Gym, Boxing & Karate Management App

Production-ready **PC Web / PWA + Android APK (Capacitor)** management console for **Staff & Owners**, backed by **Supabase** (Auth, PostgreSQL with strict Row-Level Security, Storage bucket `member-photos`) and **Dexie.js** (IndexedDB offline cache + duplicate-safe UUID `client_sync_id` sync queue).

## Key Features
1. **Auth & Role Routing (RLS-Enforced)**
   - Supabase Email/Password Auth with `profiles` role mapping (`owner` vs `staff`).
   - **Owner**: Full access across **Gym**, **Boxing**, and **Karate** + header switcher + Expenses + Profit/Loss + Branding Settings.
   - **Section Staff**: Automatically locked to their assigned section on both UI and PostgreSQL RLS policies.
2. **Members (Optimized for 4,000+ Records)**
   - Server-side `pg_trgm` indexed search (`full_name`, `phone`, `member_code`), 50 rows/page pagination, and status filters (`Active`, `Due Soon`, `Frozen`, `Expired`).
   - PC webcam & mobile camera capture with client-side **300×300 WebP (~25–35KB)** compression before uploading to Supabase Storage bucket `member-photos`.
   - **Bulk Excel/CSV Import Wizard** (SheetJS) with interactive column mapping, duplicate phone & member code preview before insert, downloadable sample `.xlsx`, and batched insertion.
3. **Plans, Fees & Freeze/Hold**
   - Monthly / Quarterly / Annual plans, admission fees, personal training (PT) add-ons, discounts, partial & due payments.
   - One-click **Freeze / Unfreeze** tracking `frozen_days` and extending `end_date` accurately via atomic Postgres RPCs (`freeze_member`, `unfreeze_member`).
4. **Fast Manual Attendance (<200ms)**
   - Local Dexie IndexedDB lookup showing 300×300 member photo, Active/Expired/Frozen/Due Soon badge, red Due Amount warning banner, and one-click **Mark Present**.
   - Offline-first queue using UUID `client_sync_id` with automatic duplicate-safe `upsert(..., { onConflict: 'client_sync_id' })` when back online.
5. **Thermal Receipts (58mm / 80mm) & Zero-Cost WhatsApp**
   - Dedicated `@media print` thermal layout supporting both **58mm** and **80mm** rolls.
   - One-click **Send on WhatsApp** (`wa.me` links) for payment receipts and due/expired fee reminders.
6. **Extra Modules**
   - **Lockers Grid** (Available / Assigned / Maintenance).
   - **Supplements & Gear POS** with automatic atomic stock deduction (`record_pos_sale` RPC).
   - **Expenses & Owner Profit/Loss Report** (`Fee Revenue + POS Sales - Expenses`, filterable by month & section, Excel export).
   - **Branding Settings** (Gym Name, Logo, Accent Color, Receipt Footer, Currency, WhatsApp Country Code).

---

## Setup Guide

### 1. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your Supabase project credentials (never commit `.env`):

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

> **Note:** If `.env` is not configured yet, the app launches with a clearly badged **Local Offline Preview (IndexedDB)** option on the login screen so you can test Owner vs Section Staff flows immediately.

### 2. Initialize Supabase Database & Storage
Run the SQL files in Supabase **SQL Editor** in order:
1. `supabase/migrations/001_initial_schema.sql` — creates all tables, `pg_trgm` indexes, RLS policies, atomic RPCs, and the `member-photos` Storage bucket.
2. `supabase/migrations/002_harden_function_privileges.sql` — locks trigger `search_path` and revokes `anon`/`PUBLIC` execute rights on all `SECURITY DEFINER` RPCs.
3. `supabase/seed.sql` — seeds clean starter plans, lockers, and supplements (zero fake members/payments/expenses).
4. **Before Client Handover (Optional):** run `supabase/cleanup_seed.sql` to safely remove only the starter seed rows while keeping your schema, RLS, branding, and staff profiles intact.
5. Create your Owner and Section Staff users in **Supabase Auth → Users**, then insert their rows into `public.profiles` (template at the bottom of `supabase/seed.sql`).

### 3. Run Locally (Web / PWA)
```bash
bun install      # or: npm install
bun run dev      # or: npm run dev
bun run build    # production build + PWA service worker
bun run test     # run Vitest unit tests
```

### 4. Build Android APK (Capacitor — Staff/Owner Only)
```bash
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
Then build a signed release APK/AAB in Android Studio (ensure `CAMERA` and `INTERNET` permissions are present in `android/app/src/main/AndroidManifest.xml`, added automatically by `@capacitor/camera`).
