# Self-hosted API only. Compile for the image architecture, never the build host.
FROM oven/bun:1.5.0 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY tsconfig.json ./
COPY src ./src
RUN bun compile src/server.ts --outfile /app/envi-api

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libstdc++6 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/envi-api ./envi-api
ENV NODE_ENV=production
EXPOSE 8080
CMD ["./envi-api"]
