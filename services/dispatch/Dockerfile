FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/dispatch/package.json services/dispatch/
RUN npm ci --omit=dev
COPY services/dispatch services/dispatch
COPY packages/security packages/security
COPY packages/logging packages/logging
RUN mkdir -p /logs && chown node:node /logs
USER node
CMD ["node", "services/dispatch/src/server.js"]
