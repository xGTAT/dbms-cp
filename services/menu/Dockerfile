FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/menu/package.json services/menu/
COPY packages/saga-core/package.json packages/saga-core/
RUN npm ci --omit=dev
COPY services/menu services/menu
COPY packages/security packages/security
COPY packages/logging packages/logging
RUN mkdir -p /logs && chown node:node /logs
USER node
CMD ["node", "services/menu/src/server.js"]
