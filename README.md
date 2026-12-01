# Run DriveFlow with MongoDB, Google, and Stripe

The React app and assets live in frontend/. The Express API, Mongoose models, and seed script live in backend/. Shared inventory seed data and rental rules live in shared/.

Run npm commands from the project root. Copy backend/.env.example to backend/.env if the file is missing. Keep backend/.env local.

- Set MONGODB_URI to a MongoDB database you control. Use a dedicated development database for test bookings and documents.
- Set APP_URL to the exact browser origin. Use http://localhost:5173 for the Vite development UI or http://localhost:3000 to test the built app served directly by Express. Set an HTTPS origin in production.
- Set PORT if Express should use a port other than 3000.
- Generate DOCUMENT_ENCRYPTION_KEY with this command and store the result as a 64-character hex string. Keep the key backed up separately from MongoDB because it protects stored identity documents.

    node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"

Install npm dependencies and seed the 35-car fleet. The seed inserts missing cars and preserves existing records.

    npm install
    npm run seed

Run the API and UI in separate terminals.

    npm run server
    npm run dev

Open http://localhost:5173. To serve the built frontend and API together, set APP_URL to the Express browser origin, run npm run build, then npm start.

## Google sign-in

Create an OAuth Web application in Google Cloud. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env. Register this exact authorized redirect URI for the Vite development origin.

    http://localhost:5173/api/auth/google/callback

If Express serves the local build on port 3001, set APP_URL to http://localhost:3001 and register http://localhost:3001/api/auth/google/callback. Restart Express after updating backend/.env. For production, register the same path under the deployed APP_URL. If the Google app is in testing mode, add the Google accounts that should have access as test users. Google sign-in uses the verified Google identity and sends no DriveFlow email code. Existing Gmail accounts can link automatically. For other existing email addresses, sign in first and choose Connect Google in the profile.

## Stripe Checkout

Set matching Stripe test keys in STRIPE_SECRET_KEY and STRIPE_PUBLISHABLE_KEY. DriveFlow accepts test keys only. The payment step embeds Stripe's card form, and the return page verifies payment directly with Stripe. To receive webhook updates, run Stripe CLI and set STRIPE_WEBHOOK_SECRET to the signing secret printed by that listener.

    stripe listen --events checkout.session.completed,checkout.session.expired,refund.created,refund.updated,refund.failed --forward-to localhost:3000/api/stripe/webhook

For production, register the webhook path /api/stripe/webhook on the Express host and use the endpoint signing secret from the Stripe Dashboard. Checkout charges PKR on the site's Stripe account. Fleet bookings are marked paid only after the server verifies the Checkout session. Use sample identity files during testing.

Stripe merchant accounts require a business in a [supported country or region](https://stripe.com/global). Check that the Stripe account supports [PKR presentment](https://docs.stripe.com/currencies) for test checkout.

Contacts and rental extension requests are stored in MongoDB. They can be read by operations staff with database access. Card details go directly to Stripe. Customer payments are collected by the site's Stripe account.

## Email verification

Set EMAIL_USER to the sending Gmail address and EMAIL_PASS to its Google app password in backend/.env. The signup code expires after 10 minutes. An email signup is saved to the Users collection only after a valid code is submitted. Verification does not sign the user in. Existing password accounts without a verification timestamp must verify on their next login. Google sign-in uses Google's verified email claim.

## Vendor booking confirmation

New paid card bookings and Pay on Arrival requests wait for vendor approval. An authorized vendor opens /vendor/bookings to confirm rides assigned to its profile.

Grant access to an existing verified account from the project root:

    npm run vendor:grant -- lahore-1 vendor-owner@example.com

Replace the example slug and email with the actual vendor profile and account. Already-confirmed historical rides retain their status.

Customers can request a schedule change at least 30 minutes before the existing and proposed pickup times. An authorized vendor approves or declines the request. Approval moves the reservation only if the car is available and keeps the original duration and price.

After confirmation, vendors update dispatch, arrival, OTP verification, ride start, completion and payment settlement in order. Only the customer can retrieve the ride OTP after arrival. A customer can review a tracked ride once payment is settled.

## Fleet and vendor metadata

The fleet seed supplies baseline transmission, AC and luggage capacities for the sample cars. Update their MongoDB records with the specifications of actual vehicles. The availability selector checks a 24-hour rental window in Pakistan time.

After checking a real vendor's details, mark its non-sample profile verified from the project root:

    npm run vendor:verify -- <vendor-slug>

## DriveFlow chatbot

Open the chat icon at the bottom right of the homepage. The chatbot uses the DriveFlow knowledge in
shared/assistantKnowledge.js and opens the fleet or
booking picker when needed. A booking lookup requires the signed-in booking owner.
Conversation history stays in the current page and New Chat clears it.

The built-in guide answers common questions in English or Roman Urdu. The chatbot reads the public MongoDB catalog for current cars, prices, ratings, vendor profiles, and date-and-time availability. For example, ask for Lahore automatics under PKR 8,000, Maniya Motors contact details, or cars in Islamabad on 2027-01-15 at 10:00 PKT.
Set OPENAI_API_KEY in backend/.env for generated replies to other questions and for travel tips.
OPENAI_MODEL defaults to gpt-4.1-mini. Restart the backend after updating the
configuration. Without a key, the chatbot answers supported topics from its
DriveFlow knowledge and can still open the same tools.

## Administration

Grant access to an existing verified DriveFlow account with `npm run admin:access -- <verified-email>`. For revocation, add `revoke` after the email. Sign in and open **Admin Panel** or visit `/admin`. The server checks the administrator role on every request. CNIC files and ride OTPs are not visible in the admin panel.

## Deploy on Vercel

Use the repository root as the Vercel project root. The Vite build serves the
frontend and the Node function serves /api on the same domain. GitHub stores the
source and Vercel runs the backend.

Add production variables from backend/.env.example in Vercel project settings.
Set APP_URL to the production HTTPS origin and use a MongoDB Atlas connection
that the Vercel function can reach. Keep the document encryption key consistent
with the data already stored in that database. Set a random CRON_SECRET for the
daily reservation reconciliation job. Checkout also reconciles the selected
car on demand.

For Google sign-in, register the production origin and the callback path
/api/auth/google/callback on the Google OAuth web client. Point Stripe test
webhooks to /api/stripe/webhook and use the signing secret for that endpoint.
The app currently uses Stripe test mode.
