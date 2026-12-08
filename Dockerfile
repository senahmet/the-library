# syntax=docker/dockerfile:1

# ---- build the browser app ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# ---- production dependencies only (express) ----
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---- runtime ----
FROM node:22-alpine
LABEL org.opencontainers.image.title="The Library" \
      org.opencontainers.image.description="A 3D reading room that keeps a catalogue of your books and articles" \
      org.opencontainers.image.licenses="UNLICENSED"
RUN apk add --no-cache tini su-exec
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 LIBRARY_DATA_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY --from=build /app/dist ./dist
COPY docker/entrypoint.sh /usr/local/bin/entrypoint
COPY docker/library-passwd.sh /usr/local/bin/library-passwd
RUN chmod 755 /usr/local/bin/entrypoint /usr/local/bin/library-passwd && mkdir -p /data && chown node:node /data
VOLUME /data
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/sbin/tini", "--", "entrypoint"]
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.ts"]
