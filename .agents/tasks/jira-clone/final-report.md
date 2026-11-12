# Informe final: clon de Jira con servidor MCP e ingesta de errores

Fecha de la validación final: 2026-11-12. Rama `main`. La validación se hizo sobre el código de `69fc154` (revisión de código ronda 3 aprobada). Después de ese commit solo se agregaron archivos de evidencia y este informe; no cambió el código de la app.

## 1. Qué se construyó

**manejo_tareas** es un gestor de tickets multi-organización inspirado en Jira. Usa Next.js 16 (App Router, TypeScript strict), Tailwind v4 y shadcn/ui, y corre sobre Supabase (Postgres 17, Auth, Realtime, Storage) mediante `@supabase/ssr`. Tiene tres partes:

1. **Gestión de tareas.** Incluye organizaciones con roles (owner, admin, member, viewer), invitaciones por enlace, proyectos con clave (`OPS`) y tickets `bug/task/story/epic` con numeración secuencial (`OPS-12`). Ofrece un tablero Kanban con arrastrar y soltar y actualizaciones en tiempo real, una lista con filtros en la URL y paginación del lado del servidor, y la vista de detalle con comentarios en Markdown, adjuntos e historial de actividad traducido. La interfaz está en español por defecto y en inglés como segundo idioma, con tema claro y oscuro.
2. **Servidor MCP** en `/api/mcp` (SDK oficial `@modelcontextprotocol/sdk` 1.26.0, Streamable HTTP, sin estado). Usa tokens de API por organización, que se guardan como hash SHA-256 y se muestran una sola vez. Expone 11 herramientas: `list_projects`, `list_statuses`, `list_members`, `search_tickets`, `get_ticket`, `get_error_event`, `create_ticket`, `update_ticket`, `transition_ticket`, `assign_ticket` y `add_comment`. Toda la actividad queda atribuida al token.
3. **Ingesta de errores.** Recibe webhooks firmados de Sentry (Internal Integration), de AWS CloudWatch Alarms vía SNS, de CloudWatch Logs mediante una Lambda reenviadora (`aws/log-forwarder/`, con plantilla SAM) y de un webhook genérico con HMAC. Cada evento se guarda primero en crudo y es idempotente. Los errores se deduplican por huella (fingerprint), se cuentan las ocurrencias con un comentario limitado a uno por ventana, y un ticket cerrado se reabre ante una regresión. El panel de contexto del error muestra stack trace, breadcrumbs, tags, request con cabeceras sensibles enmascaradas, usuario, release, entorno y el payload crudo. Desde la interfaz de integraciones se pueden reintentar los eventos fallidos.

La seguridad se aplica en la base de datos con RLS en todas las tablas y funciones `security definer` con validaciones. El código que usa la clave service-role solo accede a través de `scopedDb(orgId)`.

## 2. Cómo correrlo localmente

Requisitos: Docker Desktop, Node 22 o superior y npm. En Windows se usa PowerShell.

1. **Abrir Docker Desktop** y esperar a que `docker info` responda.
2. **Instalar dependencias:** `npm ci`
3. **Levantar Supabase local:** `npx supabase start` (o `npm run db:start`). La API queda en http://127.0.0.1:54321, la base de datos en `127.0.0.1:54322`, Studio en http://127.0.0.1:54323 y Mailpit (correo local) en http://127.0.0.1:54324.
   - Si falla con `bind ... access forbidden` en Windows, el rango de puertos está reservado por WinNAT. Desde una consola de administrador: `net stop winnat` y luego `net start winnat`.
4. **Aplicar migraciones y seed:** `npx supabase db reset` (o `npm run db:reset`).
5. **Crear `.env.local`:** `Copy-Item .env.example .env.local`. Después completa los valores con la salida de `npx supabase status`:
   - `NEXT_PUBLIC_SUPABASE_URL` = `http://127.0.0.1:54321`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = la *Publishable key* (o `ANON_KEY`)
   - `SUPABASE_SERVICE_ROLE_KEY` = la *Secret key* (o `SERVICE_ROLE_KEY`). Solo se usa en el servidor.
   - `CRON_SECRET` = cualquier cadena aleatoria de 16 caracteres o más.
   - Opcional para probar SNS con los fixtures: `SNS_SIGNATURE_BYPASS=1` (se ignora en producción).
6. **Arrancar la app:** `npm run dev` y abrir http://localhost:3000.
7. **Iniciar sesión con un usuario del seed.** Estas credenciales son solo para desarrollo local, y todos los usuarios usan la contraseña `Demo1234!`:

