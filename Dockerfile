# syntax=docker/dockerfile:1
# ─────────────────────────────────────────────────────────────────────────────
#  نَسَب بندپی — تصویر تولیدی (Multi-stage)
#  مرحله‌ی ۱: ساخت اپلیکیشن تک‌فایلی (dist/index.html)
#  مرحله‌ی ۲: اجرای سرور Node 22 (SQLite داخلی node:sqlite، بدون وابستگی npm)
# ─────────────────────────────────────────────────────────────────────────────

# ---------- build stage ----------
FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html ./
COPY public ./public
COPY src ./src
COPY tests ./tests
COPY obsidian-plugin/src ./obsidian-plugin/src

RUN npm run build

# ---------- runtime stage ----------
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    PORT=8787 \
    HOST=0.0.0.0 \
    NASAB_DATA_DIR=/app/platform/data

WORKDIR /app

COPY package.json ./
COPY platform/server ./platform/server
COPY platform/docs ./platform/docs
COPY platform/README.md ./platform/README.md
COPY --from=build /app/dist ./dist

RUN mkdir -p /app/platform/data && chown -R node:node /app/platform
USER node

EXPOSE 8787
VOLUME ["/app/platform/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "--disable-warning=ExperimentalWarning", "platform/server/server.mjs"]
