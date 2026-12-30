FROM node:22-alpine
WORKDIR /app
COPY package.json server.js index.html phone.html ./
ENV PORT=8765
USER node
EXPOSE 8765
CMD ["node", "server.js"]
