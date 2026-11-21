# Usuarios de prueba

> **Solo para desarrollo local.** Estos usuarios, contraseñas y secretos los crea `supabase/seed.sql` en la base de datos local. Son valores públicos y fijos: no los uses nunca en un entorno compartido ni en producción.

Para el uso de cada pantalla, consulta la [Guía de uso](GUIA_DE_USO.md). Para levantar el entorno, consulta la [puesta en marcha local del README](../README.md#puesta-en-marcha-local).

## Direcciones locales

| Servicio                                          | URL                           |
| ------------------------------------------------- | ----------------------------- |
| App                                               | http://localhost:3000         |
| Mailpit (correos de enlace mágico y recuperación) | http://127.0.0.1:54324        |
| Supabase Studio (base de datos)                   | http://127.0.0.1:54323        |
| Servidor MCP                                      | http://localhost:3000/api/mcp |

## Usuarios

Todos tienen la contraseña **`Demo1234!`**.

| Correo              | Nombre        | Organización y rol                            | Idioma  | Qué probar con este usuario                                          |
| ------------------- | ------------- | --------------------------------------------- | ------- | -------------------------------------------------------------------- |
| `owner@demo.local`  | Olga Owner    | **Propietario** de Demo y **Miembro** de Acme | Español | Cambio de organización, invitaciones, roles, transferir propiedad    |
| `admin@demo.local`  | Andrés Admin  | **Administrador** de Demo                     | Español | Proyectos, archivado, tokens de API, integraciones, eliminar tickets |
| `ana@demo.local`    | Ana Martínez  | **Miembro** de Demo                           | Español | Tickets, épicas, subtareas, tablero, comentarios y adjuntos          |
| `viewer@demo.local` | Víctor Viewer | **Lector** de Demo                            | Inglés  | Acceso de solo lectura                                               |
| `owner@acme.local`  | Alice Acme    | **Propietario** de Acme                       | Inglés  | Aislamiento: no debe ver nada de Demo                                |

**Aviso sobre `owner@demo.local`:** la app abre la última organización usada. Este usuario puede entrar directamente en **Acme**, donde solo es **Miembro**, y entonces no verá **Invitar** ni las opciones de administración. Cambia a **Demo** con el selector de organización (arriba a la izquierda) para tener permisos de propietario.

El inicio de sesión de los cinco usuarios se comprobó con éxito: [evidencia](../.agents/tasks/jira-clone/evidence/docs/login-results.json) ([script](../.agents/tasks/jira-clone/evidence/docs/login-check.mjs)).

## Datos de ejemplo

| Organización | URL                                    | Proyectos                                                            |
| ------------ | -------------------------------------- | -------------------------------------------------------------------- |
| Demo         | http://localhost:3000/es/demo/projects | `OPS` Operaciones, `WEB` Tienda web, `LOAD` Pruebas de carga (vacío) |
| Acme         | http://localhost:3000/en/acme/projects | `CORE` Core platform                                                 |

Tickets destacados:

- `OPS-7`: error creado por Sentry, con el panel **Contexto del error**.
- `OPS-8`: error creado por una alarma de CloudWatch.
- `OPS-10`: historia con las subtareas `OPS-13` (Hecho) y `OPS-14` (Por hacer).
- `WEB-1`: épica «Rediseño del checkout» con los hijos `WEB-2`, `WEB-3` y `WEB-4`.
- `CORE-1` a `CORE-5`: tickets de Acme.

Integraciones sembradas en Demo: Sentry «Producción» (→ OPS), «Alarmas AWS» (→ OPS), «Logs Lambda» (→ OPS) y «Webhook genérico» (→ WEB). Acme tiene un webhook genérico «Generic» (→ CORE). Los adjuntos no se pueden sembrar: súbelos desde un ticket.

Los datos que crees a mano (por ejemplo un proyecto `TES`) no forman parte del seed y desaparecen al reiniciar la base de datos.

## Escenarios de prueba

Marca cada casilla al comprobar el resultado esperado. Usa una ventana normal para un usuario y una de incógnito para otro cuando el escenario lo pida.

### 1. Propietario (`owner@demo.local`)

- [ ] **Cambiar de organización.**
  1. Inicia sesión en http://localhost:3000.
  2. Pulsa el nombre de la organización, arriba a la izquierda.
  3. **Esperado:** en **Tus organizaciones** aparecen Acme con el rol «Miembro» y Demo con el rol «Propietario».
  4. Elige **Demo**. **Esperado:** ves los proyectos `OPS`, `WEB` y `LOAD`. Elige **Acme**: ves solo `CORE`.
- [ ] **Invitar a una persona.**
  1. Con **Demo** seleccionada, ve a **Configuración → Miembros**.
  2. En **Invitaciones**, escribe un correo nuevo (por ejemplo `nueva@demo.local`), elige el rol **Miembro** y pulsa **Invitar**.
  3. **Esperado:** «Invitación creada. Copia el enlace para compartirlo.» y la invitación aparece con «Expira dentro de 1 semana».
  4. Pulsa **Copiar enlace**. **Esperado:** «Enlace copiado».
- [ ] **Aceptar la invitación en incógnito.**
  1. Abre una ventana de incógnito y pega el enlace.
  2. **Esperado:** «Te invitaron a unirte a Demo», el correo parcialmente oculto y «Rol: Miembro».
  3. Opción A, con contraseña: pulsa **Crear una cuenta**, regístrate con **el mismo correo** y pulsa **Crear cuenta**. En local la confirmación de correo está desactivada (`enable_confirmations = false` en `supabase/config.toml`), así que entras directamente.
  4. Opción B, con Mailpit: pulsa **Inicia sesión para aceptar**, elige **Enlace mágico**, escribe el correo invitado y pulsa **Enviarme un enlace**. Abre Mailpit en http://127.0.0.1:54324, abre el correo y pulsa el enlace.
  5. Pulsa **Aceptar invitación**. **Esperado:** «Te uniste a la organización» y Demo aparece en el selector con el rol Miembro.
  6. Prueba también con un correo distinto al invitado. **Esperado:** «Esta invitación es para otro correo. Inicia sesión con la cuenta invitada.»
- [ ] **Cambiar roles.**
  1. Vuelve a la ventana del propietario y recarga **Configuración → Miembros**.
  2. **Esperado:** la persona nueva aparece en la lista de miembros.
  3. Cámbiale el rol a **Lector** en su selector. **Esperado:** el selector muestra **Lector** y el rol se mantiene al recargar la página.
  4. **Esperado:** el propietario ve **Transferir propiedad** en cada miembro y **Salir** junto a su propio nombre.
- [ ] **Revocar una invitación.** Crea otra invitación y pulsa **Revocar**. **Esperado:** «Invitación revocada»; al abrir su enlace se ve «Esta invitación fue revocada.»

### 2. Administrador (`admin@demo.local`)

- [ ] **Crear un proyecto.**
  1. En **Proyectos**, pulsa **Nuevo proyecto**.
  2. Escribe **Nombre** «Pruebas QA» y **Clave** `QA`. Pulsa **Crear proyecto**.
  3. **Esperado:** «Proyecto QA creado» y la tarjeta nueva en **Proyectos**.
  4. Prueba la clave `OPS`. **Esperado:** «Ya existe un proyecto con esa clave en esta organización.»
- [ ] **Archivar un proyecto.**
  1. Abre `QA` → **Configuración** → **Archivar**.
  2. **Esperado:** «Proyecto archivado»; desaparece de **Proyectos** y reaparece al marcar **Mostrar archivados**, con la marca **Archivado**.
  3. **Esperado:** dentro del proyecto se ve «Este proyecto está archivado y es de solo lectura.» Pulsa **Desarchivar** para revertirlo.
- [ ] **Crear un token de API.**
  1. Ve a **Configuración → Tokens de API** y pulsa **Nuevo token**.
  2. Escribe un **Nombre**, elige una **Caducidad** y pulsa **Crear token**.
  3. **Esperado:** «Token «nombre» creado», el valor `mt_…` con **Copiar** y el aviso «No se volverá a mostrar». Cópialo para el escenario 7 y pulsa **Ya lo guardé**.
  4. **Esperado:** el token aparece como **Activo**, «sin uso todavía».
- [ ] **Crear una integración.**
  1. Ve a **Configuración → Integraciones** y pulsa **Nueva integración**.
  2. **Nombre** «Webhook QA», **Origen** **Webhook genérico**, **Proyecto destino** `OPS`. Pulsa **Crear integración**.
  3. **Esperado:** «Integración creada» y el cuadro «Secreto de firma de «Webhook QA»» con el aviso «No se volverá a mostrar». Pulsa **Ya lo guardé**.
  4. **Esperado:** en **Configurar** se ve la **URL de ingesta** y **Entregas recientes** vacía («Aún no se recibieron entregas.»).
- [ ] **Eliminar un ticket.** Abre un ticket de prueba y pulsa **Eliminar ticket** → **Eliminar definitivamente**. **Esperado:** «Ticket … eliminado».

### 3. Miembro (`ana@demo.local`)

- [ ] **Crear un ticket.** Pulsa **Nuevo ticket**, elige `OPS`, tipo **Tarea**, escribe un título y pulsa **Crear ticket**. **Esperado:** «Ticket OPS-… creado».
- [ ] **Crear una épica con hijos.**
  1. Crea un ticket de tipo **Épica** en `WEB`.
  2. Abre una tarea o historia de `WEB` y elige la épica nueva en el campo **Épica**.
  3. **Esperado:** en la épica, **Tickets de la épica** muestra el hijo y el progreso «0 de 1 hechos».
- [ ] **Crear una subtarea desde el detalle.**
  1. Abre `OPS-10` («Migrar cron jobs a colas»).
  2. **Esperado:** la sección **Subtareas** muestra `OPS-13` y `OPS-14` y «1 de 2 hechas».
  3. Pulsa **Agregar subtarea**, escribe un título y pulsa **Crear**. **Esperado:** «Subtarea OPS-… creada» y «1 de 3 hechas».
- [ ] **Crear una subtarea desde Nuevo ticket.**
  1. Pulsa **Nuevo ticket**, proyecto `OPS`, tipo **Subtarea**.
  2. **Esperado:** aparece **Ticket padre**. Al abrirlo solo se ofrecen errores, tareas e historias de `OPS` (ninguna épica).
  3. Intenta crear sin padre. **Esperado:** «Elige el ticket padre de la subtarea.» Elige `OPS-10` y pulsa **Crear ticket**.
  4. **Esperado:** la subtarea muestra la ruta Proyectos / Operaciones / OPS-10 / OPS-… arriba.
- [ ] **Tablero y subtareas.**
  1. Abre `OPS` → **Tablero**. **Esperado:** `OPS-13` y `OPS-14` no aparecen.
  2. Marca **Mostrar subtareas**. **Esperado:** aparecen con la clave `OPS-10` al lado y la URL incluye `?subtasks=1`.
- [ ] **Mover tarjetas en tiempo real.**
  1. Abre el mismo tablero en dos ventanas (por ejemplo, Ana y el administrador en incógnito).
  2. Arrastra una tarjeta de **Por hacer** a **En curso** en una ventana.
  3. **Esperado:** la otra ventana muestra el cambio sin recargar.
- [ ] **Cerrar un padre con subtareas abiertas.** Mueve `OPS-10` a **Hecho**. **Esperado:** el cambio se aplica y aparece el aviso «OPS-10 se cerró con N subtareas abiertas.»
- [ ] **Lista y filtros.** Abre **Lista**, escribe en **Buscar tickets…**, filtra por **Tipo → Subtarea** y luego **Asignados a mí**. **Esperado:** la tabla y la URL reflejan los filtros; **Limpiar filtros** los quita.
- [ ] **Comentar.** En un ticket, escribe un comentario con `**negrita**` y una lista, revisa **Vista previa** y pulsa **Comentar**. **Esperado:** el comentario se ve formateado; al editarlo aparece «(editado)».
- [ ] **Adjuntar.** Pulsa **Adjuntar archivo** y sube una imagen. **Esperado:** «Se adjuntó …» con vista previa, y el evento en **Historial**.
- [ ] **Sin permisos de administración.** **Esperado:** no ve **Nuevo proyecto** ni **Eliminar ticket**; en **Tokens de API** ve «Solo los administradores pueden ver y gestionar los tokens de API.»

### 4. Lector (`viewer@demo.local`)

La interfaz se abre en inglés. Puedes cambiarla con el botón de idioma (muestra `ES` o `EN`) de la barra superior.

- [ ] Abre `OPS` → **Tablero** y un ticket. **Esperado:** ve todo el contenido, pero no puede arrastrar tarjetas ni editar campos, y aparece «Tienes acceso de solo lectura en esta organización.» (en inglés, el texto equivalente).
- [ ] **Esperado:** no hay caja para comentar, ni **Adjuntar archivo**, ni **Nuevo ticket**.
- [ ] **Esperado:** en **Configuración → Miembros** no aparece la sección **Invitaciones**.

### 5. Aislamiento entre organizaciones (`owner@acme.local`)

- [ ] Inicia sesión. **Esperado:** el selector solo muestra **Acme**, y solo se ve el proyecto `CORE`.
- [ ] Escribe `OPS-7` en **Ir a ticket (OPS-12)**. **Esperado:** no se encuentra (Acme no tiene proyecto `OPS`).
- [ ] Abre http://localhost:3000/en/demo/projects. **Esperado:** página no encontrada o sin acceso; nunca datos de Demo.
- [ ] **Todos los tickets** solo lista tickets `CORE-…`.

### 6. Errores de integraciones: envío, deduplicación y reapertura

El script `npm run send:test-event` firma un fixture con los secretos del seed y lo envía al webhook local:

```
npm run send:test-event -- <sentry|sns|logs|generic> <fixture> [opciones]
```

| Opción               | Efecto                                                                             |
| -------------------- | ---------------------------------------------------------------------------------- |
| `--new-event-id`     | Cambia el id del evento: cuenta como una ocurrencia nueva del mismo error          |
| `--bad-signature`    | Envía una firma inválida (respuesta esperada: `401`)                               |
| `--stale`            | Firma con una marca de tiempo de hace 10 minutos (webhook genérico y Logs)         |
| `--integration <id>` | Usa otra integración en lugar de la del seed                                       |
| `--secret <s>`       | Usa otro secreto de firma (necesario con `--integration` de una integración nueva) |
| `--url <base>`       | Otra URL base (por defecto `http://localhost:3000`)                                |
| `--region <r>`       | Región para los lotes de CloudWatch Logs (por defecto `us-east-1`)                 |

Fixtures disponibles (carpeta `fixtures/`): `sentry`: `event_alert`, `issue_created`, `issue_resolved`, `issue_unresolved`, `installation`, `event_latest`. `generic`: `minimal`, `full`, `fault`. `logs`: `node_multiline`, `python_traceback`, `java_stack`, `json_structured`, `control_message`. `sns`: `alarm_notification_alarm`, `alarm_notification_ok`, `subscription_confirmation`, `plain_notification` (SNS exige arrancar el servidor con `SNS_SIGNATURE_BYPASS=1`).

Ejecuta los comandos en otra terminal, sin parar el servidor de desarrollo. Entra en la app como `admin@demo.local`.

- [ ] **Crear un ticket de error.**
  1. `npm run send:test-event -- generic minimal`
  2. **Esperado:** la consola muestra `-> 200` con `"status":"processed"`. En `WEB` aparece un ticket de tipo **Error** con origen **Webhook** y el título del mensaje.
- [ ] **Deduplicación.**
  1. Repite el mismo comando sin opciones. **Esperado:** `-> 200` con `"status":"duplicate"`: es la misma entrega y no cambia nada.
  2. Envía `npm run send:test-event -- generic minimal --new-event-id` dos veces.
  3. **Esperado:** no se crea un ticket nuevo. El mismo ticket suma ocurrencias (contador en la tarjeta y **Ocurrencias** en **Contexto del error**). Como máximo una vez por ventana de 60 minutos aparece un comentario «Se registraron … nuevas ocurrencias de este error (total: …).»
- [ ] **Reapertura.**
  1. Mueve ese ticket a **Hecho**.
  2. Envía `npm run send:test-event -- generic minimal --new-event-id`.
  3. **Esperado:** el ticket vuelve a un estado abierto, con el comentario «El error volvió a ocurrir (total: N) y el ticket se reabrió.» y la entrada correspondiente en **Historial**.
- [ ] **Sentry.** `npm run send:test-event -- sentry event_alert --new-event-id`. **Esperado:** suma una ocurrencia a `OPS-7` (el seed ya enlaza ese error). Abre `OPS-7` y revisa **Contexto del error**: **Traza**, **Migas de pan**, **Petición** y **Usuario**.
- [ ] **Firma inválida.** `npm run send:test-event -- generic minimal --bad-signature`. **Esperado:** `-> 401` y ningún cambio.
- [ ] **Registro de entregas.** En **Configuración → Integraciones → Webhook genérico → Configurar**, **Entregas recientes** muestra cada envío con su estado (**Procesada**, **Fallida**…).

### 7. Conectar un cliente MCP

- [ ] Crea un token como en el escenario 2.
- [ ] Configura el cliente (Kiro, Cursor o Claude Desktop) con la URL `http://localhost:3000/api/mcp` y la cabecera `Authorization: Bearer mt_…`. Los archivos de configuración de cada cliente están en la [Guía MCP del README](../README.md#guía-mcp-conectar-agentes-de-ia).
- [ ] Pide al agente «lista los proyectos». **Esperado:** devuelve `OPS`, `WEB` y `LOAD` (y los que hayas creado en Demo), nunca `CORE`.
- [ ] Pide crear una subtarea de `OPS-10`. **Esperado:** el ticket aparece en la app con **Origen** **Agente (MCP)** e **Informador** «Agente: nombre-del-token».
- [ ] En **Tokens de API**, **Esperado:** el token muestra «usado …». Pulsa **Revocar**. **Esperado:** la siguiente petición del agente falla con `401`.
- [ ] Prueba automática opcional: `npm run mcp:smoke -- --token <token> --revoked <token-revocado>`.

## Reiniciar los datos

Para volver al estado inicial del seed:

```
npx supabase db reset
```

(equivale a `npm run db:reset`). El comando borra la base local y vuelve a aplicar las migraciones y `supabase/seed.sql`. **Se pierden todos los datos creados a mano**: proyectos como `TES`, tickets, usuarios invitados, tokens, integraciones nuevas y adjuntos. Después del reinicio, cierra sesión y vuelve a entrar.
