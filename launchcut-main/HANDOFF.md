# Handoff: take payments with Razorpay and go live

## Goal

A visitor clicks "Order a video for $149", pays **149 USD** through Razorpay, and enters their product's URL while paying. The owner sees each order, with its product URL and email, in Razorpay. The site is live on a public domain.

This is a 14-day paid test. Keep it simple: no accounts, database or custom backend unless Option B below is chosen.

## How the page is wired today

Everything is in `site/index.html`. Near the bottom of the file:

```js
const CHECKOUT_URL = "";   // Razorpay Payment Page URL
const CONTACT_EMAIL = "";  // shown in the footer as "Questions? <email>"
```

- While `CHECKOUT_URL` is empty, the page is in **preview mode**: a banner says checkout isn't connected, the main order button is disabled, and the other order buttons scroll to the pricing section.
- When `CHECKOUT_URL` holds an `https://` URL, the banner hides and **every** "Order a video" button (`[data-order]`) links to it.
- When `CONTACT_EMAIL` is set, the footer shows it as a mailto link.

## Option A (recommended): Razorpay Payment Page

There's no backend. Razorpay hosts the checkout. This takes about an hour once the account is ready.

1. **Account:** In the owner's Razorpay account, turn on **international payments**. They're off by default, need documents, and take a few business days, so start this first. Without it, Razorpay can't charge USD or take foreign cards.
2. **Payment Page** (Payment Pages, then Create):
   - Title: "30-second launch video". Description: the six items listed under the page's pricing section.
   - Price field: **149**, currency **USD**. A page supports one currency.
   - Add a required input field (Single Line Text) named **"Product URL"**.
   - Keep the customer email and phone fields required.
   - Success message: "Thanks! Your 48 hours start now. Orders placed on a Saturday or Sunday start on Monday. We'll email you if we need anything." This wording matches the page's FAQ.
3. **Wire it:** paste the Payment Page URL into `CHECKOUT_URL` and the owner's support email into `CONTACT_EMAIL`.
4. **Notifications:** make sure the owner gets an email for each successful payment (Razorpay dashboard settings). A webhook isn't needed for the test.

## Option B (only if asked): in-page Razorpay Checkout

Use this only if the owner wants the payment pop-up on the site instead of a redirect. It needs a small server (for example, serverless functions on the same host):

- `POST /api/order`: creates a Razorpay Order (`amount: 14900`, `currency: "USD"`, product URL in `notes`) using the key secret. Returns `order_id`.
- On the page: Razorpay Checkout.js opens with that `order_id` and the **key id only**.
- `POST /api/verify`: checks `razorpay_signature` = HMAC-SHA256(`order_id|payment_id`, key secret) before showing success.
- Webhook `payment.captured`: verify `X-Razorpay-Signature`. This is the source of truth for fulfilment.
- Keep the key secret and webhook secret in environment variables only. Never put them in the page or the repo.

## Required before Razorpay will activate the account

Razorpay's activation review looks at the website. The site needs these pages linked from the footer. They are **not built yet**, and the owner must supply or approve the text:

- [ ] Contact Us: business name, address, email, phone
- [ ] Terms and Conditions
- [ ] Privacy Policy
- [ ] Cancellation and Refund Policy. It must match the FAQ: one recut included, and a refund if the second cut still misses.
- [ ] Delivery Policy: digital delivery within 48 hours of payment and link; weekend orders start Monday.

Check the current list in the Razorpay dashboard during activation. Build each page as a plain HTML file in `site/` that reuses the main page's header, footer and styles.

## Deploy

- Host the `site/` folder as a static site (Vercel, Netlify or Cloudflare Pages). There's no build command; the output directory is `site`.
- Connect the owner's domain over HTTPS.
- **At launch, with the owner's OK:** remove `<meta name="robots" content="noindex">` from `site/index.html`. It's there on purpose while the page is a preview.
- Add an Open Graph image (1200x630) and `og:` / `twitter:` meta tags. `samples/launchcut-poster.jpg` is a reasonable start.
- The brand name "LaunchCut" is provisional. Confirm it with the owner before buying a domain.

## Inputs needed from the owner

| Item | Status |
|---|---|
| Razorpay account with international payments on | Owner |
| Payment Page URL (or API keys for Option B) | Owner |
| Support email for the footer | Owner |
| Business name, address and phone for the policy pages | Owner |
| Final brand name and domain | Owner |
| OK to remove noindex and go public | Owner |
| Music licence confirmed for commercial use (see README) | Owner |

## Done means

Test in **Razorpay test mode first**, then repeat one real payment in live mode and refund it.

- [ ] The preview banner is gone. Every "Order a video for $149" button opens the Razorpay Payment Page.
- [ ] Checkout shows 149 USD and won't submit without "Product URL".
- [ ] A successful payment shows the success message, and the owner receives the notification with the product URL and buyer email.
- [ ] A failed or cancelled payment leaves no order.
- [ ] The footer shows the support email and links to all five policy pages.
- [ ] On the live domain, the sample video plays, and clicking a timeline clip jumps the video to that part.
- [ ] At 375px wide there's no horizontal scroll, and the order button is reachable.
- [ ] No Razorpay key secret appears anywhere in `site/` or the git history.
