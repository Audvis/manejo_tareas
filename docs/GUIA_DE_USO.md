# Guía de uso de Manejo de Tareas

Manual para las personas que usan la aplicación día a día: gestión de proyectos, tickets, subtareas, tablero e integraciones. No hace falta saber programar. Para instalar y levantar la app, consulta el [README](../README.md). Para probarla con los usuarios de ejemplo, consulta [Usuarios de prueba](USUARIOS_DE_PRUEBA.md).

Los textos entre comillas o en **negrita** son las etiquetas exactas que verás en la interfaz en español.

## Contenido

1. [Conceptos básicos](#1-conceptos-básicos)
2. [Iniciar sesión, registrarse y recuperar la contraseña](#2-iniciar-sesión-registrarse-y-recuperar-la-contraseña)
3. [Organizaciones y selector de organización](#3-organizaciones-y-selector-de-organización)
4. [Roles y permisos](#4-roles-y-permisos)
5. [Miembros e invitaciones](#5-miembros-e-invitaciones)
6. [Proyectos](#6-proyectos)
7. [Tickets: tipos y creación](#7-tickets-tipos-y-creación)
8. [Épicas y sus tickets](#8-épicas-y-sus-tickets)
9. [Subtareas](#9-subtareas)
10. [Tablero Kanban](#10-tablero-kanban)
11. [Lista, filtros y búsqueda](#11-lista-filtros-y-búsqueda)
12. [Detalle del ticket: comentarios, adjuntos e historial](#12-detalle-del-ticket-comentarios-adjuntos-e-historial)
    - [Notificaciones, menciones y seguir tickets](#notificaciones-menciones-y-seguir-tickets)
13. [Idioma y tema](#13-idioma-y-tema)
14. [Tokens de API y agentes de IA (MCP)](#14-tokens-de-api-y-agentes-de-ia-mcp)
15. [Integraciones de errores](#15-integraciones-de-errores)
16. [Preguntas frecuentes](#16-preguntas-frecuentes)

## 1. Conceptos básicos

- **Organización**: el espacio de trabajo de una empresa o equipo. Contiene proyectos, miembros, tokens e integraciones. Los datos de una organización no son visibles desde otra.
- **Proyecto**: agrupa tickets. Cada proyecto tiene una **clave** corta (por ejemplo `OPS`) que forma la clave de sus tickets: `OPS-1`, `OPS-2`…
- **Ticket**: una unidad de trabajo. Puede ser un error, una tarea, una historia, una épica o una subtarea.
- **Estado**: cada proyecto tiene cuatro columnas: **Por hacer**, **En curso**, **En revisión** y **Hecho**.

En la barra superior están el selector de organización, el cuadro **Ir a ticket (OPS-12)** para saltar a un ticket por su clave, el botón de idioma, el botón de tema y el **Menú de usuario** (con **Mi cuenta** y **Cerrar sesión**). En el menú lateral están **Proyectos**, **Todos los tickets**, **Configuración** y la lista de proyectos.

## 2. Iniciar sesión, registrarse y recuperar la contraseña

![Pantalla de inicio de sesión](screenshots/01-login.png)

### Con contraseña

1. Abre la app. Verás **Inicia sesión**.
2. En la pestaña **Contraseña**, escribe tu **Correo electrónico** y tu **Contraseña**.
3. Pulsa **Iniciar sesión**.

### Con enlace mágico (sin contraseña)

1. En **Inicia sesión**, elige la pestaña **Enlace mágico**.
2. Escribe tu correo y pulsa **Enviarme un enlace**.
3. Abre el correo y pulsa el enlace. Entrarás directamente. El enlace es de un solo uso.

En una instalación local, los correos no salen a Internet: llegan a Mailpit, en http://127.0.0.1:54324.

### Crear una cuenta

1. En **Inicia sesión**, pulsa **Regístrate**.
2. Completa **Nombre**, **Correo electrónico** y **Contraseña** (mínimo 8 caracteres).
3. Pulsa **Crear cuenta**. Si la instalación exige confirmar el correo, verás «Te enviamos un correo para confirmar tu cuenta.» y deberás pulsar el enlace del correo.

### Recuperar la contraseña

1. En **Inicia sesión**, pulsa **¿Olvidaste tu contraseña?**.
2. Escribe tu correo y pulsa **Enviar enlace**.
3. Abre el correo, pulsa el enlace y escribe la **Nueva contraseña** dos veces.
4. Pulsa **Guardar contraseña**.

### Mi cuenta

En el **Menú de usuario → Mi cuenta** puedes cambiar tu **Nombre visible**, la **URL del avatar** y el **Idioma** de la interfaz.

## 3. Organizaciones y selector de organización

Una persona puede pertenecer a varias organizaciones, con un rol distinto en cada una. La app abre la última organización que usaste.

![Selector de organizaciones con Acme y Demo](screenshots/20-selector-organizaciones.png)

Para cambiar de organización:

1. Pulsa el nombre de la organización actual, arriba a la izquierda (**Cambiar de organización**).
2. En **Tus organizaciones** verás cada organización con tu rol en ella (por ejemplo Acme con el rol «Miembro» y Demo con el rol «Propietario»).
3. Elige la organización. Proyectos, tickets, miembros y configuración pasan a ser los de esa organización.

**Importante:** tus permisos dependen del rol que tienes en la organización **seleccionada**. Si eres propietario de Demo pero estás viendo Acme, donde eres miembro, no verás las opciones de administración.

### Crear una organización

Si la instalación lo permite, el selector muestra **Crear organización**. Escribe el **Nombre de la organización** y el **Identificador en la URL**, y pulsa **Crear organización**. Quien la crea queda como propietario.

La persona que administra la instalación decide si se pueden crear organizaciones con el ajuste `ORG_CREATION_ENABLED`. Si está desactivado, una cuenta nueva sin organización ve «La creación de organizaciones está desactivada» y debe pedir una invitación a un administrador.

## 4. Roles y permisos

| Rol en la interfaz | Rol interno | Resumen                                                                 |
| ------------------ | ----------- | ----------------------------------------------------------------------- |
| **Propietario**    | owner       | Control total, incluido eliminar la organización y transferir propiedad |
| **Administrador**  | admin       | Gestiona miembros, invitaciones, proyectos, tokens e integraciones      |
| **Miembro**        | member      | Trabaja con tickets: crea, edita, mueve, comenta y adjunta              |
| **Lector**         | viewer      | Solo lectura                                                            |

### Matriz de permisos

| Acción                                                        | Propietario | Administrador | Miembro | Lector |
| ------------------------------------------------------------- | :---------: | :-----------: | :-----: | :----: |
| Ver proyectos, tickets, comentarios, adjuntos e historial     |     Sí      |      Sí       |   Sí    |   Sí   |
| Crear y editar tickets, épicas y subtareas                    |     Sí      |      Sí       |   Sí    |   No   |
| Mover tickets en el tablero                                   |     Sí      |      Sí       |   Sí    |   No   |
| Comentar y adjuntar archivos                                  |     Sí      |      Sí       |   Sí    |   No   |
| Editar sus propios comentarios                                |     Sí      |      Sí       |   Sí    |   No   |
| Borrar comentarios y adjuntos propios                         |     Sí      |      Sí       |   Sí    |   No   |
| Borrar comentarios y adjuntos de otras personas               |     Sí      |      Sí       |   No    |   No   |
| Crear etiquetas                                               |     Sí      |      Sí       |   Sí    |   No   |
| **Eliminar ticket**                                           |     Sí      |      Sí       |   No    |   No   |
| Crear, configurar y archivar proyectos                        |     Sí      |      Sí       |   No    |   No   |
| Invitar personas y revocar invitaciones                       |     Sí      |      Sí       |   No    |   No   |
| Cambiar roles y quitar miembros (excepto al propietario)      |     Sí      |      Sí       |   No    |   No   |
| Invitar o asignar el rol Propietario                          |     No¹     |      No       |   No    |   No   |
| **Transferir propiedad**                                      |     Sí      |      No       |   No    |   No   |
| Editar los datos de la organización (Configuración → General) |     Sí      |      Sí       |   No    |   No   |
| Eliminar la organización                                      |     Sí      |      No       |   No    |   No   |
| Gestionar **Tokens de API**                                   |     Sí      |      Sí       |   No    |   No   |
| Crear y configurar **Integraciones**                          |     Sí      |      Sí       |   No    |   No   |
| **Salir** de la organización                                  |     Sí²     |      Sí       |   Sí    |   Sí   |

¹ Una invitación nunca da el rol Propietario. Para pasar la propiedad se usa **Transferir propiedad**.
² La organización siempre debe conservar al menos un propietario.

En un proyecto archivado nadie puede crear ni editar tickets, ni comentar o adjuntar: queda en solo lectura para todos los roles.

## 5. Miembros e invitaciones

Disponible para administradores y propietarios de la organización seleccionada.

![Configuración → Miembros con la sección Invitaciones](screenshots/16-invitaciones.png)

### Invitar a una persona

1. Ve a **Configuración → Miembros**.
2. En **Invitaciones**, escribe el **Correo electrónico** de la persona y elige el **Rol** (Lector, Miembro o Administrador).
3. Pulsa **Invitar**. Verás «Invitación creada. Copia el enlace para compartirlo.»
4. Pulsa **Copiar enlace** y envíale el enlace por el canal que prefieras (chat, correo…). La app no envía la invitación por correo.

La invitación caduca a los **7 días** («Expira dentro de 1 semana»). Puedes cancelarla antes con **Revocar**.

### Aceptar una invitación

![Pantalla para aceptar una invitación](screenshots/17-aceptar-invitacion.png)

1. La persona invitada abre el enlace. Verá «Te invitaron a unirte a …», el correo invitado (parcialmente oculto) y el rol.
2. Si no tiene sesión, pulsa **Inicia sesión para aceptar** o **Crear una cuenta**. Debe usar **el mismo correo** al que se envió la invitación. Con otro correo verá «Esta invitación es para otro correo. Inicia sesión con la cuenta invitada.»
3. Pulsa **Aceptar invitación**. Verá «Te uniste a la organización» y la organización aparecerá en su selector.

### Cambiar roles, quitar miembros y transferir la propiedad

En **Configuración → Miembros** cada persona tiene un selector de rol y los botones **Transferir propiedad** y **Quitar**. Junto a tu propio nombre aparece **Tú** y el botón **Salir**.

- **Cambiar el rol**: elige el nuevo rol en el selector. El cambio se guarda al momento.
- **Quitar**: la persona pierde el acceso y sus tickets asignados quedan sin responsable.
- **Transferir propiedad** (solo el propietario): la otra persona pasa a ser propietaria y tú quedas como administrador.

## 6. Proyectos

![Lista de proyectos](screenshots/02-proyectos.png)

La página **Proyectos** muestra una tarjeta por proyecto con su clave, su descripción, el número de tickets abiertos y los **Actualizados recientemente**. El enlace **Ver todos** abre la lista completa de tickets de ese proyecto.

### Crear un proyecto (administradores)

1. En **Proyectos**, pulsa **Nuevo proyecto**.
2. Escribe el **Nombre** y la **Clave**: de 2 a 10 caracteres, letras mayúsculas y números, empezando por una letra (por ejemplo `OPS`, `WEB2`).
3. Opcionalmente, añade una **Descripción**.
4. Pulsa **Crear proyecto**.

La clave no se puede cambiar después, porque forma parte de la clave de cada ticket.

### Configurar y archivar un proyecto (administradores)

1. Abre el proyecto y entra en la pestaña **Configuración** (o pulsa el engranaje de su tarjeta).
2. Puedes cambiar **Nombre**, **Descripción** y **Responsable por defecto** (se asigna a los tickets nuevos sin responsable).
3. En **Archivar proyecto**, pulsa **Archivar**. El proyecto queda en solo lectura y desaparece de la lista.
4. Para verlo de nuevo, marca **Mostrar archivados** en **Proyectos**. Para reactivarlo, entra en su configuración y pulsa **Desarchivar**.

### Personalizar los estados (administradores)

Los estados son las columnas del tablero. Cada proyecto empieza con **Por hacer**, **En curso**, **En revisión** y **Hecho**, y puedes cambiarlos en la tarjeta **Estados** de la pestaña **Configuración**:

- **Agregar:** escribe el nombre, elige la **Categoría** y pulsa **Agregar estado**. La categoría indica si un ticket está pendiente, en curso o terminado; los tickets en estados de la categoría **Terminado** cuentan como cerrados.
- **Ordenar:** usa las flechas de cada fila. El orden es el de las columnas del tablero.
- **Editar:** en el menú **⋯** de la fila, **Editar** cambia el nombre o la categoría. Si cambias la categoría, los tickets del estado pasan a la nueva.
- **Estado inicial:** **Usar como estado inicial** hace que los tickets nuevos (y los errores que reaparecen) empiecen en ese estado.
- **Eliminar:** **Eliminar** pide a qué estado mover sus tickets; el cambio queda en el historial de cada ticket. El estado inicial no se puede eliminar: elige antes otro.

Un proyecto puede tener hasta 20 estados. Los miembros y lectores ven la lista, pero no pueden cambiarla.

## 7. Tickets: tipos y creación

| Tipo         | Para qué se usa                                                          |
| ------------ | ------------------------------------------------------------------------ |
| **Error**    | Un fallo (bug). Los errores que llegan de integraciones son de este tipo |
| **Tarea**    | Trabajo concreto                                                         |
| **Historia** | Una funcionalidad vista desde el usuario                                 |
| **Épica**    | Un objetivo grande que agrupa errores, tareas e historias                |
| **Subtarea** | Un paso dentro de un error, una tarea o una historia                     |

Cada ticket tiene **Título**, **Descripción** (en Markdown), **Tipo**, **Prioridad** (Mínima, Baja, Media, Alta, Máxima), **Estado**, **Responsable**, **Etiquetas**, **Fecha límite** y, según el tipo, **Épica** o **Ticket padre**.

### Crear un ticket

1. Pulsa **Nuevo ticket** (en **Proyectos** o dentro de un proyecto).
2. Elige el **Proyecto** y el **Tipo**.
3. Escribe el **Título** y, si quieres, la **Descripción**. Pulsa **Vista previa** para ver el Markdown formateado.
4. Ajusta **Prioridad**, **Responsable**, **Fecha límite**, **Etiquetas** y **Épica**.
5. Pulsa **Crear ticket**. Verás «Ticket OPS-… creado».

Para abrir un ticket conocido, escribe su clave en **Ir a ticket (OPS-12)** y pulsa Intro.

## 8. Épicas y sus tickets

Una épica agrupa errores, tareas e historias del **mismo proyecto**. Una épica no puede pertenecer a otra épica.

1. Crea un ticket de tipo **Épica**.
2. En cada error, tarea o historia que forme parte de ella, elige la épica en el campo **Épica** (buscador **Buscar épica…**). También puedes elegirla al crear el ticket.
3. Abre la épica: la sección **Tickets de la épica** muestra los tickets hijos y el progreso («2 de 3 hechos»).

Para quitar un ticket de la épica, elige **Sin épica**. Una épica con tickets hijos no puede cambiar de tipo.

## 9. Subtareas

Una subtarea divide un error, una tarea o una historia en pasos. Es un ticket completo, con su propia clave, estado, responsable, prioridad, fecha, etiquetas, comentarios, adjuntos e historial.

Reglas:

- El **ticket padre** es obligatorio y debe ser un **error, una tarea o una historia del mismo proyecto**. Una épica no puede tener subtareas directas, y una subtarea no puede tener subtareas.
- Una subtarea no puede cambiar de tipo, y ningún ticket existente se puede convertir en subtarea.
- Un ticket con subtareas no puede convertirse en épica.

### Crear una subtarea desde el ticket padre

![Detalle de un ticket con subtareas y progreso](screenshots/12-detalle-subtareas-progreso.png)

1. Abre el error, la tarea o la historia.
2. En la sección **Subtareas**, pulsa **Agregar subtarea**.
3. Escribe el **Título de la subtarea** y, si quieres, elige un responsable.
4. Pulsa **Crear**. Verás «Subtarea OPS-… creada» y la subtarea aparecerá en la lista.

La sección muestra una barra de progreso y el texto «1 de 3 hechas». Si el ticket no tiene subtareas, verás «Este ticket aún no tiene subtareas.»

### Crear una subtarea desde Nuevo ticket

![Nuevo ticket con el tipo Subtarea y el campo Ticket padre](screenshots/13-nuevo-ticket-ticket-padre.png)

1. Pulsa **Nuevo ticket** y elige el **Proyecto**.
2. En **Tipo**, elige **Subtarea**. Aparece el campo **Ticket padre**.
3. Pulsa **Elige el ticket padre** y busca en **Buscar error, tarea o historia…**. Solo aparecen errores, tareas e historias del proyecto elegido.
4. Completa el título y pulsa **Crear ticket**. Si no eliges el padre, verás «Elige el ticket padre de la subtarea.»

### Ver a qué pertenece una subtarea

![Subtarea con la ruta a su padre y a la épica](screenshots/14-subtarea-ruta-al-padre.png)

En la parte superior del detalle de una subtarea aparece la ruta completa: proyecto, épica (si la hay), ticket padre y la subtarea. En **Detalles**, el campo **Ticket padre** muestra el padre y permite cambiarlo por otro error, tarea o historia del mismo proyecto.

### Cerrar un ticket con subtareas abiertas

![Aviso al cerrar un ticket con subtareas abiertas](screenshots/15-aviso-cerrar-con-subtareas.png)

Puedes mover el ticket padre a **Hecho** aunque tenga subtareas abiertas. La app no lo impide, pero muestra un aviso como «OPS-10 se cerró con 2 subtareas abiertas.» Las subtareas no se cierran solas.

### Eliminar un ticket con subtareas

Al pulsar **Eliminar ticket** en un ticket con subtareas, la confirmación avisa: «Se eliminarán sus subtareas, comentarios, adjuntos y vínculos con errores.» Al confirmar con **Eliminar definitivamente**, se borran el ticket y todas sus subtareas. No se puede deshacer.

### Subtareas en el tablero y en la lista

Las subtareas están **ocultas por defecto** en el tablero y en la lista, para que las columnas muestren solo el trabajo principal. Para verlas:

1. Marca la casilla **Mostrar subtareas** (junto a **Nuevo ticket** en el tablero, o en la barra de filtros de la lista).
2. Cada subtarea aparece con un icono de flecha y la clave de su padre al lado (por ejemplo `OPS-14  OPS-10`).

![Tablero con Mostrar subtareas activado](screenshots/11-tablero-mostrar-subtareas.png)

La casilla se guarda en la dirección de la página (`?subtasks=1`), así que puedes compartir el enlace con la vista activada. En la lista, filtrar por **Tipo → Subtarea** también las muestra.

## 10. Tablero Kanban

![Tablero del proyecto Operaciones](screenshots/03-tablero.png)

1. En el menú lateral, pulsa un proyecto. Se abre la pestaña **Tablero**.
2. Cada columna es un estado: **Por hacer**, **En curso**, **En revisión** y **Hecho**, con el número de tickets.
3. **Arrastra** una tarjeta a otra columna o a otra posición para cambiar su estado u orden.
4. También puedes usar el menú **…** de la tarjeta → **Mover a**, o el teclado: enfoca la tarjeta, pulsa Espacio, muévela con las flechas y suelta con Espacio o Intro. Escape cancela.
5. Pulsa una tarjeta (o **Abrir** en su menú) para ver el detalle en un panel lateral. **Abrir en página completa** lo abre en su propia página.

Los cambios se ven **en tiempo real**: si otra persona mueve o edita un ticket, tu tablero se actualiza sin recargar. Si un movimiento falla, la tarjeta vuelve a su sitio y verás «No se pudo mover el ticket. Revisa tu conexión y vuelve a intentarlo.»

Las tarjetas muestran la clave, el tipo, la prioridad, las etiquetas, el responsable y, en los errores de integraciones, el número de ocurrencias.

## 11. Lista, filtros y búsqueda

![Vista de lista con filtros](screenshots/04-lista.png)

- **Lista** (pestaña dentro de un proyecto): tickets del proyecto en una tabla con **Clave**, **Título**, **Estado**, **Prioridad**, **Responsable** y **Actualizado**.
- **Todos los tickets** (menú lateral): tickets de todos los proyectos de la organización.

Para encontrar tickets:

1. Escribe en **Buscar tickets…** para buscar por texto.
2. Usa los filtros **Estado**, **Responsable**, **Prioridad**, **Tipo**, **Etiqueta** y **Origen**, o el atajo **Asignados a mí**.
3. Elige el orden en **Ordenar por** (Actualización, Creación, Prioridad, Fecha límite) y el sentido ascendente o descendente.
4. **Limpiar filtros** vuelve a la vista inicial.

Los filtros se guardan en la dirección de la página: puedes guardar el enlace o compartirlo. Usa **Anterior** y **Siguiente** para pasar de página. Si no hay resultados verás «No hay tickets que coincidan.»

## 12. Detalle del ticket: comentarios, adjuntos e historial

![Detalle de un ticket](screenshots/10-ticket-en.png)

_La captura muestra la interfaz en inglés; en español las secciones son las mismas._

- **Título** y **Descripción**: pulsa el lápiz o **Editar descripción** para cambiarlos.
- **Detalles** (panel derecho): **Estado**, **Tipo**, **Prioridad**, **Responsable**, **Épica** o **Ticket padre**, **Fecha límite** y **Etiquetas**. Cada cambio se guarda al momento. Debajo aparecen **Informador**, **Origen**, **Creado** y **Actualizado**.
- **Etiquetas**: escribe en **Buscar o crear etiqueta…**; si no existe, pulsa **Crear «nombre»**.

### Comentarios

1. En la pestaña **Comentarios**, escribe en **Escribe un comentario…**. Admite Markdown: **negrita**, listas, tablas y `código`.
2. Pulsa **Vista previa** para revisarlo y **Comentar** para publicarlo.
3. Puedes editar o eliminar tus comentarios desde su menú (**Editar comentario**, **Eliminar comentario**). Los editados muestran «(editado)».

### Adjuntos

1. En **Adjuntos**, pulsa **Adjuntar archivo** y elige el archivo.
2. El tamaño máximo por archivo lo fija la instalación (25 MB por defecto).
3. Las imágenes muestran vista previa. Cada adjunto se puede descargar o quitar.

### Historial

La pestaña **Historial** registra cada cambio: quién creó el ticket, cambios de estado, prioridad, responsable, fecha, épica, etiquetas, comentarios y adjuntos. Los cambios hechos por agentes de IA o integraciones aparecen con su nombre (por ejemplo «Agente: …»).

### Notificaciones, menciones y seguir tickets

La **campana** de la barra superior muestra cuántos avisos tienes sin leer en la organización actual, y se actualiza sola. Ábrela para ver los últimos avisos; al pulsar uno vas al ticket y queda leído. **Marcar todas como leídas** las deja todas leídas.

Recibes un aviso cuando:

- te **asignan** un ticket;
- alguien te **menciona** en un comentario o en la descripción de un ticket;
- hay un **comentario** o un **cambio de estado** en un ticket que **sigues**;
- una integración **crea un ticket por un error nuevo** (al responsable o, si no tiene, a los administradores) o **reabre** uno cerrado porque el error volvió a ocurrir (a quienes lo siguen).

Nunca recibes avisos de lo que haces tú.

**Mencionar a alguien:** en un comentario o una descripción, escribe `@` y las primeras letras de su nombre, y elige a la persona en la lista (con las flechas y **Enter**, o con el ratón). En el texto queda como `[@Nombre](#mention-…)` y al publicarlo se ve como una etiqueta con su nombre. Solo se puede mencionar a miembros de la organización.

**Seguir un ticket:** sigues automáticamente los tickets que creas, los que te asignan y los que comentas. En el detalle de cualquier ticket, el botón **Seguir** / **Dejar de seguir** (arriba del panel de detalles) lo cambia, y al lado se ve cuántas personas lo siguen.

## 13. Idioma y tema

- **Idioma**: pulsa el botón de idioma (muestra `ES` o `EN`) de la barra superior (**Cambiar idioma**) y elige **Español** o **English**. También puedes fijarlo en **Mi cuenta → Idioma**; con sesión iniciada, la app usa el idioma de tu perfil.
- **Tema**: pulsa el icono de sol o luna (**Cambiar tema**) y elige **Claro**, **Oscuro** o **Sistema**.

![Proyectos en tema oscuro](screenshots/19-proyectos-tema-oscuro.png)

_En esta captura aparece un proyecto `TES` creado a mano durante las pruebas; no forma parte de los datos de ejemplo._

## 14. Tokens de API y agentes de IA (MCP)

Los agentes de IA (Kiro, Claude, Cursor…) pueden buscar, crear, mover, asignar y comentar tickets a través del servidor MCP de la app. Cada agente usa un token de la organización y actúa con permisos de **Miembro**.

### Crear un token (administradores)

1. Ve a **Configuración → Tokens de API** y pulsa **Nuevo token**.
2. Escribe un **Nombre** que identifique al agente (por ejemplo «Agente de soporte») y elige la **Caducidad**.
3. Pulsa **Crear token**.
4. Copia el token con **Copiar**. Aparece **una sola vez**: «No se volverá a mostrar». Pulsa **Ya lo guardé** para cerrar.

![Token recién creado (valor oculto en la captura)](screenshots/18-token-creado.png)

El cuadro muestra el endpoint (`http://localhost:3000/api/mcp` en local) y la cabecera `Authorization: Bearer mt_…` que debes configurar en el cliente MCP. Los pasos para cada cliente están en la [Guía MCP del README](../README.md#guía-mcp-conectar-agentes-de-ia).

![Tokens de API y datos de conexión MCP](screenshots/07-tokens-mcp.png)

- **Renombrar**: cambia el nombre del token.
- **Revocar**: el agente pierde el acceso en su próxima petición. No se puede deshacer.

Lo que hace un agente queda en el historial del ticket a nombre del token, con origen **Agente (MCP)**.

## 15. Integraciones de errores

Las integraciones convierten errores de **Sentry**, **CloudWatch Alarms (SNS)**, **CloudWatch Logs** y un **Webhook genérico** en tickets de tipo **Error**, sin duplicados.

![Lista de integraciones](screenshots/08-integraciones.png)

### Crear una integración (administradores)

1. Ve a **Configuración → Integraciones** y pulsa **Nueva integración**.
2. Escribe el **Nombre**, elige el **Origen** y el **Proyecto destino**. Opcionalmente, la **Prioridad por defecto** y el **Responsable por defecto**.
3. Pulsa **Crear integración**.
4. Si el origen usa secreto de firma (CloudWatch Logs y webhook genérico), la app lo muestra **una sola vez**. Guárdalo y pulsa **Ya lo guardé**.
5. Copia la **URL de ingesta** y configúrala en el sistema de origen siguiendo las instrucciones de la pantalla. Los detalles técnicos están en el [README](../README.md#guía-sentry).

![Configuración de una integración con su registro de entregas](screenshots/09-integracion-detalle.png)

Dentro de la integración (**Configurar**) puedes:

- Activarla o desactivarla con **Integración activa**.
- Definir **Reglas de prioridad** por nivel y entorno, **Entornos ignorados** y **Etiquetas de los tickets**.
- Cambiar los **Secretos** o pulsar **Rotar secreto**.
- Revisar las **Entregas recientes** (Procesada, Ignorada, Fallida…) y pulsar **Reintentar** en las fallidas.

### Cómo se comportan los tickets de error

- **Sin duplicados**: si el mismo error vuelve a llegar, no se crea un ticket nuevo. Se suma una ocurrencia al ticket existente y, como máximo una vez por **Ventana de comentarios**, se añade un comentario automático como «Se registraron 3 nuevas ocurrencias de este error (total: 5).»
- **Reapertura**: si el ticket está en **Hecho** y el error vuelve a ocurrir, el ticket se reabre y aparece el comentario «El error volvió a ocurrir (total: N) y el ticket se reabrió.»
- **Señales del origen**: si en Sentry se resuelve, reabre, asigna o ignora el problema, el ticket recibe un comentario automático (por ejemplo «Marcado como resuelto en Sentry.»).
- El **Origen** del ticket indica de dónde vino (Sentry, Alarma de CloudWatch, CloudWatch Logs, Webhook) y se puede usar como filtro en la lista.

### Panel Contexto del error

![Panel de contexto de un error de Sentry](screenshots/05-contexto-error-sentry.png)

Los tickets creados por una integración muestran el panel **Contexto del error** con:

- **Ocurrencias**, **Primera vez** y **Última vez**, y un selector de **Ocurrencia** para ver eventos anteriores.
- Entorno, versión, servidor y un enlace **Abrir en Sentry** (o en el origen correspondiente).
- Secciones **Traza** (con **Solo código de la app** o **Mostrar todos los marcos**), **Migas de pan**, **Etiquetas**, **Petición**, **Usuario**, **Contextos** y **Datos adicionales**.
- **Mostrar payload original**: el mensaje tal como llegó. Puede contener datos personales; compártelo solo con quien lo necesite.

Las alarmas de CloudWatch muestran la métrica, el umbral y el motivo de la alarma:

![Ticket creado por una alarma de CloudWatch](screenshots/06-alarma-cloudwatch.png)

## 16. Preguntas frecuentes

### No veo la opción de invitar

La sección **Invitaciones** y el botón **Invitar** solo aparecen si eres **Administrador** o **Propietario** de la organización **seleccionada**. Revisa el selector de organización, arriba a la izquierda: muestra tu rol en cada organización. Por ejemplo, `owner@demo.local` es propietario de Demo pero solo miembro de Acme, y al iniciar sesión puede abrirse en Acme si fue la última organización que usó. Cambia a **Demo** en el selector y vuelve a **Configuración → Miembros**.

### Mi subtarea no aparece en el tablero

Las subtareas están ocultas por defecto. Marca **Mostrar subtareas** junto a **Nuevo ticket**. Si aun así no aparece, revisa que estés en el proyecto correcto y que no haya filtros activos en la lista (**Limpiar filtros**).

### No puedo elegir una épica como ticket padre de una subtarea

Es intencionado. El padre de una subtarea debe ser un error, una tarea o una historia del mismo proyecto. Para relacionar trabajo con una épica, asigna la épica al ticket padre.

### Cerré un ticket y sus subtareas siguen abiertas

La app permite cerrar el padre y solo avisa de cuántas subtareas quedan abiertas. Ciérralas una a una si ya no hacen falta.

### No puedo crear ni editar tickets

Puede haber dos motivos: tu rol es **Lector** («Tienes acceso de solo lectura en esta organización.») o el proyecto está archivado («El proyecto está archivado: este ticket es de solo lectura.»). Pide a un administrador que cambie tu rol o que desarchive el proyecto.

### No veo el botón Eliminar ticket

Solo los administradores y propietarios pueden eliminar tickets.

### El enlace de invitación dice que es para otro correo

Debes iniciar sesión o registrarte con el correo exacto al que se envió la invitación. Cierra sesión y entra con esa cuenta, o abre el enlace en una ventana de incógnito.

### La invitación expiró

Las invitaciones duran 7 días. Pide al administrador que cree una nueva.

### No me llega el correo del enlace mágico o de recuperación

En una instalación local, los correos se ven en Mailpit (http://127.0.0.1:54324). En producción, revisa la carpeta de spam. Si pides varios enlaces seguidos, espera un momento: hay un límite de envíos.

### Perdí un token de API o un secreto de integración

No se pueden volver a ver. Revoca el token y crea otro, o usa **Rotar secreto** en la integración y actualiza el sistema de origen.

### El cliente MCP me pide iniciar sesión con OAuth

La cabecera `Authorization: Bearer mt_…` no está configurada o no llega al servidor. Revisa la configuración del cliente.
