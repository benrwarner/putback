# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production PARTWALL_DATA_DIR=/data PARTWALL_PORT=8480
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY deploy/entrypoint.sh /usr/local/bin/entrypoint.sh
VOLUME /data
EXPOSE 8480
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "dist/server/cli.js", "healthcheck"]
ENTRYPOINT ["sh", "/usr/local/bin/entrypoint.sh"]
# One small young-generation heap: about 12 MB less memory, no difference you would notice at this size
CMD ["node", "--max-semi-space-size=1", "dist/server/cli.js", "serve"]
