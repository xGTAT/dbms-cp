FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/payment/package.json services/payment/
RUN npm ci --omit=dev
COPY services/payment services/payment
COPY packages/security packages/security
COPY packages/logging packages/logging
RUN mkdir -p /logs && chown node:node /logs
USER node
CMD ["node", "services/payment/src/server.js"]
