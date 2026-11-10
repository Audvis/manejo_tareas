Ticket creado automáticamente desde Sentry (integración «Producción»).

| Campo | Valor |
|---|---|
| Origen | Sentry |
| Tipo de error | TypeError |
| Integración | Producción |
| Nivel | Error |
| Entorno | production |
| Versión | web@2.14.0 |
| Servicio | — |
| Primera vez | 2026-10-28T14:03:12.418Z |
| Ocurrencias | 1 |

### Mensaje

```
Cannot read properties of undefined (reading 'id')
```

### Traza (4 marcos principales)

```
▶ createOrder (src/server/orders/service.ts:88)
▶ createOrderHandler (src/server/orders/route.ts:41)
  Layer.handle [as handle_request] (/app/node_modules/express/lib/router/layer.js:95)
  process.processTicksAndRejections (node:internal/process/task_queues:95)
```

[Abrir en el origen](https://demo-co.sentry.io/issues/4699990001/events/ffffffff000000000000000000000000/)

_Las nuevas ocurrencias se agregan como comentarios y el contexto completo está en el panel de error._
