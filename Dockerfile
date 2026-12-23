# Web ダッシュボード(Web/web)のイメージ。ビルド: docker build -t clusters-mc-economy .
# 通常は docker-compose.yml(DB 付き)から使う。

# --- 1) Liquid Glass UI のビルド ---
FROM node:22-bookworm-slim AS frontend
WORKDIR /src/Web/web/frontend
COPY Web/web/frontend/package.json Web/web/frontend/package-lock.json ./
RUN npm ci
COPY Web/web/frontend/ ./
RUN npm run build   # → ../glass-dist

# --- 2) 実行用 ---
FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY Web/web/package.json Web/web/package-lock.json ./
RUN npm ci --omit=dev
COPY Web/web/ ./
COPY LICENSE ./
# frontend/ はビルド済みの glass-dist を使うので実行時には不要
RUN rm -rf frontend test
COPY --from=frontend /src/Web/web/glass-dist ./glass-dist
RUN mkdir -p sessions uploads/marketplace public/uploads/marketplace-previews \
    && chown -R node:node /app
USER node
EXPOSE 3200
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3200)+'/api/site-config').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
