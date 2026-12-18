# LaunchCut

A one-page offer site for a flat-fee service: send a link to the product you just shipped and, within 48 hours, get a 30-second launch video ($99). The page includes a sample video that was cut on the same four-beat timeline the page sells.

**Engineers start with [HANDOFF.md](HANDOFF.md).** It covers the Razorpay integration, deployment and what "done" means.

## What's in here

```
site/                     The website. Static, no build step. Deploy this folder.
  index.html              The whole page: HTML, CSS and a small script.
  fonts/                  Archivo variable font (self-hosted, SIL OFL, see OFL.txt).
  samples/                Sample launch video (MP4, 30 s, 1920x1080) and its poster.

video/                    Source for the sample video (not needed to run the site).
  composition/            Hyperframes composition (HTML + GSAP) and its audio/font assets.
  premix.py               Rebuilds the premixed voice and music tracks (needs ffmpeg).
  brag-plan.md            Storyboard and voiceover script.
  composition-brief.md    Visual and audio brief.
  share-copy.txt          Draft post copy for X, LinkedIn and Product Hunt.
```

## Run the site locally

Any static file server works. From the repo root:

```
python -m http.server 8775 --directory site
```

Then open http://localhost:8775/.

Python's built-in server doesn't send an `Accept-Ranges` header, so the browser can't skip around in the sample video locally (clicking the timeline won't seek). Every real host (Vercel, Netlify, Cloudflare Pages, S3) sends that header, so seeking works once the site is deployed.

## Deploy on EC2 with nginx (launch-cut.com)

Static files only: upload the `site/` directory, point nginx at it, terminate TLS, wire DNS.

1. **Before upload**, edit `site/index.html`:
   - Production default: `https://earnedvoiceai.com/api/v1` (nginx must proxy `/api/` to FastAPI — see `social-backend/deploy/nginx/earnedvoiceai.com`).
   - Homepage is indexable; checkout and order-complete stay `noindex`. Share previews use `og.jpg` (1200×630) via Open Graph / Twitter Card tags.
2. **EC2**: Ubuntu 22.04/24.04 or Amazon Linux 2023, `t3.small` or larger if you serve the sample MP4 to traffic. Security group: **22** (your IP), **80**, **443** from `0.0.0.0/0`. Attach an **Elastic IP** so DNS does not break on reboot.
3. **On the instance**:
   ```bash
   sudo apt update && sudo apt install -y nginx certbot python3-certbot-nginx
   sudo mkdir -p /var/www/launch-cut
   ```
4. **Upload** (from your laptop, repo root):
   ```bash
   rsync -avz --delete frontend/launchcut-main/site/ ubuntu@YOUR_EC2_IP:/var/www/launch-cut/
   ```
5. **Nginx**: use `deploy/nginx-launch-cut.conf.example` as a template; `sudo nginx -t && sudo systemctl reload nginx`.
6. **DNS** at your registrar (or Route 53): **A** records `launch-cut.com` and `www` → Elastic IP (or **CNAME** `www` → apex if your registrar supports ALIAS/ANAME).
7. **HTTPS**: after DNS resolves, `sudo certbot --nginx -d launch-cut.com -d www.launch-cut.com`.
8. **Backend** (wherever the API runs): set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `LAUNCHCUT_PRICE_USD_CENTS`, `LAUNCHCUT_CURRENCY`, and `MARKETING_ORDERS_EMAIL`. With `CORS_ORIGINS=*`, launch-cut.com can call the API cross-origin. Razorpay webhook: `{API}/api/v1/billing/webhooks/razorpay`.
9. **Analytics & admin**: `site/index.html` posts `page_view` and order-button `contact_click` events to `{ev-api}/public/events` with `source: "launchcut"`. Orders appear under **EarnedVoice admin → Enquiries → LaunchCut orders**; traffic and paid counts appear under **Analytics → Marketing** (LaunchCut section).

See [HANDOFF.md](HANDOFF.md) for Razorpay Payment Page vs integrated checkout.

## Rebuild the sample video (optional)

You need Node 18+, Python 3 and ffmpeg.

```
cd video/composition
python ../premix.py                         # only if you changed the voice lines or music timing
npx -y hyperframes@0.8.157 check            # must pass with 0 errors
npx -y hyperframes@0.8.157 render -o ../brag.mp4 .
```

Copy the result to `site/samples/launchcut-launch.mp4`.

## Licences

- Archivo font: SIL Open Font License (`site/fonts/OFL.txt`).
- GSAP: free under GSAP's standard licence.
- Music ("Happy Beats / Business Moves vol. 11", ende.app) and the interface sound effects came with the video tool. **Confirm the music licence allows commercial use before the site goes public.** If it doesn't, swap the track and re-render.
