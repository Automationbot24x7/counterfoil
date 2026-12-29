FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS runtime
RUN set -eu; \
    mkdir -p /runtime/etc /runtime/usr/local/bin /runtime/lib /runtime/usr/lib /runtime/data /runtime/tmp; \
    grep '^node:' /etc/passwd > /runtime/etc/passwd; \
    grep '^node:' /etc/group > /runtime/etc/group; \
    cp /usr/local/bin/node /runtime/usr/local/bin/node; \
    cp -a /lib/ld-musl-*.so.1 /lib/libc.musl-*.so.1 /runtime/lib/; \
    for lib in libstdc++.so.6 libgcc_s.so.1 libatomic.so.1; do cp -L "/usr/lib/$lib" "/runtime/usr/lib/$lib"; done; \
    chmod 1777 /runtime/tmp; \
    chown node:node /runtime/data; chmod 700 /runtime/data

FROM scratch
LABEL org.opencontainers.image.title="Counterfoil" \
      org.opencontainers.image.description="A local receipt checker for shopkeepers" \
      org.opencontainers.image.version="1.1.0" \
      org.opencontainers.image.source="https://github.com/Automationbot24x7/counterfoil"
COPY --from=runtime /runtime/ /
WORKDIR /app
COPY package.json server.mjs service.mjs network.mjs desk.mjs arrivals.mjs history.mjs LICENSE ./
COPY public ./public
COPY notices ./notices
USER node
ENV PATH=/usr/local/bin PORT=4387 DATA_DIR=/data IN_CONTAINER=1 HOME=/data
EXPOSE 4387
VOLUME ["/data"]
HEALTHCHECK --start-period=10s --interval=30s --timeout=5s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:4387/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.mjs"]
