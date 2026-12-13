# syntax=docker/dockerfile:1

# ---------- Stage 1: compilación con Node 24 ----------
FROM node:24-alpine AS build
WORKDIR /app

# Dependencias primero (capa reutilizable mientras no cambie el lockfile).
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# Código y build (incluye la comprobación de tipos: un error rompe la imagen).
COPY . .
RUN npm run build

# ---------- Stage 2: servidor estático nginx (sin root) ----------
FROM nginxinc/nginx-unprivileged:1.30-alpine AS runtime

# Vaciar el contenido por defecto de la imagen (página de bienvenida y 50x.html):
# el directorio servido solo debe contener el resultado del build.
# También se quita el script de arranque que añade IPv6 a default.conf: nuestra
# configuración ya escucha en IPv6 y el contenedor corre con sistema de archivos de solo lectura.
USER root
RUN rm -rf /usr/share/nginx/html/* /docker-entrypoint.d/10-listen-on-ipv6-by-default.sh
USER nginx

# Solo la configuración de nginx y el resultado del build.
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 3000
