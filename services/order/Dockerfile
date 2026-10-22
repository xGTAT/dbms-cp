FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/order/package.json services/order/
COPY packages/saga-core/package.json packages/saga-core/
RUN npm ci --omit=dev
COPY packages/saga-core packages/saga-core
COPY services/order services/order
COPY web web
COPY packages/security packages/security
COPY services/menu/src/pricing.js services/menu/src/pricing.js
COPY services/menu/src/errors.js services/menu/src/errors.js
USER node
CMD ["node", "services/order/src/server.js"]
