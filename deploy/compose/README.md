# Generic Docker Compose Self-Hosting

Two Compose stacks are provided — both use prebuilt multi-arch (`amd64` + `arm64`) images from GHCR and serve the entire Huriro app (UI + REST API + worker + `/ws` + `/collab` WebSockets) on a single port (`3001`).

## Option A: All-in-One with Automatic HTTPS (Caddy)

```bash
curl -fsSL https://get.huriro.xyz/install.sh | sh -s -- --domain workspace.example.com
```

Or step-by-step:

```bash
mkdir huriro && cd huriro
curl -fsSL https://get.huriro.xyz/compose.yml -o compose.yml
docker compose run --rm --no-deps -v "$PWD:/work" huriro init --domain workspace.example.com --dir /work
docker compose up -d
curl -fsS https://workspace.example.com/readyz
```

Enable optional services at any time:

```bash
docker compose --profile valkey --profile clamav --profile storage up -d
```

## Option B: Bring Your Own Reverse Proxy (`compose.byo-proxy.yml`)

Use this when Nginx, Traefik, Apache, Caddy, or `cloudflared` already owns ports 80/443 on the host:

```bash
mkdir huriro && cd huriro
curl -fsSL https://get.huriro.xyz/compose.byo-proxy.yml -o compose.yml
curl -fsSL https://get.huriro.xyz/compose.env.example -o .env
# Edit .env and set HURIRO_URL, POSTGRES_PASSWORD, HURIRO_SECRET_KEY
docker compose up -d
```

Huriro listens on `127.0.0.1:3001`. Proxy **all** HTTP and WebSocket traffic (`/ws`, `/collab`) to `http://127.0.0.1:3001`:

### Nginx

```nginx
server {
    listen 443 ssl http2;
    server_name workspace.example.com;

    client_max_body_size 100M;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 3600s;
    }
}
```

### Caddy

```caddyfile
workspace.example.com {
    reverse_proxy 127.0.0.1:3001
}
```

### Cloudflare Tunnel (`cloudflared`)

Point your public hostname `workspace.example.com` to `http://127.0.0.1:3001` (WebSockets work automatically over Cloudflare Tunnel).
