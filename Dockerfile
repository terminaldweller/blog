FROM alpine:3.24 AS certbuilder
RUN apk add openssl
WORKDIR /certs
RUN openssl req -nodes -new -x509 -subj="/C=US/ST=Denial/L=springfield/O=Dis/CN=localhost" -keyout server.key -out server.cert

FROM node:lts-alpine3.24
COPY --from=certbuilder /certs/ /certs
COPY ./package.json ./package-lock.json /server/
RUN cd /server && npm ci --omit=dev
COPY ./css /server/css/
COPY ./views /server/views/
COPY ./static /server/static/
COPY ./mds /server/mds/
COPY ./*.js /server/
ENTRYPOINT ["/server/server.js"]
EXPOSE 9000
