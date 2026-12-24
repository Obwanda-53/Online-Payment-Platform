# Haven Resident Payments

[Open the live Haven app](https://online-payment-platform-o41g.vercel.app/)

Resident login/dashboard with Supabase Auth, persisted payment history, and a server-side Safaricom Daraja STK Push endpoint. Daraja and Supabase credentials are never placed in browser code.

## Setup

1. Create a Supabase project and run [`supabase/schema.sql`](./supabase/schema.sql) in its SQL editor.
2. In Supabase Auth, configure allowed signup and the production site URL/redirect allowlist. Email confirmation is currently disabled, so residents can sign in immediately after signup. New accounts start with a zero rent balance and no unit; assign each resident's `property_name`, `unit_number`, and `rent_balance` in `public.profiles` using a trusted administrator account.
3. Create a Safaricom Daraja app and configure its shortcode, passkey, and a public HTTPS callback URL ending in `/api/mpesa/callback`. Start with sandbox credentials.
4. Copy `.env.example` to `.env` for local development and fill in the values. Set the same variables in the deployment platform:
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are public client settings.
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are server-only. Never expose the service-role key.
   - `DARAJA_ENV` is `sandbox` or `production`; `DARAJA_TRANSACTION_TYPE` is `CustomerPayBillOnline` (Paybill) or `CustomerBuyGoodsOnline` (Till). The remaining `DARAJA_*` values are server-only.
5. Install dependencies, build, and deploy:

```sh
npm install
npm run build
npx vercel login
npx vercel
npx vercel --prod
```

The callback must be reachable over HTTPS by Safaricom. Use production Daraja credentials only after the business shortcode, callback, and account are approved and tested.

## Payment behavior

Residents sign in or create an account, see only their own profile and payment history, and can request an STK Push for an amount within their assigned balance. The API verifies the Supabase session, reserves the amount in the database, and starts the Daraja request. The public callback does not trust callback-supplied payment status: it queries Daraja before confirming a payment and reducing the balance. Definitively rejected requests are recorded as failed; requests with an ambiguous provider/network outcome remain pending and reserve their amount until they can be reconciled.

New users must be assigned a real resident balance by an administrator before they can pay. The demo does not include an administrator dashboard or property-management integration. Never treat a client-side message as proof of payment, and never ask residents to provide their M-Pesa PIN to the site.

## Admin access

The sign-in page has a separate Administrator tab. Admin accounts are owner-provisioned; public admin self-registration is intentionally disabled. Create or invite the account through trusted Supabase administration and set its `app_metadata.role` to `admin`. Do not put this role in user-editable metadata or expose the service-role key. The current admin page verifies access but does not provide resident-management tools.

## Local development

Vercel's local development server runs both the static build and API functions:

```sh
npm run build
npx vercel dev
```

Opening the HTML file directly does not run the authentication or payment APIs.