| Usuario | Organización y rol |
|---|---|
| `owner@demo.local` | Demo: owner; Acme: member |
| `admin@demo.local` | Demo: admin |
| `ana@demo.local` | Demo: member |
| `viewer@demo.local` | Demo: viewer |
| `owner@acme.local` | Acme: owner |

Opcionalmente:
- `npm run seed:bulk` crea 1.000 tickets en `LOAD`.
- `npm run send:test-event -- <sentry|sns|logs|generic> <fixture>` envía un evento firmado.
- `npm run mcp:smoke -- --token <token> --revoked <token revocado>` prueba el servidor MCP de punta a punta.

## 3. Qué se verificó y cómo

Toda la evidencia de esta validación está en `evidence/final/`. La evidencia anterior por feature y por ronda de revisión está en `verification.md` y `evidence/feat-00x/`, `evidence/review-round{1,2}/`.

| # | Ítem | Resultado | Evidencia |
|---|---|---|---|
| 1 | `format:check`, `lint`, `typecheck`, `test` (19 archivos, 215 tests), `build` | Todos con salida 0 | `static-checks.txt` |
| 2 | `npx supabase db reset` y pgTAP (`npx supabase test db`) | Reset limpio con las 11 migraciones y el seed; 5 archivos, **153/153** tests PASS | `db-reset-pgtap.txt` |
| 3 | Aislamiento RLS por PostgREST | Un usuario solo de Demo ve 0 filas de Acme en tickets, proyectos, comentarios, error_groups, error_events, deliveries, adjuntos, actividad, etiquetas y miembros. Un PATCH a Acme cambia 0 filas y `anon` recibe 401 | `rls-isolation.txt` |
| 4 | Interfaz en Edge headless (playwright-core), sesión de `owner@demo.local` | **13/13 PASS**: login en ES; redirección de URL protegida y regreso tras el login; tablero con 4 columnas; lista con `type=bug&priority=high,highest` igual a SQL; detalle de OPS-7 con contexto de error y cabeceras enmascaradas; las 4 pestañas de configuración; cambio ES→EN que conserva la ruta, traduce la interfaz y persiste tras recargar (cookie y perfil); EN→ES | `ui-render.txt`, `ui/*.png`, `ui/results.json` |
| 4b | Tiempo real (AC 16) | Con el tablero OPS abierto, un ticket creado por webhook (OPS-21) y otro creado por MCP (OPS-22) aparecen sin recargar | `realtime.txt`, `ui/10-board-realtime-webhook-mcp.png` |
| 5 | Ingesta con fixtures firmados (DB reseteada antes) | Ver el detalle debajo de esta tabla | `ingestion.txt`, `ingestion.ps1` |
| 6 | MCP | `npm run mcp:smoke` completo: **todas las verificaciones PASS** ("MCP smoke passed", salida 0). Recorrido adicional: `tools/list` (11 herramientas), `create_ticket` (OPS-20, `source=mcp`), `search_tickets text="Final gate"`, `add_comment`, y `get_ticket` más `get_error_event` de los tickets ingeridos OPS-14 (Sentry), OPS-15 (alarma), OPS-17 (logs) y WEB-13 (genérico) | `mcp-smoke.txt` (tokens redactados), `mcp-walkthrough.txt` |
| 7 | Scripts de verificación | `check:no-admin-in-client` (60 archivos sin la clave ni el módulo admin), `check:i18n` (702 claves por idioma), `check:concurrency` (50 números únicos y consecutivos), `check:sam-yaml` (8 parámetros, 7 recursos, 2 outputs): todos con salida 0 | `checks.txt` |
| 7b | Secretos | Ningún `.env*` versionado salvo `.env.example`; 0 archivos de `node_modules/` o `.next/`; ningún JWT, `sb_secret_`, clave AWS ni token `mt_` en los archivos versionados | `secrets-scan.txt` |
| 9 | Procesos | El servidor de desarrollo se detuvo (0 procesos escuchando en el puerto 3000). Los contenedores de Supabase siguen corriendo | — |

Detalle del ítem 5 (ingesta):

