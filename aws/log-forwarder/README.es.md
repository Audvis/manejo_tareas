# Reenviador de CloudWatch Logs y alarmas (AWS SAM)

Esta pila de AWS conecta tu cuenta con Manejo de Tareas:

- Una **Lambda** (Node.js 22, arm64) recibe los eventos de los filtros de suscripción de CloudWatch Logs, reconstruye las trazas de varias líneas, los agrupa en lotes de hasta 500 eventos (< 900 KB) y los envía a la app firmados con HMAC-SHA256.
- Un **tema SNS** opcional para las acciones de tus alarmas de CloudWatch, suscrito por HTTPS a la URL de ingesta de la app. La app confirma la suscripción sola y verifica la firma de cada mensaje con el certificado de AWS.

La Lambda no tiene dependencias en tiempo de ejecución: usa `node:zlib`, `node:crypto`, `fetch` y el SDK de Secrets Manager que ya trae el runtime de Lambda.

## Requisitos

- AWS CLI v2 con credenciales de la cuenta destino (`aws sts get-caller-identity`).
- AWS SAM CLI (`sam --version`).
- Node.js 22 (para `sam build` con esbuild).
- Permisos para crear funciones Lambda, roles IAM, grupos de logs, filtros de suscripción, temas SNS y secretos.

## 1. Crear las integraciones en la app

1. En **Configuración → Integraciones**, crea una integración **CloudWatch Logs**. La app muestra el **secreto de firma una sola vez**: cópialo. Copia también la **URL de ingesta** (`https://<tu-app>/api/webhooks/aws-logs/<id>`).
2. Si quieres alarmas, crea una integración **CloudWatch Alarms (SNS)** y copia su URL de ingesta (`https://<tu-app>/api/webhooks/aws-sns/<id>`). No tiene secreto.

La URL debe ser pública y HTTPS: AWS no puede llegar a `localhost`.

## 2. Guardar el secreto de firma en Secrets Manager

PowerShell:

```powershell
$secretArn = aws secretsmanager create-secret `
  --name manejo-tareas/log-forwarder `
  --secret-string "<secreto copiado de la app>" `
  --query ARN --output text
$secretArn
```

bash:

```bash
SECRET_ARN=$(aws secretsmanager create-secret \
  --name manejo-tareas/log-forwarder \
  --secret-string '<secreto copiado de la app>' \
  --query ARN --output text)
echo "$SECRET_ARN"
```

Si rotas el secreto en la app, actualízalo con `aws secretsmanager put-secret-value --secret-id manejo-tareas/log-forwarder --secret-string "<nuevo>"`. La Lambda lo lee una vez por contenedor; publica una versión nueva o espera a que se recicle el contenedor.

## 3. Construir y desplegar

Desde `aws/log-forwarder/`:

```bash
sam validate --lint
sam build
sam deploy --guided
```

`sam deploy --guided` pide los parámetros:

| Parámetro             | Valor                                                                              |
| --------------------- | ---------------------------------------------------------------------------------- |
| `IngestUrl`           | URL de ingesta de la integración CloudWatch Logs                                   |
| `SigningSecretArn`    | ARN del paso 2                                                                     |
| `LogGroupNames`       | Grupos a suscribir, separados por comas, p. ej. `/aws/lambda/facturacion,/ecs/api` |
| `FilterPattern`       | Por defecto `?ERROR ?Error ?Exception ?FATAL ?Traceback ?"Caused by" ?"    at "`   |
| `AlarmsEndpointUrl`   | URL de ingesta de la integración SNS (vacío = sin suscripción)                     |
| `CreateAlarmTopic`    | `true` para crear el tema SNS de alarmas                                           |
| `LogRetentionDays`    | Retención de los logs de la propia Lambda (14)                                     |
| `ReservedConcurrency` | `0` = sin reservar (recomendado en cuentas nuevas); `5` en producción              |

Acepta que SAM cree roles IAM (`CAPABILITY_IAM`). La política de la Lambda solo permite `secretsmanager:GetSecretValue` sobre ese secreto, más los permisos básicos para escribir sus propios logs.

Sin el asistente, en PowerShell:

```powershell
sam deploy --stack-name manejo-tareas-log-forwarder --capabilities CAPABILITY_IAM --resolve-s3 `
  --parameter-overrides `
    IngestUrl=https://tu-app.example.com/api/webhooks/aws-logs/<id> `
    SigningSecretArn=$secretArn `
    LogGroupNames="/aws/lambda/facturacion,/ecs/api" `
    AlarmsEndpointUrl=https://tu-app.example.com/api/webhooks/aws-sns/<id>
```

bash:

```bash
sam deploy --stack-name manejo-tareas-log-forwarder --capabilities CAPABILITY_IAM --resolve-s3 \
  --parameter-overrides \
    IngestUrl=https://tu-app.example.com/api/webhooks/aws-logs/<id> \
    SigningSecretArn="$SECRET_ARN" \
    LogGroupNames="/aws/lambda/facturacion,/ecs/api" \
    AlarmsEndpointUrl=https://tu-app.example.com/api/webhooks/aws-sns/<id>
