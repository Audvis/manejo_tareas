-- Local development seed (design §16). Applied by `npx supabase db reset`.
-- LOCAL ONLY: every password and secret below is a fixed, public demo value.
--
-- ---------------------------------------------------------------------------
-- Constants (scripts/send-test-event.ts and scripts/mcp-smoke.ts reuse them)
-- ---------------------------------------------------------------------------
-- Users (password for all: Demo1234!)
--   owner@demo.local   00000000-0000-4000-8000-000000000001  owner Demo, member Acme
--   admin@demo.local   00000000-0000-4000-8000-000000000002  admin Demo
--   ana@demo.local     00000000-0000-4000-8000-000000000003  member Demo only
--   viewer@demo.local  00000000-0000-4000-8000-000000000004  viewer Demo
--   owner@acme.local   00000000-0000-4000-8000-000000000005  owner Acme only
-- Organizations
--   Demo (demo)  10000000-0000-4000-8000-000000000001
--   Acme (acme)  10000000-0000-4000-8000-000000000002
-- Projects
--   OPS   20000000-0000-4000-8000-000000000001  (Demo)
--   WEB   20000000-0000-4000-8000-000000000002  (Demo)
--   LOAD  20000000-0000-4000-8000-000000000003  (Demo, empty: load/concurrency checks)
--   CORE  20000000-0000-4000-8000-000000000004  (Acme)
-- Integrations (id = URL id = principal id) and signing secrets
--   Demo Sentry         30000000-0000-4000-8000-000000000001  sentry           -> OPS
--                       signing_secret = local-sentry-client-secret-demo-0001
--   Demo CloudWatch SNS 30000000-0000-4000-8000-000000000002  cloudwatch_sns   -> OPS  (no secret)
--   Demo CloudWatch Logs 30000000-0000-4000-8000-000000000003 cloudwatch_logs  -> OPS
--                       signing_secret = local-logs-signing-secret-demo-0003
--   Demo Generic        30000000-0000-4000-8000-000000000004  generic_webhook  -> WEB
--                       signing_secret = local-generic-signing-secret-demo-0004
--   Acme Generic        30000000-0000-4000-8000-000000000005  generic_webhook  -> CORE
--                       signing_secret = local-generic-signing-secret-acme-0005
-- API tokens (principals for tests; the hashes match no usable mt_ token)
--   Demo "Seed agent"   40000000-0000-4000-8000-000000000001
--   Acme "Seed agent"   40000000-0000-4000-8000-000000000002
-- Error data
--   Sentry delivery 60000000-0000-4000-8000-000000000001, group 70000000-0000-4000-8000-000000000001,
--     event 80000000-0000-4000-8000-000000000001 -> OPS-7 (fixtures/sentry/event_alert.json)
--   CloudWatch alarm delivery 60000000-0000-4000-8000-000000000002, group 70000000-0000-4000-8000-000000000002,
--     event 80000000-0000-4000-8000-000000000002 -> OPS-8
-- Storage objects cannot be seeded from SQL, so there are no attachment rows.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- Users (auth.users + auth.identities; handle_new_user creates profiles/principals)
-- ---------------------------------------------------------------------------

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
select
  '00000000-0000-0000-0000-000000000000', u.id::uuid, 'authenticated', 'authenticated', u.email,
  extensions.crypt('Demo1234!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('display_name', u.display_name, 'locale', u.locale),
  now(), now(), '', '', '', '', '', '', '', ''
from (values
  ('00000000-0000-4000-8000-000000000001', 'owner@demo.local', 'Olga Owner', 'es'),
  ('00000000-0000-4000-8000-000000000002', 'admin@demo.local', 'Andrés Admin', 'es'),
  ('00000000-0000-4000-8000-000000000003', 'ana@demo.local', 'Ana Martínez', 'es'),
  ('00000000-0000-4000-8000-000000000004', 'viewer@demo.local', 'Víctor Viewer', 'en'),
  ('00000000-0000-4000-8000-000000000005', 'owner@acme.local', 'Alice Acme', 'en')
) as u(id, email, display_name, locale);

insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text,
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       'email', now(), now(), now()
from auth.users u
where u.email like '%@demo.local' or u.email like '%@acme.local';

-- ---------------------------------------------------------------------------
-- Organizations and memberships
-- ---------------------------------------------------------------------------

insert into public.organizations (id, name, slug, default_locale, created_by) values
  ('10000000-0000-4000-8000-000000000001', 'Demo', 'demo', 'es', '00000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002', 'Acme', 'acme', 'en', '00000000-0000-4000-8000-000000000005');

insert into public.organization_members (organization_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'owner'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'admin'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'member'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'viewer'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000005', 'owner'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'member');

-- ---------------------------------------------------------------------------
-- Projects (seed_project_statuses adds todo / in_progress / in_review / done)
-- ---------------------------------------------------------------------------

insert into public.projects (id, organization_id, key, name, description, created_by) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'OPS', 'Operaciones',
   'Infraestructura, incidentes y errores de producción.', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'WEB', 'Tienda web',
   'Frontend y checkout de la tienda.', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'LOAD', 'Pruebas de carga',
   'Proyecto vacío para pruebas de concurrencia y carga.', '00000000-0000-4000-8000-000000000001'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', 'CORE', 'Core platform',
   'Acme core platform work.', '00000000-0000-4000-8000-000000000005');

-- ---------------------------------------------------------------------------
-- Integrations (+ principals via trigger), secrets, API tokens
-- ---------------------------------------------------------------------------

insert into public.integrations (id, organization_id, type, name, project_id, default_priority, config, created_by)
select i.id::uuid, i.org::uuid, i.type::public.integration_type, i.name, i.project::uuid, 'medium',
       jsonb_build_object(
         'priorityRules', jsonb_build_array(
           jsonb_build_object('levels', jsonb_build_array('fatal'), 'priority', 'highest'),
           jsonb_build_object('levels', jsonb_build_array('error'), 'priority', 'high'),
           jsonb_build_object('levels', jsonb_build_array('warning'), 'priority', 'medium'),
           jsonb_build_object('levels', jsonb_build_array('info'), 'priority', 'low'),
           jsonb_build_object('levels', jsonb_build_array('debug'), 'priority', 'low')),
         'occurrenceCommentWindowMinutes', 60,
         'ignoreEnvironments', '[]'::jsonb,
         'ticketLabels', jsonb_build_array('error', i.source_label)
       ) || i.extra::jsonb,
       i.created_by::uuid
from (values
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'sentry', 'Producción',
   '20000000-0000-4000-8000-000000000001', 'sentry',
   '{"sentryBaseUrl":"https://sentry.io","sentryOrgSlug":"demo-co"}', '00000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'cloudwatch_sns', 'Alarmas AWS',
   '20000000-0000-4000-8000-000000000001', 'cloudwatch',
   '{"allowedTopicArns":["arn:aws:sns:us-east-1:123456789012:demo-alarms"],"ticketInsufficientData":false}',
   '00000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'cloudwatch_logs', 'Logs Lambda',
   '20000000-0000-4000-8000-000000000001', 'cloudwatch', '{"minLevel":"error"}', '00000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'generic_webhook', 'Webhook genérico',
   '20000000-0000-4000-8000-000000000002', 'webhook', '{}', '00000000-0000-4000-8000-000000000001'),
  ('30000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 'generic_webhook', 'Generic',
   '20000000-0000-4000-8000-000000000004', 'webhook', '{}', '00000000-0000-4000-8000-000000000005')
) as i(id, org, type, name, project, source_label, extra, created_by);

