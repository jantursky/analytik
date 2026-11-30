# Analytik in Docker

One container serves the [Analytik](https://github.com/jantursky/analytik) dashboard, the tracker script and the API.

## Run with Postgres

1. Copy `.env` (made by `create`) or write one with `ADMIN_PASSWORD`, `SESSION_SECRET` (at least 32 random characters, for example `openssl rand -hex 32`) and `POSTGRES_PASSWORD`.
2. `docker compose up -d --build`
3. Open http://127.0.0.1:3000, sign in, add your site and paste the tracking snippet it shows.

## Run with SQLite

Without `DATABASE_URL` the data goes to a file in the `/data` volume. Run exactly one container:

```sh
docker run -d -p 127.0.0.1:3000:3000 -v analytik-data:/data \
  -e ADMIN_PASSWORD=... -e SESSION_SECRET=... $(docker build -q .)
```

## Behind a proxy

Put Caddy or nginx in front for TLS and set `TRUST_PROXY=forwarded` so the visitor's address is read from `X-Forwarded-For`. Only do that when the proxy is the one way to reach the container.

## Upgrade

Raise the `analytik` version in `package.json` and run `docker compose up -d --build`; the schema updates itself.