```

### Sobre el patrón del filtro

El patrón por defecto deja pasar las líneas con palabras de error y las líneas de continuación indentadas (`    at …` de Node/Java), para que la Lambda pueda reconstruir trazas de varias líneas. Que AWS haga coincidir el espacio inicial no está verificado: pruébalo con tus líneas reales:

```bash
aws logs test-metric-filter \
  --filter-pattern '?ERROR ?Error ?Exception ?FATAL ?Traceback ?"Caused by" ?"    at "' \
  --log-event-messages "Error: boom" "    at handler (/var/task/index.js:10:5)"
```

Si las líneas de continuación no coinciden, usa `FilterPattern=""` (todos los eventos). La app descarta los que estén por debajo del **nivel mínimo** configurado en la integración.

### Limitaciones

- Cada grupo de logs crea un recurso `Filter<nombre sin signos>`. Dos nombres que solo difieren en signos (`/a/b-c` y `/a/bc`) chocan.
- Un grupo de logs admite como máximo 2 filtros de suscripción.
- El permiso de invocación cubre todos los grupos de logs de la cuenta y región, porque la lista llega como parámetro.

## 4. Conectar las alarmas

Copia la salida `AlarmTopicArn` (también con `aws cloudformation describe-stacks --stack-name manejo-tareas-log-forwarder --query "Stacks[0].Outputs"`):

1. Agrégala a las acciones `ALARM` y `OK` de tus alarmas.
2. Pégala en **ARN de temas SNS permitidos** de la integración SNS. Con la lista vacía se acepta cualquier tema cuya firma sea válida (menos estricto).

PowerShell:

```powershell
aws cloudwatch put-metric-alarm --alarm-name api-5xx --namespace AWS/ApplicationELB `
  --metric-name HTTPCode_Target_5XX_Count --statistic Sum --period 60 --evaluation-periods 1 `
  --threshold 5 --comparison-operator GreaterThanOrEqualToThreshold `
  --alarm-actions <AlarmTopicArn> --ok-actions <AlarmTopicArn>
```

bash:

```bash
aws cloudwatch put-metric-alarm --alarm-name api-5xx --namespace AWS/ApplicationELB \
  --metric-name HTTPCode_Target_5XX_Count --statistic Sum --period 60 --evaluation-periods 1 \
  --threshold 5 --comparison-operator GreaterThanOrEqualToThreshold \
  --alarm-actions <AlarmTopicArn> --ok-actions <AlarmTopicArn>
```

## 5. Probar

Alarma (crea un ticket; al volver a `OK` se agrega un comentario):

```bash
aws cloudwatch set-alarm-state --alarm-name api-5xx --state-value ALARM --state-reason "prueba"
aws cloudwatch set-alarm-state --alarm-name api-5xx --state-value OK --state-reason "prueba"
```

Línea de log (crea un ticket por huella; las repeticiones suman ocurrencias):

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

Revisa el resultado en **Configuración → Integraciones → (integración) → Entregas recientes**. Las entregas fallidas se pueden reintentar desde ahí.

Logs de la Lambda:

```bash
sam logs --stack-name manejo-tareas-log-forwarder --tail
```

## Formato del envío (Lambda → app)

- `POST <IngestUrl>`, `Content-Type: application/json`.
- `X-Webhook-Timestamp: <segundos unix>`, `X-Webhook-Signature: v1=<hex HMAC_SHA256(secreto, timestamp + "." + cuerpo)>`, `X-Webhook-Id: <batchId>`.
- La app rechaza con 401 una firma inválida o un timestamp con más de 300 s de diferencia.
- Cuerpo: `{ version: 1, batchId, owner, region, logGroup, logStream, subscriptionFilters, events: [{ id, timestamp, message, groupedIds }] }`, 1–500 eventos, cada mensaje ≤ 65 536 bytes UTF-8.
- `batchId = sha256(logGroup + logStream + primerId + últimoId + índiceDeLote)`: los reintentos de Lambda se deduplican en la app.
- Reintentos: errores de red, 429 y 5xx con espera exponencial (0,5 s, 1 s, 2 s, 4 s). Si fallan todos, la invocación falla y Lambda la reintenta (2 veces).

## Desarrollo

Desde la raíz del repositorio:

```bash
npm run typecheck      # incluye tsc -p aws/log-forwarder
npm test               # decode/group/chunk de la Lambda
npm run check:sam-yaml # parseo de template.yaml sin SAM CLI
```

Para simular un lote contra la app local sin AWS: `npm run send:test-event -- logs node_multiline` (aplica la misma agrupación, partición y firma que la Lambda).

## Eliminar

```bash
sam delete --stack-name manejo-tareas-log-forwarder
aws secretsmanager delete-secret --secret-id manejo-tareas/log-forwarder --recovery-window-in-days 7
```
