# Huriro Kubernetes Helm Chart

Deploys Huriro on Kubernetes in either **single-process (`topology.mode=all`)** or **split-role (`topology.mode=split`)** mode.

## Quick Install (Single-Node / Small Cluster)

```bash
helm install huriro ./deploy/helm/huriro \
  --namespace huriro --create-namespace \
  --set config.url=https://workspace.example.com \
  --set secrets.huriroSecretKey="$(openssl rand -base64 32)" \
  --set postgres.password="$(openssl rand -base64 24)" \
  --set ingress.enabled=true \
  --set ingress.hosts[0].host=workspace.example.com
```

## Split-Role Production Install (S3 + Valkey + Horizontal API Scaling)

```bash
helm install huriro ./deploy/helm/huriro \
  --namespace huriro --create-namespace \
  --set topology.mode=split \
  --set valkey.enabled=true \
  --set config.url=https://workspace.example.com \
  --set config.blobStore=s3 \
  --set config.s3.endpoint=https://s3.example.com \
  --set config.s3.bucket=huriro-files \
  --set config.s3.accessKey=YOUR_ACCESS_KEY \
  --set secrets.s3SecretKey=YOUR_SECRET_KEY \
  --set secrets.huriroSecretKey="$(openssl rand -base64 32)" \
  --set postgres.password="$(openssl rand -base64 24)" \
  --set ingress.enabled=true \
  --set ingress.hosts[0].host=workspace.example.com
```

When `topology.mode=split`, the Ingress automatically routes `/ws` and `/collab` to `huriro-realtime` (`:3005`) and all other traffic to `huriro-api` (`:3001`).
