FEAT-007: README generic-webhook examples run verbatim (extracted from README.md) against the local dev server http://localhost:3000, Supabase local stack up.

== "Ejemplo con curl" (Git Bash + openssl + curl) ==
{"status":"processed","deliveryId":"b876c00e-81bb-48ad-a558-eb652f712612"}

== same curl example re-run (same eventId) ==
{"status":"duplicate"}

== "Ejemplo con PowerShell + Node" (Windows PowerShell 5.1, Node 22) ==
{"status":"processed","deliveryId":"def57292-236a-4b49-9d36-a28a9778379c"}

== "Ejemplo en Node.js (fetch)" (WEBHOOK_URL / WEBHOOK_SECRET from the seed) ==
200 { status: 'processed', deliveryId: '8859570c-41ce-4457-abc0-6b4893924e92' }

== DB check (docker exec supabase_db_manejo_tareas psql) ==
               delivery_key               |  status   | ticket |                     title                     | source  | occurrence_count
------------------------------------------+-----------+--------+-----------------------------------------------+---------+------------------
 gen:readme-curl-0001                     | processed | WEB-20 | PaymentError: No se pudo cobrar el pedido 123 | webhook |                2
 gen:readme-ps-0001                       | processed | WEB-20 | PaymentError: No se pudo cobrar el pedido 123 | webhook |                2
 gen:825b890c-a079-4a40-8945-8974b9c47a8f | processed | WEB-21 | No se pudo cobrar el pedido 123               | webhook |                1
(3 rows)

The curl example created WEB-20; the PowerShell example (same message and errorType, so same fingerprint) added a second occurrence to WEB-20; the Node example (no errorType) created WEB-21.
