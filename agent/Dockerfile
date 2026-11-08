# Agent des sous-titres en direct (Mic d'Or Thérapie), hébergé sur LiveKit Cloud
FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npx tsc -p . && npm prune --omit=dev
# la clé Deepgram (DEEPGRAM_API_KEY) est un secret de LiveKit Cloud, jamais dans ce fichier
CMD ["node", "dist/agent.js", "start"]
