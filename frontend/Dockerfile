FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY public ./public
COPY scripts ./scripts
COPY server.js ./
RUN node scripts/prepare-vendor.js
EXPOSE 8080
USER node
CMD ["node", "server.js"]
