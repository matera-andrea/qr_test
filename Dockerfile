# qr_test — static app served by nginx
# Build:  docker build -t qr_test .
# Run:    docker run --rm -p 18080:80 qr_test
FROM nginx:stable-alpine

LABEL org.opencontainers.image.title="qr_test" \
      org.opencontainers.image.description="Client-side QR generator for prefix + timestamp codes" \
      org.opencontainers.image.licenses="MIT"

# Start from a clean web root: the image only serves this app.
RUN rm -rf /usr/share/nginx/html/*

COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html manifest.webmanifest sw.js /usr/share/nginx/html/
COPY css/ /usr/share/nginx/html/css/
COPY js/ /usr/share/nginx/html/js/
COPY vendor/ /usr/share/nginx/html/vendor/
COPY icons/ /usr/share/nginx/html/icons/

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/ > /dev/null || exit 1
