FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY services/payment/package.json services/payment/
RUN npm ci --omit=dev
COPY services/payment services/payment
CMD ["node", "services/payment/src/server.js"]
