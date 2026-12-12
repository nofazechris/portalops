# Serving PortalOps through a Cloudflare Worker

A free second address (`https://<name>.<your-account>.workers.dev`) that forwards to the app on Render. Useful when some networks cannot reach Render's address. No domain is needed.

## 1. Make a secret

Run this and keep the output for steps 2 and 3. Do not paste it into a chat or commit it.

```
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## 2. Create the Worker

1. Sign in at dash.cloudflare.com (free account) → **Workers & Pages** → **Create** → **Worker**.
2. Name it `portalops` and deploy the sample, then **Edit code**, replace everything with `worker.js`, and **Deploy**.
3. **Settings → Variables and Secrets → Add**: type **Secret**, name `PROXY_SECRET`, value from step 1.
4. Note the address Cloudflare shows. Below it is called `WORKER_URL` (no trailing slash).

## 3. Tell the app (Render → the service → Environment)

| Variable | Value |
|---|---|
| `PORTALOPS_PUBLIC_URL` | `WORKER_URL` |
| `PORTALOPS_PROXY_SECRET` | the value from step 1 |

Leave `PORTALOPS_API_PUBLIC_URL` and `PORTALOPS_TRUSTED_PROXY_HOPS` as they are. Save; Render redeploys.

## 4. GitHub sign-in

In your GitHub OAuth App, set **Authorization callback URL** to `WORKER_URL/api/v1/auth/github/callback`.

## 5. Check

Open `WORKER_URL/status`: every row should be Operational. Then sign in.

## What changes

- Use `WORKER_URL` to sign in. GitHub sign-in works only there.
- The `onrender.com` address keeps working for those who can reach it.
- The free Worker plan has a daily request limit (see Cloudflare's current pricing page); dashboards that poll continuously count against it.
