# Dashi in a container: Node, the code, and its one runtime dependency (the Claude SDK).
#   docker build -t dashi . && docker run -p 8080:8080 -v dashi-data:/data -e BASE_DOMAIN=localhost dashi
# Fly.io builds this with `fly deploy` (see fly.toml and DEPLOY.md).
FROM node:22-slim

ENV NODE_ENV=production \
    PORT=8080 \
    DATA_DIR=/data \
    TRUST_PROXY=true

# Litestream copies the database to a bucket off the server (deploy/litestream.yml).
# It is a Go program and checks the bucket's HTTPS certificate against the system's
# certificate store, which node:22-slim leaves out, so add it.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ARG LITESTREAM_VERSION=0.3.13
ARG TARGETARCH=amd64
ADD https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}/litestream-v${LITESTREAM_VERSION}-linux-${TARGETARCH}.tar.gz /tmp/litestream.tar.gz
RUN tar -C /usr/local/bin -xzf /tmp/litestream.tar.gz && rm /tmp/litestream.tar.gz && litestream version

WORKDIR /app
# Production dependencies first, so this layer is cached between deploys that don't change them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY . .
RUN mkdir -p /data && chown node:node /data && chmod +x deploy/start.sh

EXPOSE 8080
VOLUME /data

# Hands /data to the unprivileged `node` user, starts Litestream if a bucket
# is attached, and runs Dashi as that user (deploy/start.sh).
CMD ["/app/deploy/start.sh"]
