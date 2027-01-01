FROM node:lts-alpine3.24
COPY ./package.json ./package-lock.json /server/
RUN cd /server && npm ci --omit=dev
COPY ./css /server/css/
COPY ./views /server/views/
COPY ./static /server/static/
COPY ./mds /server/mds/
COPY ./*.js /server/
USER node
ENTRYPOINT ["/server/server.js"]
EXPOSE 9000