| Fuente | Creación | Repeticiones (dedupe y límite de comentarios) | Reapertura de un ticket en `done` |
|---|---|---|---|
| Sentry `event_alert` (copia con issue nuevo 4699990002) | OPS-14 | Contador de 2 a 3 tras la reapertura y a 4 en otra repetición, sin un nuevo comentario de ocurrencias | `todo` con comentario `error_regressed` |
| Sentry `issue_created` | OPS-13 | — | — |
| SNS alarma `orders-latency-p99` | OPS-15 | Contador de 1 a 3 con un solo comentario `error_occurrences` (la segunda repetición queda limitada) | `todo` con contador 4 |
| CloudWatch Logs `node_multiline` | OPS-17 | Contador de 1 a 3 con 1 comentario | `todo` con contador 4 |
| Genérico `minimal` | WEB-13 | Contador de 1 a 3 con 1 comentario | `todo` con contador 4 |

En todas las fuentes, reenviar la misma entrega devuelve `duplicate` sin cambios. La `SubscriptionConfirmation` de SNS se guardó e hizo el GET al `SubscribeURL`; AWS respondió 400 al token falso del fixture, así que la entrega quedó `failed` con `subscribe_failed:400` y se puede reintentar. Es el comportamiento esperado en local.

Notas de la ejecución:
- El primer envío de la copia de `event_alert` devolvió `duplicate`, porque su `event_id` es el mismo del evento sembrado de OPS-7. OPS-14 se creó con el primer envío con `--new-event-id`.
- Un incidente de Docker Desktop interrumpió el ítem 5. Después de reiniciarlo, la base se reseteó y la ingesta se ejecutó completa desde cero.
- Mensajes de consola en el navegador durante el ítem 4:
  - diferencias de hidratación por `caret-color`, que Playwright inyecta al capturar pantallas;
  - el recurso 404 que ya se había registrado en FEAT-004 y FEAT-005;
  - una advertencia de React en modo desarrollo sobre una etiqueta `<script>` renderizada por un componente (probablemente el script de `next-themes`; no se confirmó).
  
  No hubo errores en el servidor.

## 4. Tabla de criterios de aceptación

Resumen: **55 PASS, 0 NOT EXECUTED, 0 FAIL.** Algunas filas tienen partes que no se ejecutaron o que se cumplieron con una alternativa; se detallan en la sección 5.

Referencias: `F/` significa `evidence/final/`. `V:FEAT-00x` es la sección de `verification.md`. `R1` y `R2` son las rondas de corrección 1 y 2 de `verification.md`. Las evidencias anteriores siguen siendo válidas porque, después de ellas, el código solo cambió en las correcciones de las rondas 1 y 2, que se volvieron a verificar en su momento. Además, los ítems 1 a 7 de esta validación se ejecutaron sobre el código final.

