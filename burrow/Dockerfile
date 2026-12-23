# The Burrow (https://github.com/theNetworkChuck/the-burrow, MIT) at one known commit, our changes to it (patches/)
# and the iPad board (overlay/).
FROM alpine/git AS source
ARG BURROW_COMMIT=d7f74fdf396a763a34c1b1fd62ea0b7170e0de0d
WORKDIR /src
RUN git init -q . \
 && git fetch -q --depth 1 https://github.com/theNetworkChuck/the-burrow.git "$BURROW_COMMIT" \
 && git checkout -q FETCH_HEAD
COPY patches/ /patches/
RUN git apply /patches/ipad.patch && rm -rf .git
COPY overlay/ ./
# The sample family, with a PIN for the parents too.
COPY family/family.example.json data/family.json

FROM oven/bun:1.4.5
WORKDIR /app
COPY --from=source /src/package.json /src/bun.lock ./
RUN bun install --frozen-lockfile
COPY --from=source /src/ ./
RUN bun run build && mkdir -p /app/var && chown -R bun:bun /app
ENV NODE_ENV=production BURROW_PORT=7780 BURROW_HOST=0.0.0.0
EXPOSE 7780
VOLUME ["/app/var"]
USER bun
CMD ["sh", "-c", "if [ ! -f var/burrow.sqlite ]; then bun run seed; fi && exec bun start"]