insert into public.integration_secrets (integration_id, organization_id, signing_secret, api_token) values
  ('30000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'local-sentry-client-secret-demo-0001', null),
  ('30000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', null, null),
  ('30000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'local-logs-signing-secret-demo-0003', null),
  ('30000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'local-generic-signing-secret-demo-0004', null),
  ('30000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000002', 'local-generic-signing-secret-acme-0005', null);

insert into public.api_tokens (id, organization_id, name, prefix, token_hash, created_by) values
  ('40000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'Seed agent', 'seeddemo',
   extensions.digest('seed-token-demo-not-usable', 'sha256'), '00000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'Seed agent', 'seedacme',
   extensions.digest('seed-token-acme-not-usable', 'sha256'), '00000000-0000-4000-8000-000000000005');

-- ---------------------------------------------------------------------------
-- Tickets (~30). Inserted in order so numbers are stable (OPS-7 = Sentry, OPS-8 = alarm).
-- Ranks follow fractional-indexing keys per status column: a0, a1, a2, …
-- ---------------------------------------------------------------------------

do $$
declare
  digits constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  r record;
  v_status uuid;
  v_org uuid;
  n int;
begin
  for r in
    select * from (values
      -- ord, id, project, type, title, status, priority, assignee, reporter, parent, source, due, description
      (1, '50000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'task', 'Configurar alertas de disponibilidad', 'done', 'medium', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', null, 'manual', null, 'Crear chequeos de disponibilidad para la API y la tienda.'),
      (2, '50000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', 'bug', 'El job de facturación nocturna falla con timeout', 'in_progress', 'high', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', null, 'manual', '2026-11-10', 'Desde el martes el job `billing-nightly` supera los 15 minutos y se cancela.'),
      (3, '50000000-0000-4000-8000-000000000003', '20000000-0000-4000-8000-000000000001', 'story', 'Panel de métricas de colas', 'todo', 'medium', null, '00000000-0000-4000-8000-000000000001', null, 'manual', null, 'Como operador quiero ver la profundidad de cada cola en un panel.'),
      (4, '50000000-0000-4000-8000-000000000004', '20000000-0000-4000-8000-000000000001', 'task', 'Rotar credenciales de la base de datos', 'in_review', 'highest', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', null, 'manual', '2026-11-05', null),
      (5, '50000000-0000-4000-8000-000000000005', '20000000-0000-4000-8000-000000000001', 'bug', 'Logs duplicados en el worker de correos', 'todo', 'low', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000003', null, 'manual', null, 'Cada envío aparece dos veces en CloudWatch.'),
      (6, '50000000-0000-4000-8000-000000000006', '20000000-0000-4000-8000-000000000001', 'task', 'Actualizar Node.js a 22 LTS en los servidores', 'done', 'low', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', null, 'manual', null, null),
      (7, '50000000-0000-4000-8000-000000000007', '20000000-0000-4000-8000-000000000001', 'bug', 'TypeError: Cannot read properties of undefined (reading ''id'')', 'todo', 'high', '00000000-0000-4000-8000-000000000003', '30000000-0000-4000-8000-000000000001', null, 'sentry', null,
       E'Error reportado automáticamente por **Sentry** (Producción).\n\n- **Tipo:** TypeError\n- **Mensaje:** Cannot read properties of undefined (reading ''id'')\n- **Entorno:** production\n- **Release:** web@2.14.0\n- **Servidor:** web-7d9f8c6b5-x2k4p\n- **Origen:** `createOrder` en `src/server/orders/service.ts:88`\n\n[Ver en Sentry](https://demo-co.sentry.io/issues/4621849263/events/a1b2c3d4e5f60718293a4b5c6d7e8f90/)'),
      (8, '50000000-0000-4000-8000-000000000008', '20000000-0000-4000-8000-000000000001', 'bug', 'ALARM: api-5xx-high', 'in_progress', 'highest', '00000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002', null, 'cloudwatch_alarm', null,
       E'Alarma de **CloudWatch** en estado `ALARM` (Alarmas AWS).\n\n- **Alarma:** api-5xx-high\n- **Región:** us-east-1\n- **Métrica:** AWS/ApplicationELB HTTPCode_Target_5XX_Count (Sum, 60 s)\n- **Umbral:** > 25 durante 3 de 3 periodos\n- **Motivo:** Threshold Crossed: 3 datapoints [61.0, 48.0, 33.0] were greater than the threshold (25.0).\n\n[Ver en la consola de AWS](https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#alarmsV2:alarm/api-5xx-high)'),
      (9, '50000000-0000-4000-8000-000000000009', '20000000-0000-4000-8000-000000000001', 'task', 'Documentar el runbook de incidentes', 'todo', 'lowest', null, '00000000-0000-4000-8000-000000000002', null, 'manual', null, null),
      (10, '50000000-0000-4000-8000-000000000010', '20000000-0000-4000-8000-000000000001', 'story', 'Migrar cron jobs a colas', 'in_progress', 'medium', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', null, 'manual', '2026-12-01', null),
      (11, '50000000-0000-4000-8000-000000000011', '20000000-0000-4000-8000-000000000001', 'bug', 'Certificado TLS de staging expira pronto', 'done', 'high', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', null, 'manual', null, null),
      (12, '50000000-0000-4000-8000-000000000012', '20000000-0000-4000-8000-000000000001', 'task', 'Revisar límites de memoria de los contenedores', 'in_review', 'medium', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000003', null, 'manual', null, null),
      (13, '50000000-0000-4000-8000-000000000013', '20000000-0000-4000-8000-000000000002', 'epic', 'Rediseño del checkout', 'in_progress', 'high', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', null, 'manual', '2026-12-15', 'Reducir el abandono del carrito con un checkout más simple.'),
      (14, '50000000-0000-4000-8000-000000000014', '20000000-0000-4000-8000-000000000002', 'story', 'Formulario de pago en un solo paso', 'in_progress', 'high', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000013', 'manual', null, null),
      (15, '50000000-0000-4000-8000-000000000015', '20000000-0000-4000-8000-000000000002', 'task', 'Validación de cupones en el cliente', 'todo', 'medium', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000013', 'manual', null, null),
      (16, '50000000-0000-4000-8000-000000000016', '20000000-0000-4000-8000-000000000002', 'bug', 'El botón Pagar queda deshabilitado tras un error', 'in_review', 'highest', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000013', 'manual', null, 'Si el pago falla una vez, el botón no se vuelve a habilitar.'),
      (17, '50000000-0000-4000-8000-000000000017', '20000000-0000-4000-8000-000000000002', 'bug', 'Las imágenes del catálogo no cargan en Safari', 'todo', 'high', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', null, 'manual', null, null),
      (18, '50000000-0000-4000-8000-000000000018', '20000000-0000-4000-8000-000000000002', 'story', 'Modo oscuro en la tienda', 'todo', 'low', null, '00000000-0000-4000-8000-000000000001', null, 'manual', null, null),
      (19, '50000000-0000-4000-8000-000000000019', '20000000-0000-4000-8000-000000000002', 'task', 'Agregar pruebas end-to-end del carrito', 'done', 'medium', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', null, 'manual', null, null),
      (20, '50000000-0000-4000-8000-000000000020', '20000000-0000-4000-8000-000000000002', 'bug', 'Traducciones faltantes en la página de perfil', 'done', 'low', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000003', null, 'manual', null, null),
      (21, '50000000-0000-4000-8000-000000000021', '20000000-0000-4000-8000-000000000002', 'task', 'Optimizar el tamaño del bundle', 'in_progress', 'medium', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', null, 'manual', null, null),
      (22, '50000000-0000-4000-8000-000000000022', '20000000-0000-4000-8000-000000000002', 'story', 'Historial de pedidos con filtros', 'todo', 'medium', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', null, 'manual', null, null),
      (23, '50000000-0000-4000-8000-000000000023', '20000000-0000-4000-8000-000000000002', 'bug', 'Error 404 al compartir enlaces de productos', 'in_progress', 'high', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', null, 'manual', null, null),
      (24, '50000000-0000-4000-8000-000000000024', '20000000-0000-4000-8000-000000000002', 'task', 'Configurar analítica de conversiones', 'todo', 'lowest', null, '00000000-0000-4000-8000-000000000002', null, 'manual', null, null),
      (25, '50000000-0000-4000-8000-000000000025', '20000000-0000-4000-8000-000000000004', 'task', 'Set up the CI environment', 'done', 'medium', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000005', null, 'manual', null, null),
      (26, '50000000-0000-4000-8000-000000000026', '20000000-0000-4000-8000-000000000004', 'bug', 'PDF report export fails', 'in_progress', 'high', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000005', null, 'manual', null, 'Exports with more than 500 rows time out.'),
      (27, '50000000-0000-4000-8000-000000000027', '20000000-0000-4000-8000-000000000004', 'story', 'Customer portal', 'todo', 'medium', null, '00000000-0000-4000-8000-000000000005', null, 'manual', null, null),
      (28, '50000000-0000-4000-8000-000000000028', '20000000-0000-4000-8000-000000000004', 'task', 'Permissions audit', 'in_review', 'high', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000005', null, 'manual', null, null),
      (29, '50000000-0000-4000-8000-000000000029', '20000000-0000-4000-8000-000000000004', 'bug', 'Duplicated inventory sync', 'todo', 'highest', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000005', null, 'manual', null, null),
      -- Subtasks of OPS-10 (story "Migrar cron jobs a colas"): OPS-13, OPS-14.
      (30, '50000000-0000-4000-8000-000000000030', '20000000-0000-4000-8000-000000000001', 'subtask', 'Inventariar los cron jobs actuales', 'done', 'medium', '00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000010', 'manual', null, null),
      (31, '50000000-0000-4000-8000-000000000031', '20000000-0000-4000-8000-000000000001', 'subtask', 'Crear la cola de reintentos', 'todo', 'medium', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000010', 'manual', null, null)
    ) as v(ord, id, project, type, title, status, priority, assignee, reporter, parent, source, due, description)
    order by ord
  loop
    select p.organization_id into v_org from public.projects p where p.id = r.project::uuid;
    select s.id into v_status from public.project_statuses s where s.project_id = r.project::uuid and s.key = r.status;
    select count(*) into n from public.tickets t where t.project_id = r.project::uuid and t.status_id = v_status;
    insert into public.tickets (
      id, organization_id, project_id, type, title, description, status_id, priority, assignee_id,
      reporter_id, parent_id, due_date, source, rank, last_actor_id
    ) values (
      r.id::uuid, v_org, r.project::uuid, r.type::public.ticket_type, r.title, r.description, v_status,
      r.priority::public.ticket_priority, r.assignee::uuid, r.reporter::uuid, r.parent::uuid, r.due::date,
      r.source::public.ticket_source, 'a' || substr(digits, n + 1, 1), r.reporter::uuid
    );
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Labels
-- ---------------------------------------------------------------------------

insert into public.labels (id, organization_id, name, color) values
  ('90000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'error', '#d93f0b'),
  ('90000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'sentry', '#6c5fc7'),
  ('90000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'cloudwatch', '#ff9900'),
  ('90000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000001', 'frontend', '#1d76db'),
  ('90000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000001', 'backend', '#0e8a16'),
  ('90000000-0000-4000-8000-000000000006', '10000000-0000-4000-8000-000000000001', 'urgente', '#b60205'),
  ('90000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000002', 'customer', '#5319e7');

insert into public.ticket_labels (organization_id, ticket_id, label_id)
select t.organization_id, t.id, l.id
from (values
  ('OPS-2', 'backend'), ('OPS-7', 'error'), ('OPS-7', 'sentry'), ('OPS-7', 'backend'),
  ('OPS-8', 'error'), ('OPS-8', 'cloudwatch'), ('OPS-8', 'urgente'),
  ('WEB-1', 'frontend'), ('WEB-4', 'frontend'), ('WEB-4', 'urgente'), ('WEB-5', 'frontend'),
  ('CORE-2', 'customer')
) as x(ticket_key, label_name)
join public.tickets t on t.key = x.ticket_key
join public.labels l on l.organization_id = t.organization_id and l.name = x.label_name;

-- ---------------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------------

insert into public.comments (organization_id, ticket_id, author_id, body)
select t.organization_id, t.id, c.author::uuid, c.body
from (values
  ('OPS-2', '00000000-0000-4000-8000-000000000003', 'Revisé los logs: el timeout ocurre al consultar la tabla `invoices` sin índice por fecha.'),
  ('OPS-2', '00000000-0000-4000-8000-000000000002', 'Buen hallazgo. ¿Puedes preparar la migración del índice para mañana?'),
  ('OPS-7', '00000000-0000-4000-8000-000000000003', 'Lo reviso hoy; parece que el carrito `8f1d` no tiene cliente asociado.'),
  ('OPS-8', '00000000-0000-4000-8000-000000000002', 'Escalado a guardia. Coincide con el despliegue de las 14:00.'),
  ('WEB-4', '00000000-0000-4000-8000-000000000001', 'Prioridad máxima: afecta a todos los pagos rechazados.'),
  ('CORE-2', '00000000-0000-4000-8000-000000000005', 'Reproduced with the March report. Investigating the query plan.')
) as c(ticket_key, author, body)
join public.tickets t on t.key = c.ticket_key;

-- ---------------------------------------------------------------------------
-- Error data: Sentry event (OPS-7) from fixtures/sentry/event_alert.json
-- ---------------------------------------------------------------------------

insert into public.integration_deliveries (
  id, organization_id, integration_id, delivery_key, received_at, request_headers, raw_body,
  status, attempts, processed_at
) values (
  '60000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'event:a1b2c3d4e5f60718293a4b5c6d7e8f90',
  '2026-10-28T14:03:13Z',
  '{"content-type":"application/json","user-agent":"Sentry-Integration/1.0","sentry-hook-resource":"event_alert","sentry-hook-timestamp":"1793196193","request-id":"5f1c2b3a-0d4e-4f6a-9b8c-7d6e5f4a3b2c"}',
  $sentry${
  "action": "triggered",
  "installation": {
    "uuid": "7a485448-a9e2-4c85-8a3c-4f44175783c9"
  },
  "data": {
    "event": {
      "event_id": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
      "project": 4505469596663808,
      "release": "web@2.14.0",
      "dist": null,
      "platform": "node",
      "message": "",
      "datetime": "2026-10-28T14:03:12.418000Z",
      "timestamp": 1793196192.418,
      "level": "error",
      "logger": "",
      "culprit": "POST /api/orders",
      "location": "src/server/orders/service.ts",
      "title": "TypeError: Cannot read properties of undefined (reading 'id')",
      "type": "error",
      "environment": "production",
      "server_name": "web-7d9f8c6b5-x2k4p",
      "issue_id": "4621849263",
      "issue_url": "https://sentry.io/api/0/organizations/demo-co/issues/4621849263/",
      "url": "https://sentry.io/api/0/projects/demo-co/web/events/a1b2c3d4e5f60718293a4b5c6d7e8f90/",
      "web_url": "https://demo-co.sentry.io/issues/4621849263/events/a1b2c3d4e5f60718293a4b5c6d7e8f90/",
      "exception": {
        "values": [
          {
            "type": "TypeError",
            "value": "Cannot read properties of undefined (reading 'id')",
            "mechanism": { "type": "onunhandledrejection", "handled": false },
            "stacktrace": {
              "frames": [
                {
                  "filename": "node:internal/process/task_queues",
                  "abs_path": "node:internal/process/task_queues",
                  "module": "task_queues",
                  "function": "process.processTicksAndRejections",
                  "lineno": 95,
                  "colno": 5,
                  "in_app": false
                },
                {
                  "filename": "/app/node_modules/express/lib/router/layer.js",
                  "abs_path": "/app/node_modules/express/lib/router/layer.js",
                  "module": "express.lib.router:layer",
                  "function": "Layer.handle [as handle_request]",
                  "lineno": 95,
                  "colno": 5,
                  "in_app": false
                },
                {
                  "filename": "src/server/orders/route.ts",
                  "abs_path": "/app/dist/server/orders/route.js",
                  "module": "server.orders:route",
                  "function": "createOrderHandler",
                  "lineno": 41,
                  "colno": 22,
                  "in_app": true,
                  "pre_context": [
                    "export async function createOrderHandler(req, res) {",
                    "  const input = parseOrder(req.body);"
                  ],
                  "context_line": "  const order = await createOrder(req.user, input);",
                  "post_context": ["  res.status(201).json(order);", "}"]
                },
                {
                  "filename": "src/server/orders/service.ts",
                  "abs_path": "/app/dist/server/orders/service.js",
                  "module": "server.orders:service",
                  "function": "createOrder",
                  "lineno": 88,
                  "colno": 31,
                  "in_app": true,
                  "pre_context": [
                    "export async function createOrder(user, input) {",
                    "  const cart = await loadCart(input.cartId);"
                  ],
                  "context_line": "  const customerId = cart.customer.id;",
                  "post_context": [
                    "  const total = computeTotal(cart.items);",
                    "  return db.orders.insert({ customerId, total });"
                  ]
                }
              ]
            }
          }
        ]
      },
      "breadcrumbs": {
        "values": [
          {
            "timestamp": 1793196190.102,
            "type": "http",
            "category": "http",
            "level": "info",
            "message": null,
            "data": {
              "method": "GET",
              "url": "https://api.payments.example.com/v1/customers/cus_19ab",
              "status_code": 200
            }
          },
          {
            "timestamp": 1793196191.876,
            "type": "default",
            "category": "query",
            "level": "info",
            "message": "select * from carts where id = $1",
            "data": { "duration_ms": 4 }
          },
          {
            "timestamp": 1793196192.401,
            "type": "default",
            "category": "console",
            "level": "warning",
            "message": "cart 8f1d without customer",
            "data": null
          }
        ]
      },
      "tags": [
        ["environment", "production"],
        ["level", "error"],
        ["release", "web@2.14.0"],
        ["runtime", "node v22.11.0"],
        ["server_name", "web-7d9f8c6b5-x2k4p"],
        ["transaction", "POST /api/orders"],
        ["url", "https://shop.demo.local/api/orders"]
      ],
      "contexts": {
        "runtime": { "name": "node", "version": "v22.11.0", "type": "runtime" },
        "os": { "name": "Linux", "version": "6.1.0", "kernel_version": "6.1.0-28-cloud-amd64", "type": "os" },
        "trace": {
          "trace_id": "3f2a9b8c7d6e4f10a1b2c3d4e5f60718",
          "span_id": "9a8b7c6d5e4f3a2b",
          "op": "http.server",
          "status": "internal_error",
          "type": "trace"
        },
        "app": { "app_start_time": "2026-10-28T09:12:44Z", "type": "app" }
      },
      "request": {
        "method": "POST",
        "url": "https://shop.demo.local/api/orders",
        "query_string": [["source", "checkout"]],
        "data": { "cartId": "8f1d", "coupon": null },
        "headers": [
          ["Accept", "application/json"],
          ["Authorization", "Bearer eyJhbGciOiJIUzI1NiJ9.demo-token-not-real.signature"],
          ["Content-Type", "application/json"],
          ["Cookie", "session=s%3Ademo-session-not-real; theme=dark"],
          ["Host", "shop.demo.local"],
          ["User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36"],
          ["X-Request-Id", "req_01HF8Z3K9Q"]
        ],
        "env": { "REMOTE_ADDR": "203.0.113.24" }
      },
      "user": {
        "id": "usr_4821",
        "email": "maria.lopez@example.com",
        "username": "mlopez",
        "ip_address": "203.0.113.24"
      },
      "sdk": { "name": "sentry.javascript.node", "version": "8.38.0" },
      "extra": { "cartItems": 3 },
      "fingerprint": ["{{ default }}"],
      "hashes": ["c2bd4ec6b0b1e1d9f6f0c1a8d5b2e3f4"]
    },
    "triggered_rule": "Errores nuevos en producción"
  },
  "actor": {
    "type": "application",
    "id": "sentry",
    "name": "Sentry"
  }
}$sentry$::jsonb,
  'processed', 1, '2026-10-28T14:03:13Z'
);

insert into public.error_groups (
  id, organization_id, integration_id, fingerprint, ticket_id, source, title, level, environment,
  release, service, first_seen, last_seen, occurrence_count, last_event_id, count_at_last_comment,
  source_url, external_id, version
) values (
  '70000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  'sentry:4621849263',
  '50000000-0000-4000-8000-000000000007',
  'sentry',
  'TypeError: Cannot read properties of undefined (reading ''id'')',
  'error', 'production', 'web@2.14.0', null,
  '2026-10-28T14:03:12.418Z', '2026-10-28T14:03:12.418Z', 1,
  '80000000-0000-4000-8000-000000000001', 1,
  'https://demo-co.sentry.io/issues/4621849263/', '4621849263', 0
);

insert into public.error_events (
  id, organization_id, integration_id, group_id, delivery_id, source_event_id, occurrences, title, message,
  error_type, level, environment, release, service, platform, server_name, occurred_at, stack_frames,
  stack_raw, breadcrumbs, tags, contexts, request, user_context, extra, source_url, raw_fragment,
  enrichment_status
) values (
  '80000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000001',
  '70000000-0000-4000-8000-000000000001',
  '60000000-0000-4000-8000-000000000001',
  'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  1,
  'TypeError: Cannot read properties of undefined (reading ''id'')',
  'Cannot read properties of undefined (reading ''id'')',
  'TypeError', 'error', 'production', 'web@2.14.0', null, 'node', 'web-7d9f8c6b5-x2k4p',
  '2026-10-28T14:03:12.418Z',
  -- innermost first (§8.6)
  $frames$[
    {"filename":"src/server/orders/service.ts","abs_path":"/app/dist/server/orders/service.js","module":"server.orders:service","function":"createOrder","lineno":88,"colno":31,"in_app":true,
     "context_line":"  const customerId = cart.customer.id;",
     "pre_context":["export async function createOrder(user, input) {","  const cart = await loadCart(input.cartId);"],
     "post_context":["  const total = computeTotal(cart.items);","  return db.orders.insert({ customerId, total });"]},
    {"filename":"src/server/orders/route.ts","abs_path":"/app/dist/server/orders/route.js","module":"server.orders:route","function":"createOrderHandler","lineno":41,"colno":22,"in_app":true,
     "context_line":"  const order = await createOrder(req.user, input);",
     "pre_context":["export async function createOrderHandler(req, res) {","  const input = parseOrder(req.body);"],
     "post_context":["  res.status(201).json(order);","}"]},
    {"filename":"/app/node_modules/express/lib/router/layer.js","abs_path":"/app/node_modules/express/lib/router/layer.js","module":"express.lib.router:layer","function":"Layer.handle [as handle_request]","lineno":95,"colno":5,"in_app":false,"context_line":null,"pre_context":[],"post_context":[]},
    {"filename":"node:internal/process/task_queues","abs_path":"node:internal/process/task_queues","module":"task_queues","function":"process.processTicksAndRejections","lineno":95,"colno":5,"in_app":false,"context_line":null,"pre_context":[],"post_context":[]}
  ]$frames$::jsonb,
  null,
  $crumbs$[
    {"timestamp":"2026-10-28T14:03:10.102Z","category":"http","type":"http","level":"info","message":null,"data":{"method":"GET","url":"https://api.payments.example.com/v1/customers/cus_19ab","status_code":200}},
    {"timestamp":"2026-10-28T14:03:11.876Z","category":"query","type":"default","level":"info","message":"select * from carts where id = $1","data":{"duration_ms":4}},
    {"timestamp":"2026-10-28T14:03:12.401Z","category":"console","type":"default","level":"warning","message":"cart 8f1d without customer","data":null}
  ]$crumbs$::jsonb,
  '{"environment":"production","level":"error","release":"web@2.14.0","runtime":"node v22.11.0","server_name":"web-7d9f8c6b5-x2k4p","transaction":"POST /api/orders","url":"https://shop.demo.local/api/orders"}',
  '{"runtime":{"name":"node","version":"v22.11.0"},"os":{"name":"Linux","version":"6.1.0","kernel_version":"6.1.0-28-cloud-amd64"},"trace":{"trace_id":"3f2a9b8c7d6e4f10a1b2c3d4e5f60718","span_id":"9a8b7c6d5e4f3a2b","op":"http.server","status":"internal_error"},"app":{"app_start_time":"2026-10-28T09:12:44Z"}}',
  '{"method":"POST","url":"https://shop.demo.local/api/orders","query":{"source":"checkout"},"headers":{"Accept":"application/json","Authorization":"[Filtered]","Content-Type":"application/json","Cookie":"[Filtered]","Host":"shop.demo.local","User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36","X-Request-Id":"req_01HF8Z3K9Q"},"data":{"cartId":"8f1d","coupon":null}}',
  '{"id":"usr_4821","email":"maria.lopez@example.com","username":"mlopez","ip_address":"203.0.113.24"}',
  '{"cartItems":3}',
  'https://demo-co.sentry.io/issues/4621849263/events/a1b2c3d4e5f60718293a4b5c6d7e8f90/',
  null,
  'not_needed'
);

-- ---------------------------------------------------------------------------
-- Error data: CloudWatch alarm via SNS (OPS-8)
-- ---------------------------------------------------------------------------

insert into public.integration_deliveries (
  id, organization_id, integration_id, delivery_key, received_at, request_headers, raw_body,
  status, attempts, processed_at
) values (
  '60000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000002',
  'sns:8b3f2c1d-6e5a-5b4c-9d8e-7f6a5b4c3d2e',
  '2026-10-29T14:05:02Z',
  '{"content-type":"text/plain; charset=UTF-8","user-agent":"Amazon Simple Notification Service Agent","x-amz-sns-message-type":"Notification","x-amz-sns-message-id":"8b3f2c1d-6e5a-5b4c-9d8e-7f6a5b4c3d2e","x-amz-sns-topic-arn":"arn:aws:sns:us-east-1:123456789012:demo-alarms"}',
  jsonb_build_object(
    'Type', 'Notification',
    'MessageId', '8b3f2c1d-6e5a-5b4c-9d8e-7f6a5b4c3d2e',
    'TopicArn', 'arn:aws:sns:us-east-1:123456789012:demo-alarms',
    'Subject', 'ALARM: "api-5xx-high" in US East (N. Virginia)',
    'Message', $alarm${"AlarmName":"api-5xx-high","AlarmDescription":"5XX del balanceador de la API por encima de 25 por minuto","AWSAccountId":"123456789012","AlarmConfigurationUpdatedTimestamp":"2026-09-01T10:00:00.000+0000","NewStateValue":"ALARM","NewStateReason":"Threshold Crossed: 3 datapoints [61.0, 48.0, 33.0] were greater than the threshold (25.0).","StateChangeTime":"2026-10-29T14:05:01.234+0000","Region":"US East (N. Virginia)","AlarmArn":"arn:aws:cloudwatch:us-east-1:123456789012:alarm:api-5xx-high","OldStateValue":"OK","OKActions":[],"AlarmActions":["arn:aws:sns:us-east-1:123456789012:demo-alarms"],"InsufficientDataActions":[],"Trigger":{"MetricName":"HTTPCode_Target_5XX_Count","Namespace":"AWS/ApplicationELB","StatisticType":"Statistic","Statistic":"SUM","Unit":null,"Dimensions":[{"value":"app/api-prod/50dc6c495c0c9188","name":"LoadBalancer"}],"Period":60,"EvaluationPeriods":3,"DatapointsToAlarm":3,"ComparisonOperator":"GreaterThanThreshold","Threshold":25.0,"TreatMissingData":"missing","EvaluateLowSampleCountPercentile":""}}$alarm$,
    'Timestamp', '2026-10-29T14:05:01.456Z',
    'SignatureVersion', '2',
    'Signature', 'c2VlZC1sb2NhbC1zaWduYXR1cmUtbm90LXJlYWw=',
    'SigningCertURL', 'https://sns.us-east-1.amazonaws.com/SimpleNotificationService-0000000000000000000000.pem',
    'UnsubscribeURL', 'https://sns.us-east-1.amazonaws.com/?Action=Unsubscribe&SubscriptionArn=arn:aws:sns:us-east-1:123456789012:demo-alarms:0b1c2d3e'
  ),
  'processed', 1, '2026-10-29T14:05:02Z'
);

insert into public.error_groups (
  id, organization_id, integration_id, fingerprint, ticket_id, source, title, level, environment,
  release, service, first_seen, last_seen, occurrence_count, last_event_id, count_at_last_comment,
  source_url, external_id, version
) values (
  '70000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000002',
  'alarm:arn:aws:cloudwatch:us-east-1:123456789012:alarm:api-5xx-high',
  '50000000-0000-4000-8000-000000000008',
  'cloudwatch_alarm',
  'ALARM: api-5xx-high',
  'error', null, null, 'AWS/ApplicationELB',
  '2026-10-29T14:05:01.234Z', '2026-10-29T14:05:01.234Z', 1,
  '80000000-0000-4000-8000-000000000002', 1,
  'https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#alarmsV2:alarm/api-5xx-high',
  'arn:aws:cloudwatch:us-east-1:123456789012:alarm:api-5xx-high', 0
);

insert into public.error_events (
  id, organization_id, integration_id, group_id, delivery_id, source_event_id, occurrences, title, message,
  error_type, level, environment, release, service, platform, server_name, occurred_at, stack_frames,
  breadcrumbs, tags, contexts, request, user_context, extra, source_url, enrichment_status
) values (
  '80000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  '30000000-0000-4000-8000-000000000002',
  '70000000-0000-4000-8000-000000000002',
  '60000000-0000-4000-8000-000000000002',
  '8b3f2c1d-6e5a-5b4c-9d8e-7f6a5b4c3d2e',
  1,
  'ALARM: api-5xx-high',
  'Threshold Crossed: 3 datapoints [61.0, 48.0, 33.0] were greater than the threshold (25.0).',
  'CloudWatchAlarm', 'error', null, null, 'AWS/ApplicationELB', 'aws', null,
  '2026-10-29T14:05:01.234Z',
  '[]', '[]',
  '{"region":"us-east-1","account":"123456789012","namespace":"AWS/ApplicationELB","metric":"HTTPCode_Target_5XX_Count","state":"ALARM","previous_state":"OK"}',
  '{"aws":{"region":"us-east-1","accountId":"123456789012","alarmName":"api-5xx-high","alarmArn":"arn:aws:cloudwatch:us-east-1:123456789012:alarm:api-5xx-high","alarmDescription":"5XX del balanceador de la API por encima de 25 por minuto","topicArn":"arn:aws:sns:us-east-1:123456789012:demo-alarms","stateChangeTime":"2026-10-29T14:05:01.234Z","trigger":{"metricName":"HTTPCode_Target_5XX_Count","namespace":"AWS/ApplicationELB","statistic":"SUM","period":60,"evaluationPeriods":3,"datapointsToAlarm":3,"comparisonOperator":"GreaterThanThreshold","threshold":25.0,"dimensions":{"LoadBalancer":"app/api-prod/50dc6c495c0c9188"}}}}',
  null, null, '{}',
  'https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#alarmsV2:alarm/api-5xx-high',
  'not_needed'
);

-- error_linked activity for the two error tickets (as the integration principal).
select private.write_activity(t.organization_id, t.id, t.key, g.integration_id, 'error_linked', null, null, null,
         jsonb_build_object('group_id', g.id, 'event_id', g.last_event_id, 'fingerprint', g.fingerprint))
from public.error_groups g
join public.tickets t on t.id = g.ticket_id;