| AC | Descripción breve | Estado | Evidencia |
|---|---|---|---|
| 1 | Miembro de A ve 0 filas de B | PASS | `F/rls-isolation.txt`; pgTAP `002_two_org_isolation` (`F/db-reset-pgtap.txt`) |
| 2 | Cambiar de organización en la interfaz | PASS | V:FEAT-003 (capturas 05, 06) |
| 3 | El viewer no puede escribir (interfaz y RLS) | PASS | pgTAP `003_roles`; V:FEAT-003 (viewer en solo lectura, captura 14); V:FEAT-004 AC 17 y AC 20 (sin comentarios ni subida de archivos) |
| 4 | No se puede quitar ni degradar al último owner | PASS | V:FEAT-004 (captura 14); pgTAP `003_roles` y `005_review_fixes` |
| 5 | RLS habilitada en todas las tablas `public` | PASS | pgTAP `001_rls_enabled` |
| 6 | Registro, inicio y cierre de sesión | PASS | V:FEAT-003 (captura 10) |
| 7 | Magic link en Mailpit que inicia sesión | PASS | V:FEAT-003 (captura 13) |
| 8 | Una URL protegida redirige al login y vuelve tras iniciar sesión | PASS | `F/ui-render.txt` (verificación 2); V:FEAT-003 |
| 9 | Invitación válida, vencida y revocada | PASS | V:FEAT-003 (capturas 11, 12); V:FEAT-004 ORG-5 |
| 10 | Clave `OPS`/`ops` duplicada rechazada; misma clave en otra organización aceptada | PASS | V:FEAT-003 (captura 07) |
| 11 | 50 tickets concurrentes con números únicos | PASS | `F/checks.txt` (`check:concurrency`, números 1..50) |
| 12 | OPS-1 accesible por su URL con todos los campos | PASS | V:FEAT-003 (capturas 03, 04); `F/ui/04-detail-OPS-7-es.png` |
| 13 | Épica con hijos y reglas de padre | PASS | V:FEAT-003 (capturas 08, 09); pgTAP `004_ticket_invariants` |
| 14 | Una entrada de actividad por cambio (interfaz, MCP, ingesta) | PASS | V:FEAT-004 (captura 13); `F/mcp-smoke.txt` (actividad atribuida al token); pgTAP `004` |
| 15 | Arrastrar de `todo` a `in_progress` persiste | PASS | V:FEAT-004 (captura 01); R1 (movimiento normal tras la corrección) |
| 16 | Tiempo real entre navegadores, también con MCP y webhook | PASS | V:FEAT-004 (1.192 ms y 716 ms); `F/realtime.txt` (webhook OPS-21 y MCP OPS-22) |
| 17 | Arrastre rechazado: la tarjeta vuelve y aparece un toast | PASS | V:FEAT-004 (viewer, captura 03); R1 (fallo de red, `board-move-failure/`) |
| 18 | Filtros de la lista y búsqueda iguales a SQL, estado en la URL | PASS | V:FEAT-004 (captura 05, 12 combinaciones); `F/ui-render.txt` (lista con filtros desde la URL igual a SQL) |
| 19 | Panel de contexto del error completo | PASS | V:FEAT-004 (capturas 07, 08, 09); `F/ui/04-detail-OPS-7-es.png` |
| 20 | Comentarios propios, borrado por admin, `<script>` inerte | PASS | V:FEAT-004 (capturas 10, 10b) |
| 21 | Vista previa de imagen; otra organización no accede | PASS | R2 (adjuntos, descarga firmada); pgTAP `002` (`storage.objects`) |
| 22 | Archivo demasiado grande rechazado con error traducido | PASS | R2 (26 MB por la interfaz y directo a Storage) |
| 23 | Primera visita en español; cambio a inglés persistente | PASS | `F/ui-render.txt` (verificaciones 1 y 10–13); V:FEAT-003 |
| 24 | Sin textos literales fuera de los mensajes; mismas claves es/en | PASS | `F/checks.txt` (`check:i18n`); regla ESLint `i18next/no-literal-string` (`F/static-checks.txt`) |
| 25 | Valores neutros (`in_progress`, `high`, `bug`) | PASS | `F/ingestion.txt` (`status_key`), enums de la base de datos; `F/ui-render.txt` (filtros `type=bug&priority=high`) |
| 26 | El token se muestra una vez; en la base solo hay hash y prefijo | PASS | V:FEAT-005 (capturas 01, 02) |
| 27 | Un cliente MCP se conecta y lista las herramientas | PASS | `F/mcp-smoke.txt`; `F/mcp-walkthrough.txt` (11 herramientas); V:FEAT-005 (MCP Inspector CLI) |
| 28 | 401 sin token, con token erróneo o revocado; aislamiento entre organizaciones | PASS | `F/mcp-smoke.txt` (Authentication, Two-org isolation) |
| 29 | `create_ticket` con `source=mcp` y atribución; error al pasar a un estado inválido | PASS | `F/mcp-smoke.txt`; `F/mcp-walkthrough.txt` |
| 30 | `get_ticket` de un ticket de Sentry con todo el contexto | PASS | `F/mcp-smoke.txt` (Error context); `F/mcp-walkthrough.txt` (OPS-14) |
| 31 | Entradas inválidas devuelven errores de herramienta descriptivos | PASS | `F/mcp-smoke.txt` (Invalid inputs) |
| 32 | Firma mala o ausente: 401 y ningún ticket | PASS | V:FEAT-006 (las 4 fuentes); tests unitarios de HMAC, Sentry y SNS (`F/static-checks.txt`) |
| 33 | La misma entrega dos veces produce un solo efecto y un 2xx | PASS | `F/ingestion.txt` (`duplicate` en las 4 fuentes, sin cambios) |
| 34 | Primera ocurrencia crea un bug; 3 más dan contador 4 y como máximo 1 comentario | PASS | V:FEAT-006 (WEB-13 con 4 y 1 comentario; asignado por defecto); `F/ingestion.txt` (límite de comentarios en las 4 fuentes) |
| 35 | Ticket en `done` se reabre a `todo` con comentario de regresión | PASS | `F/ingestion.txt` (OPS-14, OPS-15, OPS-17, WEB-13) |
| 36 | Fallo de normalización: evento guardado como `failed` y reintento | PASS | V:FEAT-006 (`retry-fault.txt`, WEB-15) |
| 37 | Cambiar las reglas de prioridad afecta a los tickets nuevos | PASS | V:FEAT-006 (`priority-rules.txt`, WEB-16 y WEB-17) |
| 38 | `event_alert` de Sentry con contexto completo | PASS | V:FEAT-006 (OPS-16); `F/mcp-walkthrough.txt` (OPS-14: 4 frames, 3 breadcrumbs, 7 tags, request, user) |
| 39 | `issue.created` con enriquecimiento que falla igual crea el ticket | PASS | V:FEAT-006 (OPS-18); R1 (`sentry-ssrf-live.txt`) |
| 40 | `issue.resolved` comenta sin cambiar el estado | PASS | V:FEAT-006 (`sentry.txt`) |
| 41 | `installation` y recursos desconocidos dan 2xx y quedan `ignored` | PASS | V:FEAT-006 (`resource:installation`) |
| 42 | `SubscriptionConfirmation` hace GET; un host de certificado ajeno se rechaza sin fetch | PASS | `F/ingestion.txt` (GET real, AWS respondió 400); V:FEAT-006 (`SigningCertURL` malicioso dio 401); tests `cert-url.test.ts` y `verify.test.ts`. El GET se probó en vivo en lugar de con un mock (sección 5) |
| 43 | Alarma `ALARM` con todos los campos y URL de consola; `OK` comenta | PASS | V:FEAT-006 (`sns.txt`, `sns-db.txt`); `F/mcp-walkthrough.txt` (OPS-15 con URL de consola) |
| 44 | Tests de firma SNS v1, v2, mensaje alterado y host malo | PASS | `verify.test.ts` y `cert-url.test.ts` (`F/static-checks.txt`) |
| 45 | La Lambda decodifica gzip+base64, descarta mensajes de control y agrupa stacks | PASS | Tests de `aws/log-forwarder/src/*.test.ts` (`F/static-checks.txt`) |
| 46 | Huella estable ante UUIDs, números y fechas; distinta por tipo de error | PASS | `fingerprint.test.ts` (`F/static-checks.txt`) |
| 47 | Lote de logs firmado: un ticket por huella; timestamp viejo o HMAC malo rechazado | PASS | `F/ingestion.txt` (OPS-17 y su contador); V:FEAT-006 (OPS-19 a OPS-25, `--stale` y firma mala) |
| 48 | `sam validate` o, como alternativa, YAML válido y revisado; documentación de despliegue | PASS | `F/checks.txt` (`check:sam-yaml`); V:FEAT-006 (`cfn-lint` sin hallazgos); `aws/log-forwarder/README.es.md`. `sam` no se ejecutó (sección 5) |
| 49 | El ejemplo `curl` del README crea un ticket con huella calculada | PASS | V:FEAT-007 (`evidence/feat-007/readme-webhook-examples.txt`, WEB-20 y WEB-21) |
| 50 | `supabase start`, `db reset` y la app con `.env.local` | PASS | `F/db-reset-pgtap.txt`; reset repetido en esta validación; `F/ui-render.txt` (la app corre con `.env.local`) |
| 51 | Los usuarios demo inician sesión y ven el seed con errores de Sentry y CloudWatch | PASS | `F/ui-render.txt` y `F/ui/02-board-es.png` (OPS-7 Sentry y OPS-8 CloudWatch) |
| 52 | `lint`, `typecheck`, `test` y `build` pasan | PASS | `F/static-checks.txt` |
| 53 | Ningún secreto versionado; `.env.example` solo con valores de ejemplo | PASS | `F/secrets-scan.txt` |
| 54 | El bundle del cliente no importa el cliente service-role | PASS | `F/checks.txt` (`check:no-admin-in-client`) |
| 55 | Contenido del README | PASS | V:FEAT-007 (revisión de contenido sección por sección) |

