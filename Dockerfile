FROM node:20-slim

WORKDIR /app

COPY . .

# Create persistent data directory
RUN mkdir -p /data

ENV PORT=8080
ENV DATA_DIR=/data

EXPOSE 8080

CMD ["node", "server.js"]
