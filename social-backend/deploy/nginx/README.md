# Nginx (production)

| Host | PM2 port | Service |
|------|----------|---------|
| `peers.opsbrainai.com` | 5000 | FastAPI (`/api/`, `/health`, `/docs`) |
| `peers.opsbrainai.com` | 5001 | Product app (`social-frontend`) |
| `earnedvoice.opsbrainai.com` | 5002 | Marketing landing (`social-landing`) |
| `earnedvoiceai.com` | 5002 | Landing pages at `/` |
| `earnedvoiceai.com` | 5000 | FastAPI at `/api/` (LaunchCut checkout, public marketing API) |

## DNS

Add an **A record** (or CNAME) for `earnedvoice.opsbrainai.com` → your EC2 public IP (same as `peers` if co-hosted).

## Nginx error: `duplicate listen options for [::]:443`

Only **one** site file may use `listen [::]:443 ssl ipv6only=on`. Additional HTTPS vhosts must use `listen [::]:443 ssl;` only (see `earnedvoice.opsbrainai.com` in this folder).

On the server, fix `earnedvoice` and reload:

```bash
sudo sed -i 's/listen \[::\]:443 ssl ipv6only=on;/listen [::]:443 ssl;/' /etc/nginx/sites-available/earnedvoice.opsbrainai.com
sudo nginx -t && sudo systemctl reload nginx
```

## First-time TLS for landing

```bash
# 1) HTTP-only vhost so certbot can reach the host
sudo bash deploy/nginx/install-nginx.sh --landing-only --landing-http

# 2) Issue certificate (adjust email)
sudo certbot --nginx -d earnedvoice.opsbrainai.com

# 3) Install full SSL vhost from repo
sudo bash deploy/nginx/install-nginx.sh --landing-only
```

If the certificate is already issued but certbot could not install it (no `server_name` yet):

```bash
# Install vhost first (HTTP or SSL template from this repo), fix ipv6 listen as above, then:
sudo certbot install --cert-name earnedvoice.opsbrainai.com
# or rely on ssl_certificate paths already in earnedvoice.opsbrainai.com and reload nginx
```

## Update both vhosts from git

From `social-backend` on the server:

```bash
sudo bash deploy/nginx/install-nginx.sh
```

## `earnedvoiceai.com` + LaunchCut

LaunchCut on `launch-cut.com` calls `https://earnedvoiceai.com/api/v1`. **Without** an `/api/` proxy, nginx sends those requests to Next.js and the browser shows a CORS error (404 HTML, no `Access-Control-Allow-Origin`).

Install the combined vhost from this repo (or add the four `location` blocks for `/api/`, `/docs`, `/health`, `/openapi.json` **above** `location /`):

```bash
sudo cp /home/ubuntu/social-frontend/social-backend/deploy/nginx/earnedvoiceai.com \
  /etc/nginx/sites-available/earnedvoiceai.com
sudo nginx -t && sudo systemctl reload nginx
```

Verify:

```bash
curl -sI -X OPTIONS 'https://earnedvoiceai.com/api/v1/public/launchcut/checkout' \
  -H 'Origin: https://launch-cut.com' \
  -H 'Access-Control-Request-Method: POST' | grep -i access-control
```

Backend: `CORS_ORIGINS=*` and `pm2 restart social-media-api`.

## Build-time env (landing)

In `social-landing` before `npm run build`:

```env
NEXT_PUBLIC_SITE_URL=https://earnedvoice.opsbrainai.com
NEXT_PUBLIC_APP_URL=https://peers.opsbrainai.com
```

## Backend / app `.env`

Ensure OAuth redirect URLs include your app hosts. For browser API calls from any marketing domain, set:

- `CORS_ORIGINS=*`
- Meta/LinkedIn redirect URIs on `https://peers.opsbrainai.com/...`

Frontend app:

```env
NEXT_PUBLIC_MARKETING_URL=https://earnedvoice.opsbrainai.com
```