## 5. Qué NO se ejecutó y por qué

- **`sam build`, `sam validate` y `sam deploy`:** el AWS SAM CLI no está instalado en esta máquina. Como permite el AC 48, se validó el YAML con `check:sam-yaml` y con `cfn-lint` 1.60.0 (instalado en un entorno temporal fuera del repo, sin hallazgos).
- **Firma RSA real de SNS en vivo:** los fixtures no pueden llevar una firma real de AWS, así que las pruebas en vivo usan `SNS_SIGNATURE_BYPASS=1`. Con el bypass se siguen validando el sobre, el host del certificado y el tópico. Las firmas v1 y v2, el mensaje alterado, el host malo y el certificado vencido están cubiertos por tests unitarios con certificados `selfsigned`.
- **Confirmación real de la suscripción SNS:** el GET al `SubscribeURL` sí sale, pero AWS rechaza el token falso del fixture (`subscribe_failed:400`). El AC 42 pide un GET simulado (mock) en los tests; no existe un test unitario que lo simule, pero el GET se comprobó en vivo contra AWS, que es una prueba más fuerte.
- **Enriquecimiento real con la API de Sentry:** no hay una cuenta de Sentry conectada. Se probaron el camino de fallo (`network`, `http_401` contra sentry.io con un token falso) y los bloqueos SSRF.
- **Clientes MCP de escritorio (Kiro, Claude Desktop, Cursor):** sus configuraciones están documentadas en el README pero no se probaron en vivo. El endpoint se verificó con el cliente del SDK oficial y con MCP Inspector CLI.
- **PERF-1 en esta validación:** no se repitió. Se midió en FEAT-004 sobre el build de producción: el tablero con 800 tarjetas tardó entre 527 y 641 ms y la lista entre 313 y 337 ms, ambos por debajo de 1,5 s.
- **Suite E2E completa:** está fuera de alcance según la sección 6 de los requisitos. Las verificaciones de interfaz se hicieron con scripts de Playwright fuera del repositorio; sus drivers se copiaron a `evidence/`.

