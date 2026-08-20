FROM node:22-bookworm-slim

WORKDIR /app

COPY src ./src

USER node

CMD ["node", "src/app.js"]
