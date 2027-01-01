FROM node:22-alpine

RUN apk add --no-cache openssl python3 py3-lxml py3-cryptography

WORKDIR /app
COPY server.mjs sign.mjs validate-preview.py validate-reply-102.py ./
COPY schemas ./schemas

ENV PORT=8080
EXPOSE 8080

USER node
CMD ["node", "server.mjs"]
