# Manejo de Tareas

Gestor de incidencias multiempresa, inspirado en Jira, con un **servidor MCP** para agentes de IA y **conversión automática de errores en tickets** desde Sentry, AWS CloudWatch y cualquier sistema capaz de enviar un webhook firmado.

Construido con Next.js 16 (App Router), Supabase (Postgres, Auth, Realtime y Storage), Tailwind CSS v4 y shadcn/ui. La interfaz está en español por defecto, con inglés como segundo idioma.

![Tablero Kanban del proyecto Operaciones](docs/screenshots/03-tablero.png)

## Documentación

- [Guía de uso](docs/GUIA_DE_USO.md): manual para usuarios finales, con cada funcionalidad paso a paso, la matriz de permisos por rol y preguntas frecuentes.
- [Usuarios de prueba](docs/USUARIOS_DE_PRUEBA.md): cuentas demo locales, qué probar con cada una y escenarios de prueba con su resultado esperado.

## Contenido

- [Documentación](#documentación)
- [Funcionalidades](#funcionalidades)
- [Capturas](#capturas)
- [Arquitectura](#arquitectura)
- [Stack](#stack)
- [Estructura de carpetas](#estructura-de-carpetas)
- [Puesta en marcha local](#puesta-en-marcha-local)
- [Credenciales demo](#credenciales-demo)
- [Scripts](#scripts)
- [Idiomas (i18n)](#idiomas-i18n)
- [Guía MCP: conectar agentes de IA](#guía-mcp-conectar-agentes-de-ia)
- [Guía Sentry](#guía-sentry)
- [Guía AWS CloudWatch](#guía-aws-cloudwatch)
- [Especificación del webhook genérico](#especificación-del-webhook-genérico)
- [Despliegue en Vercel + Supabase Cloud](#despliegue-en-vercel--supabase-cloud)
- [Notas de seguridad](#notas-de-seguridad)
- [Roadmap](#roadmap)
- [English summary](#english-summary)

## Funcionalidades

**Gestión de tareas**

- Organizaciones con roles `owner`, `admin`, `member` y `viewer`. Un usuario puede pertenecer a varias organizaciones y cambiar entre ellas; los datos de cada una están aislados por RLS.
- Invitaciones por enlace copiable, registro con contraseña o enlace mágico, recuperación de contraseña.
- Proyectos con clave propia (`OPS`, `WEB`…) y numeración correlativa de tickets (`OPS-12`), archivables.
- Estados personalizados por proyecto: los administradores crean, renombran, reordenan y eliminan estados (columnas del tablero) desde la configuración del proyecto, eligen su categoría (por hacer, en curso o terminado) y cuál es el estado inicial. Al eliminar un estado, sus tickets pasan al estado que elijas y el cambio queda en su historial. Hasta 20 estados por proyecto.
- Tickets de tipo bug, tarea, historia y épica, con prioridad, responsable, etiquetas, fecha límite y épica padre.
- Subtareas: tickets completos de tipo `subtask` (clave, estado, responsable, prioridad, fecha, etiquetas, comentarios, adjuntos e historial propios). Jerarquía épica → bug/tarea/historia → subtarea. El padre es obligatorio y debe ser un bug, tarea o historia del mismo proyecto; una subtarea no cambia de tipo, ningún ticket se convierte en subtarea y un ticket con subtareas no puede volverse épica. Postgres aplica estas reglas. Al borrar el padre se borran sus subtareas. El detalle del padre muestra el progreso ("2 de 4 hechas"), la lista y un formulario "Agregar subtarea"; la subtarea muestra la ruta a su padre y a la épica. Cerrar un padre con subtareas abiertas está permitido y avisa cuántas quedan abiertas (tablero, detalle y MCP).
- Tablero y lista ocultan las subtareas por defecto; el interruptor "Mostrar subtareas" (`?subtasks=1` en la URL) las muestra con la clave de su padre, y en la lista el filtro `type=subtask` también las muestra. La lista sigue al tablero para que ambos cuenten los mismos tickets.
- Tablero Kanban con arrastrar y soltar (también con teclado) y actualización en tiempo real entre pestañas y usuarios.
- Vista de lista con búsqueda, filtros y orden guardados en la URL, paginación y panel lateral de detalle.
- Comentarios en Markdown sanitizado, adjuntos en Supabase Storage con vista previa, e historial de actividad de cada cambio.
- Notificaciones en la app: una campana con contador de no leídas que se actualiza en tiempo real. Avisa cuando te asignan un ticket, cuando te mencionan con `@` en un comentario o una descripción (con sugerencias de nombres al escribir), de los comentarios y cambios de estado en los tickets que sigues, y de los errores que crean o reabren tickets. Sigues los tickets que creas, te asignan o comentas, y puedes seguir o dejar de seguir cualquiera. Nunca se avisa a nadie de lo que hace él mismo.
- Atajo "Ir a ticket" por clave, tema claro y oscuro.

**Servidor MCP**

- Endpoint Streamable HTTP en `/api/mcp` con 11 herramientas para buscar, leer, crear, actualizar, mover, asignar y comentar tickets, y para leer el contexto completo de un error.
- Tokens de API por organización, guardados como hash, con caducidad, renombrado y revocación inmediata. Cada cambio hecho por un agente queda atribuido al token en el historial.

**Ingesta de errores**

- Cuatro orígenes: Sentry, CloudWatch Alarms (vía SNS), CloudWatch Logs (vía una Lambda incluida en `aws/`) y un webhook genérico firmado con HMAC.
- Deduplicación por huella: las repeticiones suman ocurrencias al mismo ticket en vez de crear uno nuevo, con un comentario de resumen por ventana de tiempo. Si un error cerrado reaparece, el ticket se reabre.
- Contexto de depuración completo en el ticket: traza con código fuente, migas de pan, petición (con cabeceras sensibles enmascaradas), usuario, etiquetas, contextos, release, entorno y payload original.
- Reglas de prioridad por nivel y entorno, entornos ignorados, etiquetas automáticas y responsable por defecto.
- Registro de entregas por integración, con el motivo de cada fallo y reintento desde la interfaz.

## Capturas

|                                                                                       |                                                                                            |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| ![Inicio de sesión](docs/screenshots/01-login.png) **Inicio de sesión**               | ![Lista de proyectos](docs/screenshots/02-proyectos.png) **Proyectos**                     |
| ![Vista de lista](docs/screenshots/04-lista.png) **Vista de lista con filtros**       | ![Ticket en inglés](docs/screenshots/10-ticket-en.png) **Detalle de ticket (inglés)**      |
| ![Tokens de API](docs/screenshots/07-tokens-mcp.png) **Tokens de API y conexión MCP** | ![Integraciones](docs/screenshots/08-integraciones.png) **Integraciones y URL de ingesta** |

Contexto de un error de Sentry dentro del ticket (traza, migas de pan, petición, usuario y contextos):

<img src="docs/screenshots/05-contexto-error-sentry.png" alt="Panel de contexto de error de Sentry" width="720">

Otras capturas: [alarma de CloudWatch](docs/screenshots/06-alarma-cloudwatch.png) y [configuración de una integración con su registro de entregas](docs/screenshots/09-integracion-detalle.png).

## Arquitectura

Es una única aplicación Next.js. Las personas usan páginas renderizadas en el servidor y modifican datos con server actions que corren con su sesión de Supabase, así que **Row Level Security (RLS) es la capa principal de autorización**. Las máquinas usan tres tipos de route handlers: el servidor MCP, los webhooks de ingesta y una ruta de cron.

```mermaid
flowchart LR
  subgraph Clientes
    B[Navegador]
    A[Agente IA<br/>Kiro, Claude, Cursor]
    S[Sentry]
    SNS[AWS SNS<br/>CloudWatch Alarms]
    L[Lambda log-forwarder<br/>CloudWatch Logs]
    G[Sistema propio<br/>webhook genérico]
    C[Vercel Cron]
  end

  subgraph Next.js
    P[Páginas y server actions<br/>/locale/org/...]
    M["/api/mcp"]
    W["/api/webhooks/{sentry,aws-sns,aws-logs,generic}/:id"]
    CR["/api/cron/process-pending"]
    SD["scopedDb(orgId)"]
  end

  subgraph Supabase
    DB[(Postgres<br/>RLS, triggers, RPC)]
    RT[Realtime]
    ST[Storage]
    AU[Auth]
  end

  B -- cookie de sesión --> P
  P -- clave anon + JWT --> DB
  B -. suscripción .-> RT
  B -. adjuntos .-> ST
  P --> AU
  A -- Bearer mt_... --> M
  S -- HMAC --> W
  SNS -- firma RSA de AWS --> W
  L -- HMAC v1= --> W
  G -- HMAC v1= --> W
  C -- Bearer CRON_SECRET --> CR
  M --> SD
  W --> SD
  CR --> SD
  SD -- service role, filtrado por organización --> DB
```

### Rutas de petición

| Ruta                                     | Quién llama                   | Autenticación                          | Cliente de Supabase                | Autorización                                |
| ---------------------------------------- | ----------------------------- | -------------------------------------- | ---------------------------------- | ------------------------------------------- |
| Páginas (`src/app/[locale]/**`)          | Navegador                     | Cookie de sesión (`@supabase/ssr`)     | Cliente de usuario (anon + JWT)    | RLS                                         |
| Server actions (`src/server/actions/**`) | Navegador                     | Misma cookie                           | Cliente de usuario                 | RLS + comprobaciones en funciones SQL       |
| Componentes cliente (realtime, subidas)  | Navegador                     | Sesión                                 | `createBrowserClient`              | RLS y políticas de Storage                  |
| `/auth/confirm`, `/auth/callback`        | Enlaces de correo             | Token de un solo uso                   | Cliente de usuario                 | Supabase Auth                               |
| `/api/mcp`                               | Clientes MCP                  | `Authorization: Bearer <token>`        | Service role vía `scopedDb(orgId)` | Organización del token, permisos de miembro |
| `/api/webhooks/<origen>/<id>`            | Sentry, SNS, Lambda, terceros | HMAC o firma de SNS                    | Service role vía `scopedDb(orgId)` | Organización de la integración              |
| `/api/cron/process-pending`              | Vercel Cron o llamada manual  | `Authorization: Bearer ${CRON_SECRET}` | Service role                       | n/a                                         |

### Decisiones clave

- **Las reglas de negocio viven en Postgres.** Numeración de tickets, reglas de épicas, protección del último owner, registro de actividad, validación de estados y coherencia entre organizaciones son restricciones, triggers y funciones SQL. La interfaz, el MCP y la ingesta no pueden divergir porque todos escriben a través de las mismas funciones RPC.
- **`scopedDb(orgId)` para el código con service role.** El MCP y la ingesta no tocan el cliente admin directamente: un envoltorio añade `organization_id = orgId` a cada lectura, lo fuerza en cada inserción, admite solo una lista cerrada de tablas y deja los tickets en solo lectura (se modifican por RPC). Una regla de ESLint impide importar el cliente admin desde otros módulos, y `npm run check:no-admin-in-client` comprueba que la clave no llega al bundle del navegador.
- **Ingesta en línea + `after()` + cron.** Cada webhook verifica la firma, guarda el payload crudo (deduplicado por una clave de entrega) y lo procesa en la misma petición con un presupuesto de 5 s. El único paso lento, pedir a la API de Sentry el evento completo, se ejecuta en `after()` sin retrasar la respuesta. Como red de seguridad, `/api/cron/process-pending` reprocesa entregas atascadas o con fallos transitorios (máximo 3 intentos), y cualquier entrega fallida se puede reintentar desde la interfaz.
- **Lógica pura y probada.** Huellas, normalizadores de cada origen, verificación de firmas, parseo de trazas (Node, Python, Java), mapeo de prioridad y decisión de deduplicación son módulos puros en `src/lib/`, probados con Vitest contra fixtures. Las políticas RLS y los invariantes de la base de datos se prueban con pgTAP.

## Stack

| Área                     | Tecnología                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------- |
| Runtime                  | Node.js 22, npm                                                                           |
| Framework                | Next.js 16 (App Router, `src/proxy.ts`), React 19, TypeScript estricto                    |
| Interfaz                 | Tailwind CSS v4, shadcn/ui, lucide-react, next-themes, sonner                             |
| Formularios y validación | react-hook-form, zod 4 (esquemas compartidos por interfaz, server actions y MCP)          |
| Datos                    | Supabase: Postgres 17, Auth, Realtime, Storage (`@supabase/ssr`, `@supabase/supabase-js`) |
| i18n                     | next-intl 4                                                                               |
| MCP                      | `@modelcontextprotocol/sdk` 1.26.0 + `mcp-handler` 1.1.0 (Streamable HTTP, sin estado)    |
| Tablero                  | @dnd-kit, fractional-indexing                                                             |
| Markdown                 | react-markdown + remark-gfm + rehype-sanitize                                             |
| Pruebas                  | Vitest, pgTAP (`supabase test db`)                                                        |
| Calidad                  | ESLint 9 (flat config, eslint-plugin-i18next), Prettier                                   |
| AWS                      | Lambda Node.js 22 (arm64) + plantilla SAM                                                 |

## Estructura de carpetas

```
.
├── aws/log-forwarder/      Lambda + plantilla SAM para CloudWatch Logs y el tema SNS de alarmas
├── docs/screenshots/       Capturas del README
├── fixtures/               Payloads reales de Sentry, SNS, CloudWatch Logs y webhook genérico
├── messages/               es.json y en.json (traducciones)
├── scripts/                Utilidades de desarrollo (tsx): envío de eventos, smoke MCP, cron, seed masivo
├── src/
│   ├── app/
│   │   ├── [locale]/       Páginas: auth, cuenta, [orgSlug]/projects, browse, issues, settings
│   │   ├── api/            mcp, webhooks/<origen>/[integrationId], cron/process-pending
│   │   └── auth/           confirm y callback de los enlaces de correo
│   ├── components/         Componentes por funcionalidad (board, tickets, errors, settings…) y ui/ de shadcn
│   ├── i18n/               Rutas, carga de mensajes y navegación de next-intl
│   ├── lib/                Lógica pura: dominio, crypto, normalizadores de errores, markdown, clientes Supabase
│   ├── server/
│   │   ├── actions/        Server actions de la interfaz
│   │   ├── db/             scopedDb y adminBootstrap (únicos usuarios de la service role)
│   │   ├── ingestion/      Pipeline, adaptadores por origen, reintentos, cron, enriquecimiento de Sentry
│   │   ├── mcp/            Autenticación, DTO y una herramienta por archivo en tools/
│   │   ├── queries/        Lecturas para las páginas
│   │   └── services/       Lógica compartida por server actions y MCP
│   └── proxy.ts            Redirección de idioma y refresco de sesión
└── supabase/
    ├── migrations/         Esquema, funciones RPC, RLS, Storage y Realtime
    ├── tests/              Pruebas pgTAP
    ├── templates/          Correos de Auth (bilingües)
    └── seed.sql            Datos demo
```

## Puesta en marcha local

Funciona igual en Windows, macOS y Linux.

### Requisitos

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) en ejecución (Supabase local corre en contenedores).
- Node.js 22 (`.nvmrc` = `22`; con nvm: `nvm use`).
- Git.

La CLI de Supabase se instala como dependencia del proyecto (`npx supabase`), no hace falta instalarla aparte.

### Pasos

```bash
git clone <url-del-repositorio> manejo_tareas
cd manejo_tareas
npm ci
npm run db:start      # levanta Supabase local (la primera vez descarga las imágenes)
npm run db:reset      # aplica las migraciones y carga supabase/seed.sql
```

Crea `.env.local` a partir de `.env.example`:

```bash
cp .env.example .env.local            # macOS / Linux
Copy-Item .env.example .env.local     # Windows PowerShell
```

Rellena las claves con la salida de `npx supabase status`:

| Variable en `.env.local`        | Valor de `npx supabase status`                     |
| ------------------------------- | -------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Project URL (`http://127.0.0.1:54321`)             |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `ANON_KEY` (o `Publishable key`)                   |
| `SUPABASE_SERVICE_ROLE_KEY`     | `SERVICE_ROLE_KEY` (o `Secret key`); solo servidor |
| `CRON_SECRET`                   | Cualquier cadena aleatoria de 16 caracteres o más  |

`npx supabase status -o env` muestra las claves como `CLAVE=valor`. Cada variable de `.env.example` está comentada; los valores por defecto sirven para desarrollo.

**Ajustes que también aplica la base de datos.** `ORG_CREATION_ENABLED` y `NEXT_PUBLIC_ATTACHMENT_MAX_MB` no son solo opciones de la interfaz. La función `create_organization` consulta la tabla `private.app_settings` y está **cerrada por defecto**: rechaza la creación de organizaciones (`org_creation_disabled`) aunque se llame directamente por la API REST. El límite del bucket `attachments` arranca en 25 MB. Al arrancar, el servidor (`src/instrumentation.ts`) llama a `public.sync_app_settings` con la clave service role y copia ambos valores a la base de datos. También se sincroniza antes de cada creación de organización, para cubrir un `db reset` con el servidor ya en marcha. Si cambias cualquiera de las dos variables, reinicia el servidor (en Vercel basta con un nuevo despliegue). Si el arranque registra `app_settings.sync_failed`, la base de datos conserva el último valor sincronizado. Para comprobarlo: `select * from private.app_settings;` en Supabase Studio.

Arranca la app:

```bash
npm run dev
```

- App: http://localhost:3000 (redirige a `/es`).
- Correos de Auth (enlace mágico, invitaciones, recuperación): Mailpit en http://127.0.0.1:54324.
- Supabase Studio: http://127.0.0.1:54323.

Para parar Supabase: `npm run db:stop`.

## Credenciales demo

**Solo para desarrollo local.** El seed crea estos usuarios, todos con la contraseña `Demo1234!`:

| Correo              | Rol                                 |
| ------------------- | ----------------------------------- |
| `owner@demo.local`  | Owner de Demo, miembro de Acme      |
| `admin@demo.local`  | Admin de Demo                       |
| `ana@demo.local`    | Miembro de Demo                     |
| `viewer@demo.local` | Viewer de Demo (interfaz en inglés) |
| `owner@acme.local`  | Owner de Acme                       |

Organizaciones: **Demo** (`/es/demo`, proyectos `OPS`, `WEB` y `LOAD`) y **Acme** (`/es/acme`, proyecto `CORE`). Incluye unos 30 tickets, una épica `WEB-1` con hijos, las subtareas `OPS-13` y `OPS-14` de la historia `OPS-10`, comentarios, un error de Sentry enlazado a `OPS-7`, una alarma de CloudWatch en `OPS-8` y una integración de cada tipo con secretos locales fijos. Los adjuntos no se pueden sembrar por SQL: súbelos desde un ticket.

Qué probar con cada usuario, los escenarios de prueba paso a paso y cómo reiniciar los datos: [docs/USUARIOS_DE_PRUEBA.md](docs/USUARIOS_DE_PRUEBA.md). Al iniciar sesión, `owner@demo.local` puede abrirse en Acme (la última organización usada), donde solo es miembro: cambia a Demo con el selector de organización para tener permisos de propietario.

## Scripts

| Script                                           | Qué hace                                                                          |
| ------------------------------------------------ | --------------------------------------------------------------------------------- |
| `npm run dev`                                    | Servidor de desarrollo de Next.js                                                 |
| `npm run build` / `npm start`                    | Build de producción y servidor                                                    |
| `npm run lint`                                   | ESLint                                                                            |
| `npm run format` / `npm run format:check`        | Prettier (escribir / comprobar)                                                   |
| `npm run typecheck`                              | `tsc` de la app y de la Lambda                                                    |
| `npm test`                                       | Pruebas unitarias con Vitest                                                      |
| `npm run db:start` / `npm run db:stop`           | Arranca o para Supabase local                                                     |
| `npm run db:reset`                               | Recrea la base local con migraciones y seed                                       |
| `npm run db:test`                                | Pruebas pgTAP (RLS e invariantes)                                                 |
| `npm run db:types`                               | Regenera `src/lib/supabase/database.types.ts`                                     |
| `npm run seed:bulk`                              | Inserta 1.000 tickets en el proyecto `LOAD` (`-- --count N`)                      |
| `npm run check:concurrency`                      | Creación concurrente de tickets sin números repetidos                             |
| `npm run check:i18n`                             | Paridad de claves entre `es.json` y `en.json` y una clave por cada código y enum  |
| `npm run check:no-admin-in-client`               | La clave service role no aparece en `.next/static` (ejecutar tras `build`)        |
| `npm run check:sam-yaml`                         | Parseo de `aws/log-forwarder/template.yaml` sin SAM CLI                           |
| `npm run send:test-event -- <origen> <fixture>`  | Firma un fixture y lo envía al webhook local (`sentry`, `sns`, `logs`, `generic`) |
| `npm run mcp:smoke -- --token <t> --revoked <t>` | Prueba de extremo a extremo del servidor MCP                                      |
| `npm run cron:process-pending`                   | Llama al cron local con `CRON_SECRET`                                             |

Ejemplos de `send:test-event`: `npm run send:test-event -- sentry event_alert`, `npm run send:test-event -- generic minimal --new-event-id`, `npm run send:test-event -- logs node_multiline`. Para SNS el servidor debe arrancar con `SNS_SIGNATURE_BYPASS=1` (solo desarrollo), porque las firmas de AWS no se pueden generar en local.

## Idiomas (i18n)

- Las rutas siempre llevan prefijo de idioma (`/es/...`, `/en/...`). La primera visita es en español; después se respeta la cookie `NEXT_LOCALE` y, con sesión iniciada, el idioma del perfil.
- Los textos están en `messages/es.json` y `messages/en.json`, por espacios de nombres (`tickets`, `board`, `integrations`…). Un test comprueba que ambos archivos tienen las mismas claves y los mismos argumentos ICU.
- El idioma por defecto de la organización (Configuración → General) decide el idioma de las descripciones que genera la ingesta. El servidor MCP responde siempre en inglés.

### Añadir un tercer idioma

1. Copia `messages/en.json` a `messages/<código>.json` y tradúcelo.
2. Añade el código a `locales` en `src/i18n/routing.ts`.
3. Crea una migración que reemplace `private.supported_locales()` para incluir el código. Esa función alimenta las restricciones de `profiles.locale` y `organizations.default_locale` y la lista de slugs reservados. Como reemplazarla no revalida las filas existentes, la migración debe fallar antes si alguna organización ya usa el código como slug:

   ```sql
   do $$ begin
     if exists (select 1 from public.organizations where lower(slug) = 'pt') then
       raise exception 'slug_conflicts_with_locale';
     end if;
   end $$;
   ```

4. Ejecuta `npm run db:reset`, `npm test` y `npm run check:i18n`.

## Guía MCP: conectar agentes de IA

El servidor MCP usa transporte **Streamable HTTP** sin estado en:

```
http://localhost:3000/api/mcp          (local)
https://<tu-app>/api/mcp               (producción)
```

Cada petición lleva la cabecera `Authorization: Bearer mt_…`. El token pertenece a una organización y actúa con permisos de miembro.

### 1. Crear un token

1. Entra como admin u owner (por ejemplo `owner@demo.local`).
2. Ve a **Configuración → Tokens de API → Nuevo token**, ponle un nombre y una caducidad.
3. Copia el token (`mt_xxxxxxxx_…`). Solo se muestra una vez; en la base de datos se guarda su hash SHA-256.

Revocar un token corta el acceso en la siguiente petición.

### 2. Configurar el cliente

Sustituye `mt_…` por tu token en cada ejemplo.

**Kiro** (`.kiro/settings/mcp.json` del workspace o `~/.kiro/settings/mcp.json`):

```json
{
  "mcpServers": {
    "manejo-tareas": {
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer mt_…"
      }
    }
  }
}
```

**Cursor** (`.cursor/mcp.json` del proyecto o `~/.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "manejo-tareas": {
      "url": "http://localhost:3000/api/mcp",
      "headers": {
        "Authorization": "Bearer mt_…"
      }
    }
  }
}
```

**Claude Desktop** (`claude_desktop_config.json`, en Ajustes → Desarrollador → Editar configuración). Claude Desktop lanza servidores locales por stdio, así que se usa [`mcp-remote`](https://www.npmjs.com/package/mcp-remote) como puente hacia el servidor HTTP:

```json
{
  "mcpServers": {
    "manejo-tareas": {
      "command": "npx",
      "args": [
        "-y",
        "mcp-remote",
        "http://localhost:3000/api/mcp",
        "--header",
        "Authorization:${AUTH_HEADER}"
      ],
      "env": {
        "AUTH_HEADER": "Bearer mt_…"
      }
    }
  }
}
```

El valor de la cabecera va en `env` para evitar problemas con los espacios en los argumentos en Windows. El mismo bloque sirve para cualquier cliente que solo admita servidores stdio. Reinicia Claude Desktop tras editar el archivo.

### Solución de problemas

- **El cliente abre un inicio de sesión OAuth:** la cabecera `Authorization: Bearer mt_…` no está configurada o no llega. Sin token válido el servidor responde `401` con `WWW-Authenticate: Bearer … resource_metadata=…`, y algunos clientes interpretan eso como una invitación a OAuth. La app no implementa OAuth (`/.well-known/oauth-protected-resource` devuelve 404): revisa la cabecera.
- **`401` con un token correcto:** el token puede estar revocado o caducado. El cuerpo de la respuesta es el mismo en todos los casos a propósito; comprueba su estado en Configuración → Tokens de API.
- **`413`:** el cuerpo de la petición supera `MCP_MAX_BODY_BYTES` (1 MiB por defecto).

### Herramientas

| Herramienta         | Para qué sirve                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `list_projects`     | Proyectos de la organización (opcionalmente archivados)                                                                   |
| `list_statuses`     | Estados de un proyecto, para saber a dónde se puede mover un ticket                                                       |
| `list_members`      | Miembros con id, nombre, correo y rol                                                                                     |
| `search_tickets`    | Búsqueda con filtros (proyecto, estado, responsable, prioridad, tipo, etiqueta, origen, fecha, texto), orden y paginación |
| `get_ticket`        | Ticket completo con padre, hijos, subtareas y su progreso, comentarios, adjuntos (metadatos) y errores asociados          |
| `get_error_event`   | Contexto completo de un error: grupo, eventos recientes, payload crudo y evento enriquecido de Sentry                     |
| `create_ticket`     | Crea un ticket; `type: "subtask"` exige `parent` (clave o id de un bug, tarea o historia del proyecto)                    |
| `update_ticket`     | Cambia título, descripción, prioridad, tipo, etiquetas, épica o fecha límite                                              |
| `transition_ticket` | Mueve un ticket a otro estado; al cerrar un padre devuelve `openSubtasks` y un aviso si quedan subtareas abiertas         |
| `assign_ticket`     | Asigna o desasigna (por id o correo de un miembro)                                                                        |
| `add_comment`       | Añade un comentario en Markdown                                                                                           |

Los tickets se referencian por clave (`OPS-7`) o uuid. Los errores de validación y de negocio se devuelven como resultado de herramienta con `isError: true` y un código (`status_not_in_project`, `assignee_not_member`, `project_archived`…), nunca como excepción.

Prueba rápida de extremo a extremo: `npm run mcp:smoke -- --token <token> --revoked <token-revocado>`.

## Guía Sentry

La app recibe los webhooks de una **Internal Integration** de Sentry.

### 1. Crear la integración en la app

En **Configuración → Integraciones → Nueva integración**, elige **Sentry** y el proyecto destino. Copia la **URL de ingesta**: `https://<tu-app>/api/webhooks/sentry/<id>`.

Sentry tiene que poder llegar a esa URL. En local, publícala con un túnel (por ejemplo `cloudflared tunnel --url http://localhost:3000` o `ngrok http 3000`) o usa `npm run send:test-event -- sentry event_alert` para simular el envío.

### 2. Crear la Internal Integration en Sentry

1. En Sentry: **Settings → Developer Settings → Custom Integrations → Create New Integration → Internal Integration**.
2. **Webhook URL**: la URL de ingesta.
3. Activa **Alert Rule Action** si quieres enviar eventos desde reglas de alerta.
4. **Permissions**: `Issue & Event: Read` (necesario para el enriquecimiento opcional).
5. **Webhooks**: marca `issue` (creado, resuelto, reabierto, asignado, ignorado) y, si tu plan lo permite, `error`.
6. Guarda y copia el **Client Secret**.

### 3. Pegar los secretos en la app

En la integración de la app, sección **Secretos**:

- **Client Secret**: verifica la firma `sentry-hook-signature` (HMAC-SHA256 del cuerpo). Una firma inválida devuelve `401` y no se guarda nada.
- **Token de API de Sentry** (opcional): un token de la misma Internal Integration. Junto con el **slug de la organización en Sentry** (en Reglas y opciones), permite pedir el evento completo (`/issues/<id>/events/latest/`) cuando el webhook `issue.created` no trae traza. El enriquecimiento corre después de responder a Sentry y, si falla, el ticket ya existe y el panel muestra el motivo.
- **URL base de Sentry**: `https://sentry.io` por defecto. Para la región de la UE usa `https://de.sentry.io`; para Sentry self-hosted, la URL de tu instancia. Debe ser un origen sin ruta, query ni fragmento (`https://host[:puerto]`). Solo se aceptan `sentry.io`, `*.sentry.io` y los hosts que el operador liste en `SENTRY_ALLOWED_HOSTS` (separados por comas, con el puerto si no es 443). `http://localhost` solo funciona fuera de producción. Antes de cada consulta, el servidor resuelve el host y rechaza IPs privadas, de loopback o link-local (`url_not_allowed`), así que una instancia self-hosted debe tener una IP pública. Las redirecciones se rechazan, la respuesta tiene un tope de 2 MB y un timeout de `SENTRY_FETCH_TIMEOUT_MS`.

### Qué crea cada recurso

| Recurso de Sentry                                   | Resultado                                                           |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| `issue.created`                                     | Ticket nuevo (o una ocurrencia más si la huella ya existe)          |
| `event_alert` (regla de alerta), `error`            | Ocurrencia: crea el ticket o suma al existente                      |
| `issue.resolved`                                    | Comentario "Marcado como resuelto en Sentry", sin cambiar el estado |
| `issue.unresolved`                                  | Comentario y reapertura del ticket si estaba hecho                  |
| `issue.assigned`, `issue.ignored`, `issue.archived` | Comentario informativo                                              |
| `installation`, `metric_alert`, `comment`…          | Se guarda como entrega ignorada                                     |

**Doble conteo:** si una issue llega por `issue.created` sin id de evento y una regla de alerta envía también `event_alert` del mismo primer evento, ese evento se cuenta dos veces. Recomendación: usa los webhooks de `issue` para crear tickets y las señales de ciclo de vida, y las reglas de alerta para contar ocurrencias.

## Guía AWS CloudWatch

Hay dos integraciones independientes. La guía paso a paso de la pila AWS, con todos los parámetros, está en [`aws/log-forwarder/README.es.md`](aws/log-forwarder/README.es.md).

### CloudWatch Alarms (vía SNS)

1. En la app, crea una integración **CloudWatch Alarms (SNS)** y copia su URL (`https://<tu-app>/api/webhooks/aws-sns/<id>`). No tiene secreto: SNS firma cada mensaje con un certificado de AWS, y la app valida el host del certificado (`sns.<región>.amazonaws.com`), su vigencia y la firma.
2. Suscribe la URL por HTTPS a un tema SNS. Puedes crear el tema con la pila SAM (`CreateAlarmTopic=true`, `AlarmsEndpointUrl=<url>`) o a mano:

   ```bash
   aws sns subscribe --topic-arn <arn-del-tema> --protocol https \
     --notification-endpoint https://tu-app.example.com/api/webhooks/aws-sns/<id>
   ```

3. **Auto-confirmación:** la app confirma la suscripción sola al recibir el `SubscriptionConfirmation` (solo sigue `SubscribeURL` de hosts de SNS de la misma región). El resultado se ve en Entregas recientes.
4. Pega el ARN del tema en **ARN de temas SNS permitidos**. Con la lista vacía se acepta cualquier tema con firma válida, lo que es menos estricto.
5. Añade el tema a las acciones `ALARM` y `OK` de tus alarmas.

Una alarma en `ALARM` crea un ticket (o suma una ocurrencia); al volver a `OK` se añade un comentario. `INSUFFICIENT_DATA` se ignora salvo que actives la opción correspondiente.

Prueba:

```bash
aws cloudwatch set-alarm-state --alarm-name api-5xx --state-value ALARM --state-reason "prueba"
aws cloudwatch set-alarm-state --alarm-name api-5xx --state-value OK --state-reason "prueba"
```

### CloudWatch Logs (vía Lambda)

La Lambda de `aws/log-forwarder/` recibe los eventos de los filtros de suscripción, reconstruye trazas de varias líneas, los agrupa en lotes y los envía a la app firmados con HMAC. Requiere AWS CLI v2, [AWS SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) y Node.js 22.

1. En la app, crea una integración **CloudWatch Logs**. Copia la URL (`https://<tu-app>/api/webhooks/aws-logs/<id>`) y el **secreto de firma**, que solo se muestra una vez.
2. Guarda el secreto en Secrets Manager.

   PowerShell:

   ```powershell
   $secretArn = aws secretsmanager create-secret --name manejo-tareas/log-forwarder `
     --secret-string "<secreto>" --query ARN --output text
   ```

   bash:

   ```bash
   SECRET_ARN=$(aws secretsmanager create-secret --name manejo-tareas/log-forwarder \
     --secret-string '<secreto>' --query ARN --output text)
   ```

3. Despliega desde `aws/log-forwarder/`:

   ```bash
   sam validate --lint
   sam build
   sam deploy --guided
   ```

   El asistente pide `IngestUrl`, `SigningSecretArn`, `LogGroupNames` (separados por comas), `FilterPattern` y, opcionalmente, `AlarmsEndpointUrl` y `CreateAlarmTopic` para el tema SNS de alarmas.

4. **Patrón del filtro.** El valor por defecto deja pasar líneas de error y líneas de continuación de trazas:

   ```
   ?ERROR ?Error ?Exception ?FATAL ?Traceback ?"Caused by" ?"    at "
   ```

   Compruébalo con tus líneas reales antes de desplegar:

   ```bash
   aws logs test-metric-filter \
     --filter-pattern '?ERROR ?Error ?Exception ?FATAL ?Traceback ?"Caused by" ?"    at "' \
     --log-event-messages "Error: boom" "    at handler (/var/task/index.js:10:5)"
   ```

   Si las continuaciones no coinciden, usa `FilterPattern=""` y deja que la app filtre por el **nivel mínimo** de la integración.

5. Prueba con una línea de log.

   PowerShell:

   ```powershell
   $group = "/aws/lambda/facturacion"
   $stream = "prueba-$(Get-Date -Format yyyyMMddHHmmss)"
   aws logs create-log-stream --log-group-name $group --log-stream-name $stream
   $ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
   aws logs put-log-events --log-group-name $group --log-stream-name $stream `
     --log-events "timestamp=$ts,message=ERROR No se pudo generar la factura 123"
   ```

   bash:

   ```bash
   GROUP=/aws/lambda/facturacion
   STREAM="prueba-$(date +%Y%m%d%H%M%S)"
   aws logs create-log-stream --log-group-name "$GROUP" --log-stream-name "$STREAM"
   aws logs put-log-events --log-group-name "$GROUP" --log-stream-name "$STREAM" \
     --log-events "timestamp=$(($(date +%s) * 1000)),message=ERROR No se pudo generar la factura 123"
   ```

Cada huella crea un ticket; las repeticiones suman ocurrencias. Sin AWS, `npm run send:test-event -- logs node_multiline` simula un lote con la misma agrupación y firma que la Lambda.

## Especificación del webhook genérico

Para cualquier sistema que no sea Sentry ni AWS.

```
POST https://<tu-app>/api/webhooks/generic/<integrationId>
Content-Type: application/json
X-Webhook-Timestamp: <segundos unix>
X-Webhook-Signature: v1=<hex(HMAC_SHA256(secreto, timestamp + "." + cuerpo))>
```

- El secreto es el **secreto de firma** que muestra la app al crear la integración (o al rotarlo).
- La firma se calcula sobre los **bytes exactos** del cuerpo enviado.
- Se rechaza con `401` una firma inválida o un timestamp con más de 300 s de diferencia con el reloj del servidor.
- Con la integración desactivada responde `403`. El cuerpo máximo es 1 MiB (`WEBHOOK_MAX_BODY_BYTES_GENERIC`).

### Cuerpo

Solo `eventId` y `message` son obligatorios. Las claves desconocidas en el nivel superior se rechazan; usa `extra` para datos arbitrarios.

| Campo                | Tipo                                                 | Notas                                                                                       |
| -------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `eventId`            | string (1–200)                                       | **Obligatorio.** Clave de idempotencia: reenviar el mismo `eventId` devuelve `duplicate`    |
| `message`            | string (1–10 000)                                    | **Obligatorio**                                                                             |
| `title`              | string (1–255)                                       | Título del ticket; por defecto se deriva del mensaje                                        |
| `level`              | `fatal` \| `error` \| `warning` \| `info` \| `debug` | Por defecto `error`                                                                         |
| `environment`        | string (≤ 64)                                        | Se usa en reglas de prioridad y entornos ignorados                                          |
| `release`, `service` | string (≤ 200)                                       |                                                                                             |
| `timestamp`          | ISO 8601 con zona, o epoch en ms                     | Por defecto, la hora de recepción                                                           |
| `errorType`          | string (≤ 200)                                       | Por ejemplo `TypeError`                                                                     |
| `stacktrace`         | string (≤ 50 000)                                    | Traza en texto; se parsea si no hay `frames` (Node, Python, Java)                           |
| `frames`             | array (≤ 200)                                        | Marcos estructurados (`filename`, `function`, `lineno`, `colno`, `in_app`, `context_line`…) |
| `tags`               | objeto string → string (≤ 100 claves)                |                                                                                             |
| `request`            | `{ method?, url?, headers?, query?, data? }`         | Las cabeceras sensibles se enmascaran                                                       |
| `user`               | `{ id?, email?, username?, ipAddress? }`             |                                                                                             |
| `fingerprint`        | string (1–200)                                       | Agrupación explícita; si falta, se calcula a partir del tipo, el mensaje y la traza         |
| `url`                | URL https                                            | Enlace de vuelta al sistema origen                                                          |
| `extra`              | objeto                                               | Datos adicionales sin esquema                                                               |

### Respuestas

| Código | Cuerpo                                                                                  | Significado                                                                                          |
| ------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `200`  | `{"status":"processed","deliveryId":"…"}`                                               | Ticket creado u ocurrencia añadida                                                                   |
| `200`  | `{"status":"duplicate"}`                                                                | Ese `eventId` ya se recibió                                                                          |
| `200`  | `{"status":"ignored","deliveryId":"…"}`                                                 | Entorno ignorado o proyecto archivado                                                                |
| `200`  | `{"status":"failed","deliveryId":"…","error":"schema_invalid","errors":["message: …"]}` | Firma correcta pero cuerpo inválido (hasta 3 problemas en `errors`); se guarda y se puede reintentar |
| `401`  | `{"error":"invalid_signature"}`                                                         | Firma o timestamp inválidos                                                                          |
| `403`  | `{"error":"integration_disabled"}`                                                      | Integración desactivada                                                                              |
| `404`  | `{"error":"not_found"}`                                                                 | La integración no existe                                                                             |
| `413`  | `{"error":"payload_too_large"}`                                                         | Cuerpo demasiado grande                                                                              |

### Ejemplo con curl (bash, macOS, Linux, Git Bash)

Los valores son los del seed local (integración "Webhook genérico" de Demo, proyecto `WEB`):

```bash
URL=http://localhost:3000/api/webhooks/generic/30000000-0000-4000-8000-000000000004
SECRET=local-generic-signing-secret-demo-0004
BODY='{"eventId":"readme-curl-0001","message":"No se pudo cobrar el pedido 123","level":"error","environment":"production","service":"checkout","errorType":"PaymentError"}'
TS=$(date +%s)
SIG=$(printf '%s.%s' "$TS" "$BODY" | openssl dgst -sha256 -hmac "$SECRET" | sed 's/^.* //')
curl -sS -X POST "$URL" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Timestamp: $TS" \
  -H "X-Webhook-Signature: v1=$SIG" \
  --data "$BODY"
```

### Ejemplo con PowerShell + Node (Windows)

Node calcula la firma; el cuerpo se pasa por variable de entorno para que PowerShell no altere las comillas, y se envía como bytes UTF-8 para que coincida con lo firmado:

```powershell
$url = "http://localhost:3000/api/webhooks/generic/30000000-0000-4000-8000-000000000004"
$env:WEBHOOK_SECRET = "local-generic-signing-secret-demo-0004"
$env:WEBHOOK_BODY = '{"eventId":"readme-ps-0001","message":"No se pudo cobrar el pedido 123","level":"error","environment":"production","service":"checkout","errorType":"PaymentError"}'
$env:WEBHOOK_TS = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds().ToString()
$sig = node -e "const c=require('crypto');const e=process.env;process.stdout.write(c.createHmac('sha256',e.WEBHOOK_SECRET).update(e.WEBHOOK_TS+'.'+e.WEBHOOK_BODY).digest('hex'))"
Invoke-RestMethod -Method Post -Uri $url -ContentType "application/json" `
  -Headers @{ "X-Webhook-Timestamp" = $env:WEBHOOK_TS; "X-Webhook-Signature" = "v1=$sig" } `
  -Body ([Text.Encoding]::UTF8.GetBytes($env:WEBHOOK_BODY))
```

### Ejemplo en Node.js (fetch)

```js
import { createHmac } from "node:crypto";

const url = process.env.WEBHOOK_URL;
const secret = process.env.WEBHOOK_SECRET;
const body = JSON.stringify({
  eventId: crypto.randomUUID(),
  message: "No se pudo cobrar el pedido 123",
  level: "error",
  environment: "production",
});
const ts = String(Math.floor(Date.now() / 1000));
const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");

const res = await fetch(url, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Webhook-Timestamp": ts,
    "X-Webhook-Signature": `v1=${sig}`,
  },
  body,
});
console.log(res.status, await res.json());
```

## Despliegue en Vercel + Supabase Cloud

### Supabase

1. Crea un proyecto en [Supabase](https://supabase.com) (Postgres 15 o superior).
2. Aplica las migraciones desde tu máquina:

   ```bash
   npx supabase login
   npx supabase link --project-ref <ref-del-proyecto>
   npx supabase db push
   ```

   No cargues `supabase/seed.sql` en producción: contiene usuarios y secretos de demo.

   Supabase ya no da permisos automáticos sobre las tablas nuevas del esquema `public` (obligatorio en todos los proyectos desde el 30 de octubre de 2026). Las migraciones los dan de forma explícita: a `authenticated` en `…0800_rls.sql` y a `service_role` en `…1500_service_role_grants.sql`. Si una migración nueva crea tablas en `public`, añade también sus `grant` para `authenticated`; sin ellos, la app recibe `permission denied` (42501).

3. En **Authentication → URL Configuration**, pon la URL de la app como Site URL y añade `https://<tu-app>/**` a las Redirect URLs.
4. Copia las plantillas de `supabase/templates/` en **Authentication → Email Templates** y configura un SMTP propio para enviar correos reales.

### Vercel

1. Importa el repositorio en [Vercel](https://vercel.com) (framework Next.js, Node.js 22).
2. Configura las variables de entorno de `.env.example`. Como mínimo: `NEXT_PUBLIC_APP_URL` (la URL pública, se usa en enlaces e integraciones), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y `CRON_SECRET`. Deja `SNS_SIGNATURE_BYPASS` e `INGEST_FAULT_INJECTION` sin definir o en `0` (en producción se ignoran igualmente).
3. Despliega.

`vercel.json` fija las funciones en la región `iad1` (Washington D. C.), junto a un proyecto de Supabase en `us-east-1`. Si tu proyecto de Supabase está en otra región, cambia `regions` por la [región de Vercel](https://vercel.com/docs/regions) más cercana: cada consulta a la base cruza esa distancia.

### Cron

`vercel.json` programa `/api/cron/process-pending` una vez al día (`0 3 * * *`), porque el plan Hobby de Vercel no admite crons más frecuentes. En el plan Pro, cambia la expresión a `*/10 * * * *` para reprocesar entregas atascadas cada 10 minutos:

```json
{
  "regions": ["iad1"],
  "crons": [{ "path": "/api/cron/process-pending", "schedule": "*/10 * * * *" }]
}
```

Vercel envía `Authorization: Bearer $CRON_SECRET` automáticamente. El cron es solo una red de seguridad: la ingesta normal es inmediata y los admins pueden reintentar desde la interfaz.

## Notas de seguridad

- **Aislamiento por organización:** RLS en todas las tablas, con pruebas pgTAP que verifican que un usuario de una organización no puede leer ni escribir datos de otra. El código con service role pasa siempre por `scopedDb(orgId)`, y las claves foráneas compuestas impiden filas que mezclen organizaciones.
- **Secretos:** la clave service role solo existe en módulos `server-only`; una regla de ESLint y `npm run check:no-admin-in-client` impiden que llegue al navegador. Los secretos de integraciones están en una tabla sin acceso para usuarios y se muestran una sola vez. `.env.local` está en `.gitignore`.
- **Tokens de API:** se guarda solo su hash SHA-256; la revocación es inmediata porque no hay caché.
- **Webhooks:** se verifica la firma (HMAC con comparación en tiempo constante, o certificado de AWS) antes de procesar nada; el webhook genérico y el de logs rechazan timestamps con más de 5 minutos de diferencia. Las URL de certificados y de confirmación de SNS solo se aceptan en hosts de AWS.
- **Enmascarado:** `Authorization`, `Cookie`, `X-Api-Key` y cualquier cabecera o parámetro cuyo nombre contenga `token`, `secret`, `password` o `session` se guardan como `[masked]` en el contexto del error. El payload crudo se conserva intacto (solo visible para miembros de la organización), y la interfaz avisa de que puede contener datos personales.
- **Límites de tamaño:** cuerpos máximos por origen (`WEBHOOK_MAX_BODY_BYTES_*`) y para MCP (`MCP_MAX_BODY_BYTES`), aplicados antes de autenticar.
- **Markdown:** se renderiza sin HTML crudo y con `rehype-sanitize`.
- **Rate limiting:** no está implementado (trabajo futuro). Los controles actuales contra abuso son los límites de tamaño y la concurrencia reservada opcional de la Lambda.

## Roadmap

Fuera del alcance del MVP:

- Sprints y scrum, gestión de backlog, story points y velocidad.
- Editor de transiciones entre estados (el esquema ya lo soporta; hoy se permite cualquier transición).
- Informes, dashboards y gráficos burndown.
- Notificaciones por correo, push y Slack (hoy solo en la app), y preferencias de notificación por usuario.
- Facturación, planes y suscripciones, y flujos de alta SaaS más allá de crear una organización.
- SSO/SAML y proveedores OAuth (GitHub, Google).
- Tokens de API con permisos limitados o de solo lectura, y permisos por herramienta MCP.
- Rate limiting más allá de los límites de tamaño.
- Más orígenes de errores (Datadog, New Relic, GCP, Azure) y tickets para eventos de AWS que no sean errores.
- Relaciones entre tickets más allá de épica → hijo y subtareas (bloquea, duplica, relacionado), campos personalizados y registro de tiempo.
- Edición masiva e importación desde Jira o CSV.
- Suite completa de pruebas E2E.
- Idiomas además de español e inglés.

Mejoras técnicas previstas: secretos cifrados con Supabase Vault, reglas de enrutado por integración, retención del payload crudo, cierre automático de tickets al resolver en el origen y migración a `mcp-handler` 2.x.

## English summary

**Manejo de Tareas** is a multi-tenant, Jira-style issue tracker built with Next.js 16, Supabase and shadcn/ui. It has three parts: a task manager (organizations, projects, Kanban board, list view, comments, attachments, activity history, Spanish and English UI), an **MCP server** at `/api/mcp` with 11 tools so AI agents (Kiro, Claude Desktop, Cursor) can work on tickets using per-organization API tokens, and an **error ingestion pipeline** that turns Sentry, CloudWatch Alarms (SNS), CloudWatch Logs (through the included SAM Lambda) and a generic HMAC-signed webhook into deduplicated bug tickets with full debugging context.

Subtasks are full tickets of type `subtask` under a bug, task or story of the same project (epic → bug/task/story → subtask). Postgres enforces the hierarchy, and deleting a parent deletes its subtasks. The parent's detail shows progress and an inline "Add subtask" form, and a subtask's breadcrumb links to its parent and epic. The board and the list hide subtasks by default; "Show subtasks" (`?subtasks=1`) or the list filter `type=subtask` shows them. Closing a parent with open subtasks is allowed with a warning, and MCP `transition_ticket` returns `openSubtasks`.

Quick start: Docker Desktop and Node 22, then `npm ci`, `npm run db:start`, `npm run db:reset`, copy `.env.example` to `.env.local` with the keys from `npx supabase status`, and `npm run dev`. Sign in at http://localhost:3000 as `owner@demo.local` / `Demo1234!` (local only). The sections above cover MCP client setup, the integration guides, the webhook spec and deployment.

The database enforces `ORG_CREATION_ENABLED` on its own: `create_organization` is closed by default, and the server copies the flag (and the attachment size limit) into `private.app_settings` at startup through the service-role-only `public.sync_app_settings` RPC. Restart or redeploy after changing either variable. The Sentry base URL accepts only `sentry.io`, `*.sentry.io` and hosts listed in `SENTRY_ALLOWED_HOSTS`, and hosts that resolve to private addresses are refused.
