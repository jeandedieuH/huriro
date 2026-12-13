# Static server for https://get.huriro.xyz — serves downloadable self-host
# compose files, installer script, and PaaS blueprints straight from `deploy/`.
FROM caddy:2.10.2-alpine
ENV XDG_CONFIG_HOME=/tmp/caddy-config \
	XDG_DATA_HOME=/tmp/caddy-data
COPY deploy/get/Caddyfile /etc/caddy/Caddyfile
COPY deploy/compose/compose.yml /srv/compose.yml
COPY deploy/compose/compose.byo-proxy.yml /srv/compose.byo-proxy.yml
COPY deploy/compose/install.sh /srv/install.sh
COPY deploy/compose/.env.example /srv/compose.env.example
COPY deploy/dokploy /srv/dokploy
COPY deploy/coolify /srv/coolify
COPY deploy/fly /srv/fly
COPY deploy/railway /srv/railway
COPY deploy/render /srv/render
USER 10001:10001
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s \
	CMD ["wget", "-qO-", "http://127.0.0.1:8080/healthz"]
