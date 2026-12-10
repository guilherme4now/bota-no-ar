FROM node:22-alpine

RUN apk add --no-cache openssl

WORKDIR /app
COPY server.mjs sign.mjs ./

ENV PORT=8080
EXPOSE 8080

USER node
CMD ["node", "server.mjs"]
