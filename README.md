# Movimientos bancarios

Aplicación web para analizar movimientos bancarios a partir de archivos CSV o Excel (`.xlsx`) de cualquier banco. Funciona **por completo en el navegador**: los archivos se leen, procesan y guardan localmente y **nunca se envían a ningún servidor**. Una vez cargada, funciona sin conexión a internet.

## Funcionalidades

- **Importación con asistente** (uno o varios archivos CSV o Excel `.xlsx` a la vez, uno tras otro):
  1. Nombre del archivo; codificación y delimitador (CSV) u hoja del libro (Excel); fila de cabecera y filas iniciales a ignorar (todo se detecta automáticamente y se puede corregir). En Excel, las celdas de fecha y numéricas se leen por su valor, no por cómo se muestran. Los `.xls` antiguos no se admiten.
  2. Mapeo de columnas: fecha, descripción e importe (obligatorios) y saldo (opcional; si no se indica, se calcula partiendo de 0 en el movimiento más antiguo y sumando los importes en orden cronológico).
  3. Formato de números (separador decimal y de miles, invertir signo) y de fechas del archivo.
  4. Revisión de los movimientos ya normalizados y de las filas no válidas antes de importar.
- **Dashboard**: saldo total, ingresos totales, gastos totales y gráficos mensuales de ingresos, gastos (como barras hacia abajo), diferencia y saldo.
- **Listado** de movimientos con columnas ordenables, paginación y búsqueda por descripción.
- **Filtros** compartidos entre dashboard y listado: rango de fechas y selección de archivos.
- Importes en formato `1.234,56 €` y fechas en formato `dd-mm-aaaa`.
- Tema claro/oscuro, diseño adaptado a móvil y transiciones (se desactivan si el sistema pide reducir el movimiento).

## Requisitos

- Node.js 20.19+ o 22.12+ (probado con Node 24).

## Desarrollo

```bash
npm install          # instala dependencias
npm run dev          # servidor de desarrollo en http://localhost:5173
npm test             # tests unitarios y de componentes (Vitest)
npm run type-check   # comprobación de tipos
npm run test:e2e     # tests end-to-end en Chromium (Playwright) contra el build
```

Antes del primer `npm run test:e2e` hay que descargar el navegador: `npx playwright install chromium`.

En la carpeta [`samples/`](samples/) hay tres CSV de ejemplo con formatos distintos (europeo con `;`, anglosajón con `,` y comillas, y Windows-1252 con preámbulo y sin columna de saldo).

## Build y despliegue

```bash
npm run build        # genera la app estática en dist/
npm run preview      # sirve dist/ en http://localhost:4173 para probarla
```

`dist/` es un sitio estático: puede publicarse en cualquier hosting de archivos estáticos (o servirse en local) sin configuración adicional, ya que usa rutas relativas y navegación por hash. El modo sin conexión (service worker) requiere servirla por `https` o desde `localhost`.

## Docker

Para compilar y servir la aplicación sin instalar Node (solo hace falta Docker con Compose):

```bash
docker compose up --build -d   # compila la imagen y la sirve en http://localhost:3000
docker compose ps              # el servicio debe aparecer como "healthy"
                               # (también lista 8080/tcp: lo declara la imagen base, pero
                               #  no escucha nada en él; solo se publica el 3000)
docker compose logs -f         # ver los logs de nginx
docker compose down            # detener y eliminar el contenedor
```

Si el puerto 3000 está ocupado, se puede usar otro puerto del host:

```bash
APP_PORT=8080 docker compose up --build -d   # http://localhost:8080
```

Cómo está montado:

- **Build** (`Dockerfile`, primera etapa): Node 24 ejecuta `npm ci` y `npm run build` (con comprobación de tipos; si falla, no se genera imagen).
- **Imagen final**: nginx sin privilegios de root (`nginxinc/nginx-unprivileged`) con solo el contenido de `dist/` y la configuración de [`docker/`](docker/). Sin Node, código fuente ni `node_modules`.
- **nginx** escucha en el puerto 3000, sirve `index.html` y el service worker sin caché (para detectar nuevas versiones), los archivos de `assets/` con caché de un año, comprime con gzip y añade cabeceras de seguridad.
- **Compose** reinicia el contenedor automáticamente, lo ejecuta con sistema de archivos de solo lectura y comprueba su salud.

> **Uso sin conexión:** el navegador solo activa el service worker en `https` o en `localhost`. Abriendo la app como `http://localhost:3000` funciona también sin conexión; desde otro equipo por `http://<ip>:3000` funciona con conexión, pero no sin ella. Para eso hay que servirla por HTTPS (por ejemplo, con un proxy inverso con TLS delante del contenedor).

Prueba de humo del contenedor (construye la imagen, la levanta en el puerto 3100 con un proyecto Compose aparte, comprueba estado de salud, reinicio, usuario no root, contenido, estados HTTP, caché y cabeceras, y la elimina al terminar):

```bash
npm run test:docker                 # o: SMOKE_PORT=3200 npm run test:docker
```

Para ejecutar los tests end-to-end contra el contenedor en lugar de contra `vite preview`:

```bash
E2E_BASE_URL=http://localhost:3000/ npm run test:e2e
```

## Privacidad

- No hay backend: ningún dato sale del navegador.
- Los archivos importados se guardan en IndexedDB del propio navegador. Si se borran los datos del sitio o se usa otro equipo/navegador, hay que volver a importarlos. Desde la pantalla **Archivos** se pueden eliminar uno a uno o todos.
- Todos los recursos (código, fuentes, iconos) se empaquetan con la app; no se usan CDNs, fuentes remotas ni analítica. Una política CSP (`connect-src 'self'`) bloquea cualquier petición a otros orígenes.

## Estructura

```
src/
  domain/      parseo CSV y lectura de Excel, normalización, autodetección y cálculos (funciones puras)
  utils/       formato de números y fechas
  stores/      estado (Pinia): archivos importados, filtros, cola de importación, UI
  db/          persistencia en IndexedDB
  components/  asistente, filtros, gráficos, tarjetas…
  views/       Dashboard, Listado, Categorías y Archivos
docker/        configuración de nginx y prueba de humo de la imagen Docker
tests/         tests de Vitest
e2e/           tests end-to-end (Playwright)
samples/       CSV de ejemplo
```
