FROM node:22-bookworm-slim AS ui
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build
FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src/ src/
COPY migrations/ migrations/
COPY schema.sql ./
COPY --from=ui /app/frontend/dist frontend/dist
USER node
EXPOSE 3000
CMD ["node","src/server.js"]
