# Serviço de PDF dos relatórios do LouvorFlow (envios automáticos do Financeiro).
# Abre a página /imprimir/relatorio do site num Chromium sem tela e devolve o PDF, igual ao
# "Imprimir / PDF" da tela Relatórios. Só responde dentro do docker (o PocketBase chama
# http://relatorios:8092); o Caddy não publica este serviço.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-dejavu-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json /app/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server.js /app/server.js
ENV CHROMIUM_PATH=/usr/bin/chromium NODE_ENV=production
USER node
EXPOSE 8092
CMD ["node", "/app/server.js"]
