FROM node:22-slim
WORKDIR /app
COPY package.json ./
# ANALYTIK_TARBALL stays empty for a normal build. The release checks put a packed `analytik-*.tgz` in the build context
# and pass its file name, to test a version that is not on npm yet.
ARG ANALYTIK_TARBALL=package.json
COPY ${ANALYTIK_TARBALL} ./
RUN npm install --omit=dev --no-audit --no-fund $(case "${ANALYTIK_TARBALL}" in *.tgz) echo "./${ANALYTIK_TARBALL}";; esac) \
  && rm -f ./*.tgz
COPY server.mjs ./
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/data/analytik.db
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "server.mjs"]
