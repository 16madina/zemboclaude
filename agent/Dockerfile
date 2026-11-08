# Agent des sous-titres en direct (Mic d'Or Thérapie), hébergé sur LiveKit Cloud
FROM node:22-slim
# certificats des connexions chiffrées (LiveKit, Deepgram) : absents de l'image « slim »
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc -p . && npm prune --omit=dev
# la clé Deepgram (DEEPGRAM_API_KEY) est un secret de LiveKit Cloud, jamais dans ce fichier
CMD ["node", "dist/agent.js", "start"]
