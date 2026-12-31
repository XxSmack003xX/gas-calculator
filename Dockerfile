FROM node:24-alpine

ENV NODE_ENV=production
WORKDIR /app

# Installed first so that code changes do not reinstall the packages.
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY server ./server
COPY public ./public

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["node", "server/index.js"]
