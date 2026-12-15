FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir /app/data && chown node:node /app/data
COPY src ./src
COPY public ./public
USER node
ENV HOST=0.0.0.0 PORT=3000 DATABASE_PATH=/app/data/tasks.sqlite
EXPOSE 3000
CMD ["node", "src/server.js"]