## 6. NITs de la revisión diferidos

La ronda 3 de la revisión (`code-review.md`) fue APROBADA con 0 HIGH, 0 MEDIUM y 2 NIT. Los dos quedan pendientes. Para explotarlos, el emisor necesita el secreto de firma de la integración, y `rehype-sanitize` con `rel="noopener noreferrer nofollow"` limitan el efecto a un enlace de phishing.

1. **`\|` en un valor del payload rompe el bloque de código en línea** (`src/server/ingestion/describe.ts:25`). Una barra invertida antes de `|` convierte la barra en un separador real de la tabla GFM. El texto anterior se renderiza entonces como Markdown con autoenlaces. Solución propuesta: neutralizar las barras invertidas que preceden a `|` y agregar un caso `https://evil.example/a\|x` en `describe.test.ts`.
2. **`errorType` todavía genera autoenlaces** (`src/server/ingestion/describe.ts:73-74`). Sigue pasando por `cell()` en lugar de `payload()`, así que una URL en `errorType` se vuelve clicable. Solución propuesta: pasarlo por `payload()` igual que environment, release y service.

También quedaron como residuales de la ronda 1, documentados en `verification.md`:
- La protección contra DNS rebinding no fija la IP resuelta.
- Se mantiene el límite de 5.000 filas de `set_column_ranks`.

## 7. Limitaciones y trabajo futuro

- **Sprints y scrum:** backlog, story points y velocidad no están implementados.
- **Editor de workflow:** el esquema ya soporta estados por proyecto (`project_statuses`, `project_status_transitions`), pero no hay interfaz para editarlos. El MVP usa los cuatro estados fijos.
- **Reportes y dashboards:** no hay burndown ni métricas.
- **Notificaciones por correo, push o Slack**, @menciones y watchers: no implementadas. Las invitaciones se comparten con un enlace copiable.
- **Despliegue en Vercel y Supabase Cloud:** no se ejecutó. El README describe los pasos: `supabase db push`, las variables de entorno, y el cron diario en el plan Hobby o `*/10 * * * *` en Pro. Falta crear el proyecto real, configurar los dominios y las URLs de redirección de Auth, y probar el flujo en producción, donde `SNS_SIGNATURE_BYPASS` e `INGEST_FAULT_INJECTION` se ignoran.
- **Conectar Sentry y AWS reales:**
  - Sentry: crear la Internal Integration con la URL pública del webhook y su Client Secret, y opcionalmente un token de API para el enriquecimiento.
  - AWS: desplegar la Lambda con `sam deploy --guided` y guardar el secreto en Secrets Manager. Suscribir el tópico SNS de alarmas, que confirma solo, y validar con `aws cloudwatch set-alarm-state` y `put-log-events`.
- **Otros pendientes de la sección 6 de los requisitos:**
  - tokens con alcance limitado o de solo lectura;
  - rate limiting más allá de los límites de tamaño del cuerpo;
  - más fuentes de errores;
  - vínculos entre tickets y subtareas;
  - campos personalizados;
  - importación desde Jira o CSV;
  - SSO;
  - más idiomas.
