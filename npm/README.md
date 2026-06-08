# Nginx Proxy Manager — hardened compose stack

Self-hosted reverse proxy with web UI + Let's Encrypt automation, backed by
MariaDB. Run this on a host **you own** that has public TCP 80 + 443 (a VPS, a
home server with port-forwarding, etc.). It will not run inside the Emergent
preview environment.

## What it contains

```
docker-compose.yml   # app (nginx-proxy-manager) + db (mariadb), private network
.env.example         # template for DB passwords — copy to .env
.gitignore           # keeps .env and data/ out of git
```

## First-time setup

```bash
# 1. clone/copy this folder to your server, then:
cd npm

# 2. generate real DB secrets
cp .env.example .env
echo "DB_ROOT_PASSWORD=$(openssl rand -base64 24)" >  .env
echo "DB_PASSWORD=$(openssl rand -base64 24)"      >> .env
chmod 600 .env

# 3. bring the stack up
docker compose pull
docker compose up -d

# 4. follow the logs until you see "Started Nginx Proxy Manager"
docker compose logs -f app
```

## Reach the admin UI

Port 81 is bound to `127.0.0.1` on purpose — the admin UI must not be public.
SSH-tunnel from your laptop:

```bash
ssh -L 8181:127.0.0.1:81 user@your-server
# then browse to:
http://localhost:8181
```

Default first-login: `admin@example.com` / `changeme` — the UI forces you to
change both immediately.

## Add a proxy host (typical flow)

1. **Hosts → Proxy Hosts → Add Proxy Host**
2. Domain Names: `app.yourdomain.com` (the A/AAAA record must already point to
   this server, otherwise the cert request fails)
3. Scheme: `http`, Forward Hostname/IP: the container or host, Forward Port:
   e.g. `3000`
4. Enable **Block Common Exploits** + **Websockets Support** (if your app uses
   WS / SSE)
5. **SSL** tab → "Request a new SSL Certificate" → tick **Force SSL** +
   **HTTP/2** → agree to LE ToS → Save

## Firewall / network checklist

- [ ] Inbound TCP `80` and `443` open to the public internet.
- [ ] Inbound TCP `81` **closed** to the public (we already bound it to
      loopback, but lock it in your cloud firewall too).
- [ ] Inbound TCP `22` restricted to your IP or behind a VPN/Tailscale.
- [ ] DNS A/AAAA for every domain you plan to proxy points at this server
      **before** you request the certificate (HTTP-01 needs it).
- [ ] No other service bound to `:80` / `:443`. Check with:
      `sudo ss -tlnp | grep -E ':80 |:443 '`
- [ ] Behind CGNAT? Use DNS-01 instead of HTTP-01 — NPM supports Cloudflare,
      Route53, etc. via the SSL tab's "DNS Challenge" dropdown.

## Backups

Three folders hold all persistent state — back these up together (they must be
restored as a set, otherwise certs/DB get out of sync):

```
data/          # NPM config, nginx site files
letsencrypt/   # issued certs + private keys
mariadb/       # database files
```

Simple nightly cron:

```bash
0 3 * * *  cd /home/user/npm && tar -czf /backups/npm-$(date +\%F).tgz data letsencrypt mariadb .env
```

## Updating

```bash
cd npm
docker compose pull
docker compose up -d
docker compose logs -f app
```

Pin to a specific image tag (`2.12.6`) on purpose — bump the tag in
`docker-compose.yml` when you want to upgrade, after reading the
[NPM release notes](https://github.com/NginxProxyManager/nginx-proxy-manager/releases).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| `manifest for jc21/nginx-proxy-manager:X unknown` | Tag doesn't exist — check tags on Docker Hub. |
| App crash-loops with `ECONNREFUSED db:3306` | The healthcheck retries 10× over ~100s; if it still fails, MariaDB volume perms are wrong — `sudo chown -R 1000:1000 ./mariadb`. |
| Cert request fails: `Connection refused on :80` | Domain DNS not pointing here yet, or firewall blocks 80. |
| Cert request fails: `Timeout` | CGNAT or upstream firewall — switch to DNS-01. |
| Admin UI unreachable on `:8181` after SSH tunnel | `docker compose ps` — confirm `app` is healthy; check `docker compose logs app` for port-binding errors. |
