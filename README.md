<img src="docs/banner.svg" alt="A parcel moving through the Bodlo order journey: listed, approved, paid, shipped, delivered" width="100%">

# Bodlo

Bodlo is a marketplace for buying and selling pre-owned goods. Social media buy-and-sell groups offer no seller checks, proper search or safe payment. Here, sellers are approved before they sell, listings are reviewed before they appear, and payment goes through SSLCommerz.

**Live site:** `https://bodlo.netlify.app`
**API:** `https://bodlo-server.vercel.app/`
**Repositories:** [client](https://github.com/Ayman392/bodlo-client) and [server](https://github.com/Ayman392/bodlo-server)

## Try it

| Role | Email | Password |
|---|---|---|
| Admin | `admin@bodlo.app` | Password123! |
| Seller (approved) | `rafiq.seller@bodlo.app` | Password123! |
| Buyer | `tanvir.buyer@bodlo.app` | Password123! |

Payments run in the SSLCommerz sandbox, so no real money moves.

## What each role can do

**Buyers** search and filter listings, save a wishlist, pay online, confirm delivery, download receipts and review sellers. They can also apply to become sellers.

**Sellers** create and edit listings, ship orders, track revenue and pending shipments, and can buy like any other user.

**Admins** approve sellers and listings, manage users, categories, orders, transactions and reviews, and follow platform trends.

There is also **Bodlo Assistant**, a Gemini-powered chat that recommends items from real listings, and live messaging between buyers and sellers.

## How an order moves

1. An approved seller posts a listing.
2. An admin approves it.
3. A buyer pays, and the server verifies the payment before confirming the order.
4. The seller ships it.
5. Delivery is confirmed, and the buyer can leave one review.

## Built with

Next.js (App Router), TypeScript and Tailwind CSS on the front end. Express, MongoDB and Mongoose on the back end. BetterAuth issues JWTs, which the API verifies before checking the user's role.

### Client packages

| Purpose | Packages |
|---|---|
| Framework | `next`, `react`, `react-dom` |
| Auth and data | `better-auth`, `@better-auth/mongo-adapter`, `mongodb` |
| Interface | `shadcn`, `@base-ui/react`, `lucide-react`, `class-variance-authority`, `cn`, `tw-animate-css`, `sonner`, `border-beam` |
| Motion | `motion`, `framer-motion`, `gsap`, `@gsap/react`, `lenis` |
| Forms | `react-hook-form`, `@hookform/resolvers`, `zod` |
| Charts, receipts, chat | `recharts`, `jspdf`, `jspdf-autotable`, `pusher-js` |

### Server packages

| Purpose | Packages |
|---|---|
| API | `express`, `cors`, `helmet`, `cookie-parser`, `morgan`, `dotenv`, `zod` |
| Database | `mongoose`, `mongodb` |
| Auth | `better-auth`, `jose`, `jsonwebtoken`, `bcryptjs` |
| Services | `@google/genai`, `pusher`, `resend`, SSLCommerz (direct API, no package) |

## Run it locally

You need Node.js 20 or newer and a MongoDB database.

```bash
git clone https://github.com/Ayman392/bodlo-server
git clone https://github.com/Ayman392/bodlo-client
```

In each folder, run `npm install` and copy `.env.example` (server: to `.env`, client: to `.env.local`). Then:

- Point `MONGODB_URI` in both apps to the **same database**.
- Set `BETTER_AUTH_URL` in both apps to the client address, `http://localhost:3000`.
- Set `BETTER_AUTH_SECRET` for the client.

Start each app with `npm run dev`. The client runs on port 3000 and the API on port 5000.

To load sample data, set `SEED_ADMIN_PASSWORD`, then run `npm run seed` in the server folder. **Seeding deletes existing data.**
