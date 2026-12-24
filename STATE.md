# STATE.md — Estado del Proyecto FitHub

> Cada agente actualiza su sección al terminar una tarea. Es tu memoria entre sesiones.
> Los agentes principales (qa-engineer, payments-specialist, architect, backend-dev) tienen sección fija.
> Los excepcionales (web-dev, mobile-dev, product-owner, devops) solo agregan entrada cuando actúan.

**Última actualización**: 2026-11-03 · Claude Code (modo directo) — fix del bug real de "Caso 35b" (#149, test con TZ local vs UTC mezcladas); antes: incentivo configurable de la insignia de constancia (#148) + 2 fixes de CI no relacionados

---

## Foco actual

Producto rebrandeado **FitApp → Tribu-Box** (PR #94). Deploy en Railway, auto-deploy desde `master`. RLS real (`fitapp_app` sin BYPASSRLS, `TenantAwarePool`), email transaccional vía Resend. Lo más reciente mergeado: reconocimiento por pilares (fuerza/asistencia/antigüedad/gimnasia/manual) + constancia semestral, ambos visibles en mobile y en la ficha del alumno web (#121–#126).

**Gap detectado 2026-10-19**: entre #92 y #126 (35 PRs, mayo→octubre) prácticamente todo se hizo en modo directo — ni los agentes especialistas ni este archivo se usaron, a pesar de que `architect`/`qa-engineer` debían cubrir diseño de esquema y tests. Desde ahora, `CLAUDE.md` instruye delegar proactivamente (sin esperar que se pida) y registrar acá cada PR mergeado. `QUALITY.md`/`BACKLOG.md` quedan pendientes de decidir si se revivan igual.

### Backfill mayo–octubre 2026 (resumen, no PR-por-PR — ver `git log --oneline` para el detalle)

- **Email/branding** (#92–95): SMTP → Resend (API HTTPS, SMTP bloqueado en Railway Hobby); rebrand FitApp → Tribu-Box; forgotPassword verificado en producción.
- **Clases/reservas** (#96–117): horas 24h, duración de membresía en tz del gym (no la del proceso), `Plan.durationDays` configurable (ya no 30 fijos), `Plan.classTypes` + confirmación previa a la clase + cron de membresías vencidas, push de recordatorio, `maxClasses` por día (no total del período), selector de tipos de clase por plan, rediseño Clases/Inicio en mobile.
- **Catálogos y WOD** (#118–120): seed automático de benchmarks oficiales en cada deploy, catálogo de movimientos global + personalizado por gym, fix de accesibilidad y fuga de datos en el editor de WOD.
- **Reconocimientos** (#121–126, esta sesión): correo de bienvenida con link de contraseña; insignia de constancia semestral (carga de resultados WOD); pilares de reconocimiento (catálogo `Pillar` + `PillarAward` genéricos, 4 automáticos + 1 manual, cron semestral + diario); centralización de progreso/pilares en la ficha del alumno; backfill de pilares para gyms preexistentes; fix de zona horaria en "nueva clase" (semana se calculaba con el reloj del navegador, no el de Chile — encontrado vía E2E `CLS-11` reproducible entre 00:00–03:00 UTC).
- **Benchmarks ↔ WOD** (#128–131, 2026-10-19/20): `Wod.benchmarkId` conecta el WOD de una clase con el benchmark del catálogo del que se originó; historial unificado de progreso de benchmarks del alumno (`benchmark.service.ts getBenchmarkHistory`, junta `WodResult` "en clase" + `BenchmarkResult` "por tu cuenta", cada entrada con `source`); `GET /benchmarks` abierto a cualquier autenticado (antes solo coach/admin). **Bug de producción encontrado y arreglado por separado** (#130): el seed de benchmarks/movimientos nunca corría en producción desde el deploy del PR #118 (Dockerfile no copiaba `src/generated/prisma`, y aun arreglado eso `ts-node` chocaba con el cliente ESM/CJS de Prisma 7 — se resolvió compilando `seed.ts` en el build en vez de correrlo con `ts-node` en runtime). Verificado con un deploy real: 113 benchmarks + 114 movimientos sembrados. **Bug de puntaje encontrado y arreglado** (#131): aplicar un benchmark no ajustaba `Wod.scoreType` según su formato real (For Time/AMRAP/Max Reps/Tabata/EMOM tienen convenciones de puntaje distintas, ver skill `crossfit-knowledge`) — el ranking quedaba invertido para benchmarks "For Time".

**Pendiente, explícitamente para el final (pedido de Cristian, no implementar sin que lo pida)**: hacer más amigable la creación semanal/mensual/diaria de WODs — hoy solo por el editor web; evaluar un documento (Excel/similar) que el coach suba y el sistema entienda, en vez de cargar cada WOD a mano.

**QA planes/comunicación/reportes/pagos + E2E Web verde en CI — 2026-10-31 (#144)**: ronda de QA pedida por Cristian en 4 módulos, cada hallazgo corregido y verificado en vivo contra el ambiente QA local. Planes: renovar membresía sobre un plan desactivado ahora se bloquea (antes lo permitía, decisión explícita de Cristian: "no permitir, como asignar"); `PATCH /memberships/:id` ahora valida con zod (antes aceptaba cualquier body). Comunicación: mensaje individual sin `userId` enviaba a 0 destinatarios en silencio en vez de fallar explícito; `CommunicationsScreen` (mobile) no mandaba `title`/`subject` por push. Reportes: alerta "inactivos recientes" estaba rota (lógica vieja basada en `User.updatedAt`, nunca encontraba a nadie) — arreglada y mostrada en el panel (decisión de Cristian: "arreglar la lógica y mostrarla"); asistencia por horario contaba reservas `CANCELLED` y de clases futuras. Pagos (fuera de `payments/`, modo directo): la lista de alumnos podía tapar una membresía ACTIVE con una transferencia rechazada más nueva; fechas sin zona horaria de Chile; rechazo de transferencia pasó de `prompt()` nativo a modal con motivo. Pagos (dentro de `payments/`, delegado a `payments-specialist`): `confirmTransfer`/`rejectTransfer` tenían una carrera (dos confirmaciones simultáneas podían duplicar el efecto) — ahora usan `updateMany` atómico con claim; email de rechazo al alumno con el motivo; validación zod en ambos endpoints.

Aparte, se dejó en verde una falla de CI de larga data en **E2E Web** (rota desde antes de esta sesión, 4 causas independientes encontradas una tras otra): `next dev` resolvía Google Fonts en caliente en cada arranque de CI → Playwright pasó a usar `next build && next start`; `next start` sin puerto explícito heredaba el `PORT=3001` del job y chocaba con la API → `--port 3000` explícito; dos specs E2E habían quedado desactualizados por cambios de UI de esta misma rama (selector de hora `TimeInput24`, modal de rechazo nuevo); override de `follow-redirects` en `pnpm-workspace.yaml` con el límite inferior mal puesto dejaba pasar la versión vulnerable. CI 100% verde (Lint, Test API, Build Web, Build API, Security Audit, E2E Web 102/102).

**Recorrido exploratorio de 9 módulos + 4 fixes S1/S2 — 2026-10-31 (#145)**: siguiendo con el patrón de `/qa-explore`, se corrieron 9 `qa-explorer` en paralelo (3 tandas) sobre los módulos que nunca habían tenido una ronda formal o cuya última ronda era de hace casi un mes: auth, dashboard, alumnos, wods, ia, alumno-api, configuración, superadmin, seguridad. Resultado: 1 S1, 3 S2, 8 S3, 12 S4 (detalle completo en `qa/reports/2026-10-30-2300/REPORT.md`, consolidado también como Artifact). Los 4 críticos/altos se corrigieron en el acto: **wods** — `PUT /wods/:id` con body parcial borraba todos los bloques/movimientos sin aviso (Zod `.default([])` + `.partial()` mal combinados; `blocks` ahora solo se toca si viene explícito). **alumnos** — RUT sin guion crasheaba `POST /users` con 500 (`hasValidCheckDigit` no comprobaba que el dígito verificador existiera). **ia** — Insights y Proyección fallaban el 100% de las veces con 500: el código asumía `message.content[0]` siempre es texto, pero el modelo ahora antepone un bloque `thinking` (extended thinking) — se corrigió buscando el primer bloque `type: 'text'` en vez de asumir la posición. **pagos** (`payments/`, vía `payments-specialist`) — doble envío del comprobante de transferencia creaba dos membresías `PENDING_REVIEW` duplicadas; mismo patrón de lock advisory que ya usa `bookClass`. De paso se cerró un Security Audit nuevo en CI (3 CVE high de `node-forge` vía `@expo/cli`, ya tenía parche disponible — se sacó de la allowlist y pasó a override real) y un flake real de red (fetch de Google Fonts durante `next build` en CI, resuelto con un reintento del job, no es un bug del repo). Quedan 19 hallazgos S3/S4 documentados sin arreglar (formato CLP en selector de plan, zona horaria del dashboard principal, alerta "inactivos" no mostrada en `/dashboard/alerts`, Modo TV sin pantalla completa, etc.) — siguiente tarea pedida por Cristian.

**18/19 hallazgos S3/S4 corregidos — 2026-10-31**: dashboard (hora de "clases de hoy" sin zona Chile, bucket de ocupación partido en dos por mezclar día UTC/local), auth (localStorage editado a mano dejaba un panel roto sin aviso — `loadFromStorage` ahora corrige role/gymId desde el JWT real; 404 de consola de `/gyms/me` para SUPER_ADMIN sin sede, mismo fix también cierra superadmin H01), alumnos/seguridad (precio sin formato CLP en selector de plan, mismo componente encontrado dos veces), wods (leaderboard a +60 días con título/fecha falsos — ahora pide `GET /wods/:id` directo en vez de un rango acotado; falta "kg" en resultados WEIGHT; Modo TV mostraba el sidebar y la sesión del admin — ahora standalone de verdad; CSP `font-src` bloqueaba una fuente embebida, ruido de consola), ia (alerta "inactivos" que el backend ya calculaba nunca se mostraba en `/dashboard/alerts`; mensaje de error técnico en Proyección — ahora solo muestra mensajes 4xx curados, no los 500 crudos), superadmin (sin buscador en el listado de gimnasios — agregado, sin tildes), configuración (tema HYROX sin regla CSS, no aplicaba ningún color; no se podía borrar una credencial de pasarela ya guardada — `null` explícito ahora es la señal real de borrado, con botón "Borrar" por campo; logo >5MB mostraba el error crudo en inglés; name/phone/address del gym sin límite de longitud). Pagos (`payments/`, vía `payments-specialist`): stack trace del servidor expuesto si `POST /transfer/receipt` llega sin multipart — el `await .file()` estaba fuera del `try/catch` del handler.

Sin arreglar, no crítico: dashboard H03 (4 llamadas 403 de COACH) se investigó y el guard por rol ya existía desde antes de la sesión — probablemente un falso positivo del explorador por la interferencia de navegador compartido documentada en varios informes de ese recorrido, no se tocó código. Suite completa de `apps/api` (1247/1247), E2E web (102/102) y build de `apps/web` en verde tras todos los cambios.

**Conciliación (Fintoc) — último módulo del listado de `qa/charters/*.md` sin probar nunca, 2026-10-31**: ronda dedicada de 1 explorador. Módulo limpio en lo crítico (match por RUT, confirmar/rechazar, aislamiento multi-tenant, roles, F5) — solo 2 S3. El contador "Confirmados hoy" de `/dashboard/fintoc` dependía de qué pestaña tenía abierta el admin (se calculaba sobre los movimientos cargados en memoria de la pestaña activa, no un dato global) — ahora se pide aparte, siempre contra `CONFIRMED`. `GET /payments/fintoc/movements` (vía `payments-specialist`) no validaba `status`/`limit`/`offset` con Zod — un valor inválido filtraba el error crudo de Prisma con ruta absoluta del servidor; mismo patrón ya visto en `transfer/receipt` (PR #146), ahora anotado en memoria del agente como barrido preventivo pendiente para el resto de `payments.routes.ts`. Con esto, los 9 módulos cubiertos en el recorrido del 2026-10-30 más conciliación completan el listado entero de charters de QA — no queda ningún módulo sin probar nunca.

**"Caso 35b" resuelto — 2026-11-03 (#149, modo directo)**: la causa real NO era `createClass` ni la fecha en sí, sino el propio test — "Caso 35" y "Caso 35b" calculaban el día de la semana con `getUTCDay()` pero avanzaban la fecha con `setDate(getDate()+N)`, que opera en hora **local del proceso**. Con una TZ local ≠ UTC (o según la hora del día en que corre), el día de mes local puede quedar desalineado un día respecto del UTC usado para el cálculo, aterrizando en el día de semana equivocado — intermitente según TZ/hora del host, no la fecha calendario. Confirmado simulando el cálculo (sin DB) con `TZ=America/New_York` vs `TZ=UTC`: 12/730 días fallaban fuera de UTC, cero con el fix. Arreglado con `setUTCDate()`/`getUTCDate()`, igual que ya hacían para la hora (`setUTCHours`). Suite completa 1257/1257, `tsc` limpio.

**Tono del panel full-screen del editor de WOD** (#134–140, 2026-10-20/21, modo directo): tras el rediseño a pantalla completa (#134), el tono de fondo en modo oscuro pasó por varios intentos — blur+transparencia sobre `--surface-base` (#135, no se notó: quedaba apilado sobre un negro casi idéntico al overlay de `<main>`), tono sólido con 7% de tinte de marca (#136, mejor pero no convenció), mockup de 3 opciones en Artifact para que Cristian eligiera antes de tocar código (eligió tinte violeta 20% + transparencia para que se note la foto deportiva de fondo, #138, vía nuevo var `--dashboard-bg-url` expuesto en `dashboard/layout.tsx`). Al verlo desplegado, Cristian notó que ese tinte propio + blur no calzaba con el resto del dashboard (Inicio/Alumnos/Pizarra, que dejan ver la foto con el mismo `--bg-overlay` plano de `<main>`, sin blur ni color propio) — #139 corrigió esto en ambos lugares: el editor de WOD y el detalle de clase (`ClassPanel`, que tenía fondo sólido `--surface-base` y no dejaba ver nada) pasaron a usar exactamente la misma receta que el resto del dashboard. Con eso en producción, aparecieron 3 problemas de contraste (título del WOD casi invisible, bloques sin contorno/fondo propio, buscador de movimientos con un parche negro plano) — **#140 los corrige reutilizando la clase `.card` ya existente** (vidrio + blur + borde + glow al hover, la misma que la tabla de Alumnos) en vez de inventar estilos nuevos. Verificado visualmente con Playwright contra el dev server real en ambos casos.

**Incentivo configurable de la insignia de constancia semestral — 2026-11-03 (#148, modo directo)**: retoma el backlog de "incentivos configurables" (idea original de Cristian, separada a propósito del diseño del ranking). Alcance acotado con dos preguntas antes de tocar código: el incentivo es **texto libre configurable por gym** (ej. "1 mes gratis"), informativo, sin efecto automático en pagos/membresías — el gym lo entrega a mano; y el **umbral de clases** para calificar (antes fijo en 20 para todos) también quedó configurable por gym (`Gym.consistencyMinClasses`/`consistencyIncentiveText`, nuevos). `calculateConsistency`/`awardConsistencyBadgesForGym` usan el umbral del gym; `GET /consistency-badges/me` y la ficha del alumno muestran el premio vigente junto a cada insignia ganada. Nueva sección "Reconocimientos" en Configuración web.

De paso, dos fixes de CI sin relación con la feature, encontrados porque bloqueaban el merge de cualquier PR: (1) un test de `wod.integration.test.ts` (emparejamiento de WOD por día local) tenía una fecha hardcodeada (2026-11-10) que chocó con `dateString(7)` de otro test del mismo archivo justo el 3 de noviembre — confirmado como preexistente en `master` vía `git stash` antes de tocarlo, mismo patrón que el "Caso 35b" ya documentado abajo (test de fecha fija vs. offset relativo, bomba de tiempo calendario); se alejó el año a 2032. (2) GitHub promovió `ubuntu-latest` a 26.04, que Playwright todavía no soporta para instalar Chromium — rompía el job E2E Web de cualquier PR; se fijaron todos los `runs-on` de `ci.yml`/`deploy.yml` a `ubuntu-24.04` explícito.

**Incidente de seguridad de Railway (2026-10-21/23)**: Railway sufrió un incidente propio — acceso no autorizado a variables de entorno desencriptadas de clientes, builds pausados por horas/días (reactivación por etapas: Enterprise → Pro → Hobby → Free), y luego invalidaron todos los tokens de API de Railway como parte de la respuesta. Efecto directo: PR #138/#139/#140 quedaron mergeados en `master` pero sin desplegar por un buen rato (confirmado con `gh api repos/.../deployments`: no hay deployment registrado para esos commits hasta que Railway reactivó Hobby). Nada que resolver de nuestro lado más que esperar y reintentar el redeploy (`railway redeploy --from-source`) una vez vuelva. **Credenciales reales de Tribu-Box en Railway que conviene rotar en el panel de cada proveedor cuando haya tiempo** (no depende de que Railway esté arriba): Stripe, Anthropic, Resend, Fintoc, Flow, Mercado Pago. `FLOW_API_KEY`/`FINTOC_SECRET_KEY` global de Railway son de la plataforma (Tribu-Box cobrándole a los gyms / fallback de conciliación), nunca credenciales de cobro a alumnos — bajo costo si se rotan.

**Flow por-gym y Next.js — 2026-10-23** (tras el incidente, retomando prioridad "gyms cobrando a alumnos"): confirmado que ni Flow ni Fintoc tienen cuentas reales configuradas todavía — el bloqueo seguía siendo la verificación SMS a celular chileno de la cuenta Flow de Cristian (memoria `project_flow_signup_blocked.md`), ya resuelto de su lado. Antes de que un gym real empiece a cobrar con Flow, `payments-specialist` auditó `createFlowCheckout`/`handleFlowCallback` (PR #141): encontró y arregló un **bug crítico** — Flow confirma el pago con `Content-Type: application/x-www-form-urlencoded`, pero Fastify solo tenía parser para JSON (pensado para Stripe), así que el callback real habría respondido 415 y nunca se habría procesado en producción; la suite de tests no lo detectaba porque `app.inject` serializaba el payload de prueba como JSON. Fix: parser de form-urlencoded encapsulado al plugin de pagos. También cerró una colisión menor de `commerceOrder` en checkouts simultáneos. Autenticidad (confirmación siempre server-to-server), idempotencia, aislamiento multi-tenant y validación de monto ya estaban sólidos. Pendiente para Cristian antes de ir en serio: confirmar `BACKEND_URL` en Railway, probar checkout end-to-end con una cuenta Flow real en sandbox. De paso, PR #142 cerró 2 CVE críticos (RCE no autenticado) + 1 alto de Next.js, detectados porque bloqueaban el Security Audit del PR #141 sin relación con sus cambios — bump directo `next` 16.3.8 → 16.4.2.

**Rotación de credenciales de producción tras el incidente de Railway — 2026-10-25, resuelta**: siguiendo la recomendación oficial de Railway post-incidente ("revoke and replace sensitive credentials stored on Railway before October 21"), se rotaron en producción `JWT_SECRET` (deslogueo masivo esperado y asumido), la contraseña del rol `fitapp_app` (vía `setup-app-db-role.ts`, ya corre en cada deploy) y la contraseña de superadmin. La rotación de la contraseña del rol admin de Postgres (`postgres`) casi provoca una caída real de producción: Cristian corrió las sentencias SQL (`ALTER ROLE`, `UPDATE "User"`) con el dashboard de Railway apuntando al ambiente **staging**, mientras los cambios de variables por CLI (`railway variables --service api --set ...`) apuntaban a **production** (ambiente linkeado por defecto) — dos Postgres completamente distintos. Resultado: `DATABASE_ADMIN_URL` de producción quedó sobreescrita con una contraseña que solo existía en staging, y `api` de producción entró en crash-loop (`P1000: Authentication failed`) durante ~1-2 horas mientras se diagnosticaba. Error de proceso, no de Railway — varios intentos de redeploy, teorías sobre SSL/caché/pipeline de Railway resultaron ser ruido; la causa real se confirmó recién al pedirle a Cristian una captura del selector de ambiente del dashboard. Se resolvió restaurando `DATABASE_ADMIN_URL` con la contraseña **original** de producción (recuperada de la propia variable `PGPASSWORD` del servicio Postgres, nunca tocada) y usando sintaxis de variable referenciada de Railway (`${{Postgres.PGPASSWORD}}` etc.) en vez de un literal, para que no se pueda volver a desincronizar manualmente. `fitapp_app` y el superadmin se rotaron de nuevo, esta vez verificados contra producción real (login end-to-end probado con curl). **Lección para la próxima**: antes de pedirle a Cristian que corra SQL contra "producción" en el dashboard de Railway, confirmar explícitamente el selector de ambiente arriba a la izquierda (dice "production" o "staging" al lado de "patient-serenity") — el nombre del proyecto es el mismo en ambos, nada más en la UI lo distingue a simple vista. Pendiente, no urgente: rotar Stripe/Anthropic/Resend desde sus propios paneles (quedó anotado arriba, sigue sin hacerse).

---

## qa-engineer

**Última actuación**: 2026-05-09 — E2E Playwright web: 28/28 tests pasando (6 flujos). Total API: 895/895.

**E2E Playwright (NUEVO 2026-05-09)**:
- `apps/web/e2e/01-login-dashboard.e2e.spec.ts` — 5/5 (dashboard KPI, clases, acceso rápido, credenciales inválidas, redirect sin auth)
- `apps/web/e2e/02-create-plan.e2e.spec.ts` — 4/4 + 1 skip (crear plan, trial, validación HTML5, cancelar; skip: asignar pasarelas pendiente en UI)
- `apps/web/e2e/03-class-types-and-wod.e2e.spec.ts` — 5/5 + 1 skip (class-types, import link, calendario, wods redirect, import page; skip: form sin data-testid)
- `apps/web/e2e/04-excel-import.e2e.spec.ts` — 3/3 (UI elementos, subir Excel válido, WODs import)
- `apps/web/e2e/05-fintoc-conciliacion.e2e.spec.ts` — 5/5 (4 tabs, clickeable, Sincronizar, sidebar botón, nav desde sidebar)
- `apps/web/e2e/06-ai-alerts.e2e.spec.ts` — 5/5 (heading, insights section, contenido visible, nav quick access, generate button)
- Gotcha: Zustand race condition → useEffect([user]) con user=null redirige a /login antes de loadFromStorage(). Solución: loginUI() + SPA navigation (click en sidebar/quick-access). Ver `apps/web/e2e/helpers/auth.ts`.
- Gotcha: labels del dashboard sin htmlFor → usar getByPlaceholder(). Sidebar es <button> no <a>.
- Gotcha: getByText('Pendientes') strict mode violation → getByRole('button', { name: 'Pendientes' }).
- Gotcha: .env.e2e no se carga automáticamente → playwright.config.ts lee el archivo con fs.readFileSync.
- Config: `apps/web/playwright.config.ts`, `apps/web/.env.e2e`, user `e2e-admin@fitapp.test` en DB.

**Suites verdes (API)**:
- `apps/api/src/modules/wod/__tests__/calculateLoad.test.ts` — 26/26 tests pasando
- `apps/api/src/modules/wod/__tests__/wod.integration.test.ts` — 45/45 tests pasando
- `apps/api/src/modules/auth/__tests__/auth.integration.test.ts` — 18/18 tests pasando
- `apps/api/src/modules/auth/__tests__/refresh.integration.test.ts` — 21/21 tests pasando
- `apps/api/src/modules/payments/__tests__/webhook-signatures.integration.test.ts` — 27/27 tests pasando
- `apps/api/src/modules/__tests__/multitenancy.integration.test.ts` — 24/24 tests pasando
- `apps/api/src/modules/payments/__tests__/stripe.webhook.integration.test.ts` — 12/12 tests pasando
- `apps/api/src/__tests__/seedBenchmarks.test.ts` — 20/20 tests pasando
- `apps/api/src/modules/payments/__tests__/transfer.integration.test.ts` — 23/23 tests pasando
- `apps/api/src/modules/payments/__tests__/autorenew.integration.test.ts` — 27/27 tests pasando
- `apps/api/src/modules/classes/__tests__/bookings.integration.test.ts` — 31/31 tests pasando
- `apps/api/src/modules/classes/__tests__/classes.integration.test.ts` — 42/42 tests pasando
- `apps/api/src/modules/plans/__tests__/activateMembership.integration.test.ts` — 20/20 tests pasando
- `apps/api/src/modules/users/__tests__/users.integration.test.ts` — 45/45 tests pasando
- `apps/api/src/modules/gyms/__tests__/gyms.integration.test.ts` — 53/53 tests pasando
- `apps/api/src/modules/plans/__tests__/plans.integration.test.ts` — 49/49 tests pasando
- `apps/api/src/modules/analytics/__tests__/analytics.integration.test.ts` — 39/39 tests pasando
- `apps/api/src/modules/payments/__tests__/payments.crud.integration.test.ts` — 54/54 tests pasando
- `apps/api/src/modules/payments/__tests__/fintoc.integration.test.ts` — 57/57 tests pasando
- `apps/api/src/modules/payments/__tests__/fintoc-pay.integration.test.ts` — 19/19 tests pasando
- `apps/api/src/modules/payments/__tests__/flow.integration.test.ts` — 16/16 tests pasando
- `apps/api/src/modules/payments/__tests__/khipu.integration.test.ts` — 16/16 tests pasando (NUEVO 2026-05-06)
- `apps/api/src/modules/payments/__tests__/mercadopago.integration.test.ts` — 16/16 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/modules/payments/__tests__/mach.integration.test.ts` — 16/16 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/modules/payments/__tests__/payu.integration.test.ts` — 15/15 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/modules/payments/__tests__/openpay.integration.test.ts` — 20/20 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/modules/payments/__tests__/kushki.integration.test.ts` — 19/19 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/__tests__/e2e.critical-flow.test.ts` — 16/16 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/lib/__tests__/email.test.ts` — 21/21 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/lib/__tests__/push.test.ts` — 13/13 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/modules/superadmin/__tests__/superadmin.integration.test.ts` — 41/41 tests pasando (NUEVO 2026-05-07)
- `apps/api/src/modules/analytics/__tests__/ai.integration.test.ts` — 22/22 tests pasando (NUEVO 2026-05-07)
- Total acumulado: **895/895 tests pasando** (API: 32 archivos) + **28/28 E2E Playwright** (6 archivos)

**Próximas 2 prioridades**:
1. Tests sandbox Flow/Khipu/MP en coordinación con payments-specialist
2. E2E mobile (Maestro) — flujo alumno: login → ver clase → reservar → ver WOD con carga

**Hallazgos multi-tenancy**:
- Todos los endpoints filtran correctamente por `gymId` del JWT (ninguna fuga encontrada).
- **[CERRADO 2026-05-04]** `GET /rms/user/:userId` y `GET /gymnastic-progress/user/:userId` ya validan que userId pertenezca al gym del requester. Devuelven 404 si no. Fix por backend-dev.
- El aislamiento depende SOLO del JWT_SECRET — si se filtra ese secret, el aislamiento colapsa
- La superficie de ataque es solo el `JWT_SECRET` en producción (diseño aceptable pero hay que auditarlo)
- `gymId` en body de requests nunca sobreescribe el `gymId` del token (confirmado en plans, class-types)
- Nuevo endpoint DELETE /bookings/:bookingId/admin también protegido correctamente (removeStudentByAdmin filtra por class.gymId)

**Suites rojas o amarillas**:
- Stripe sandbox: webhook OK, falta pago real contra sandbox
- Todo lo demás de QUALITY.md sigue en rojo

**Bugs reportados (nuevo 2026-05-07) — TODOS CERRADOS 2026-05-09**:
- `[BUG-SECURITY][CERRADO]` `POST /payments/callback/kushki`: Kushki deshabilitado → ahora lanza `'Pasarela Kushki no habilitada para este gimnasio'` en línea 802 de payments.service.ts. Verificado en código.
- `[BUG][CERRADO 2026-05-09]` `POST /payments/callback/kushki`: mapeo 400→401 para "no tiene formato JWT" corregido. `includes('no tiene formato')` agregado en payments.routes.ts línea 283.
- `[BUG-SECURITY][CERRADO]` `POST /payments/callback/payu`: `if (!sign) throw new Error('Falta firma PayU')` en línea 685 de payments.service.ts. Firma siempre requerida.
- `[BUG-SECURITY][CERRADO]` `POST /payments/callback/payu`: `Promise.all([getGym(gymId), getUser(userId, gymId)])` en línea 671 de payments.service.ts. userId validado contra gymId.

**Bugs reportados (nuevo 2026-05-06) — TODOS CERRADOS 2026-05-09**:
- `[BUG-SECURITY][CERRADO]` `POST /payments/callback/flow`: `Promise.all([getGym(gymId), getUser(userId, gymId)])` en línea 486 de payments.service.ts. userId validado contra gymId.
- `[BUG][CERRADO 2026-05-09]` `handleKhipuCallback`: `cfg.secret ?? ''` en línea 599 de payments.service.ts. TypeError eliminado.

**Bugs reportados (previos)**:
- `[BUG-FLAKY][CERRADO]` autorenew Caso 24 — RESUELTO definitivamente por backend-dev 2026-05-05. Fix raíz: falta de `orderBy` en `findMany` de autorenew hacía que el orden de Postgres fuera no determinístico → los `mockResolvedValueOnce` se consumían en orden incorrecto. Fix: (1) `orderBy: { createdAt: 'asc' }` en `runAutoRenewJob` del test y en `cron.ts`; (2) Caso 24 invertido: m2 (falla) creada antes que m1 (éxito) + delay 5ms entre creaciones + mocks en el orden correcto (fallo primero, éxito segundo). 528/528 estable en 8 runs paralelos.
- `[BUG-SECURITY][CERRADO]` POST /users expone passwordHash en respuesta — RESUELTO por backend-dev 2026-05-04. Fix: helper `sanitizeUser` en users.service.ts aplicado a listUsers, getUserById, createUser, updateUser.

**Hallazgos de comportamiento documentados**:
- (2026-05-04) `activateMembership` hace `updateMany` poniendo TODAS las membresías ACTIVE/TRIAL del usuario en INACTIVE antes de crear la nueva. Diseño intencional (solo una activa), no es bug.
- (2026-05-04) `activateMembership` solo extiende desde membresía con `endsAt > now`. Una membresía vencida (endsAt < now) en status ACTIVE no se usa para extensión — startsAt cae a now. Verificado con Caso 7.
- (2026-05-04) `activateMembership` no valida gymId del plan vs. gymId del user — esa validación la hace el caller (el webhook handler). La función es de bajo nivel.
- (2026-05-04) `bookClass` con booking CANCELLED previo lo reactiva a CONFIRMED en vez de crear uno nuevo (upsert implícito). Comportamiento correcto pero poco obvio — el frontend puede reutilizar el registro existente.
- (2026-05-04) `cancelBooking` de un booking WAITLIST ejecuta código de cancelación normal pero NO llama a `promoteFromWaitlist` (solo lo hace si `booking.status === 'CONFIRMED' || 'PENDING_CONFIRM'`). Correcto y verificado.
- (2026-05-04) `waitlistConfirmEnabled=true` → al promover se pone PENDING_CONFIRM con deadline. `waitlistConfirmEnabled=false` → pasa directo a CONFIRMED. Ambas ramas testeadas.

**Cobertura por módulo (post refresh token)**:
- `auth` — 100% impl, 39 tests integration ✅ (18 base + 21 refresh/logout)
- `wod` — 95% impl, 26 tests unit ✅ (calculateLoad) + 45 tests integration ✅ (wod.routes.ts completo)
- `payments` (Stripe webhook) — 12 tests ⚠️. activateMembership: 20 tests ✅.
- `payments` (firmas entrantes MP/Khipu/Kushki/MACH) — 27 tests ✅
- `payments` (transferencia bancaria) — 23 tests ✅
- `payments` (auto-renovación / cron) — 27 tests ✅
- `payments` (CRUD: history/revenue/gateways/my-memberships/auto-renew/manual/checkout/checkout-self) — 54 tests ✅
- `multitenancy` — 24 tests cross-module ✅
- `classes` (ClassType CRUD + Class instancias CRUD) — 42 tests ✅
- `classes` (bookClass/cancelBooking/waitlist/ventanas) — 31 tests ✅
- `plans/memberships` — 20+49=69 tests ✅
- `users` — 45 tests integration ✅
- `gyms` — 53 tests integration ✅
- `analytics/rms + gymnastic-progress` — 39 tests integration ✅
- `analytics/ia retención + proyecciones` — 22 tests integration ✅ (NUEVO 2026-05-07)
- `seed benchmarks` — 20 tests ✅

**Próximas 2 prioridades**:
1. Tests sandbox Flow/Khipu/MP en coordinación con payments-specialist
2. Tests sandbox Fintoc Pay (coordinado con payments-specialist)

**Hallazgo refresh token (2026-05-05)**:
- `revokeRefreshToken` es 100% idempotente: no lanza si token ya revocado, no existe, o es de otro usuario. El 200 de logout es siempre garantizado con JWT válido.
- `rotateRefreshToken` usa `$transaction` — la revocación del token viejo y la creación del nuevo son atómicas. No hay ventana de race condition.
- El hash SHA-256 de los raw tokens (en `hashToken`) hace que los tokens en DB nunca sean reversibles. Los tests verifican el hash directamente consultando DB con `findUnique({ where: { tokenHash } })`.
- `onDelete: Cascade` en `RefreshToken.userId` permite borrar usuarios en tests sin limpiar tokens primero.

---

## payments-specialist

**2026-12-24 — PR #164 a #167 mergeados a `master`: Flow en producción desbloqueado y arreglos de soporte**. Modo directo (sin `security`, pendiente antes de abrir Flow a más gimnasios). Causa raíz del «No se pudo contactar a Flow»: `PUBLIC_API_URL` no estaba definida en Railway, la API mandaba `urlConfirmation=http://localhost:3001/...` y el firewall de Flow responde `403 Forbidden` en HTML (reproducido con claves falsas; con URL pública responde JSON). El sandbox de Flow (`sandbox.flow.cl`) hoy redirige a `web.flow.cl` y `/app/web/misDatos.php` da 404: se prueba en producción con un plan de $350.
- **#166** (`gym-billing.service.ts`): en producción sin `PUBLIC_API_URL` no se crea la orden y responde 503; `urlReturn` pasa a `/dashboard/settings/subscription` (`/dashboard/subscription` no existe); `readFlowJson` registra estado HTTP, content-type y 300 caracteres si Flow responde algo que no es JSON; `subject` «Suscripción Tribu-Box <plan>»; en *Mi suscripción*, con `?payment=<id>`, consulta cada 3 s (máx. 45 s) y muestra confirmando/confirmado/no completado. Variable agregada a mano en Railway: `PUBLIC_API_URL=https://api-production-ff3c.up.railway.app`.
- **#167** (`superadmin.routes.ts`): editar/crear gimnasio aceptaba solo los 4 planes de sistema; con planes personalizados (`plan_<n>`, que desde #160 quedan en `Gym.subscriptionPlan`) daba 400. Ahora el slug se valida contra `FitAppPlan`.
- **#164** (web): el historial de pagos se refresca al subir el comprobante de transferencia.
- **#165** (deps): overrides/versiones por `pnpm audit` (vite >=8.3.7, mysql2 >=3.25, axios ^1.21 en web y mobile); domutils (react-native-svg) queda como excepción documentada en `pnpm-workspace.yaml`.
- **Prueba real de Flow OK (2026-12-24)**: pago de $350 con tarjeta real desde prueba5 → orden con «Suscripción Tribu-Box Prueba Flow», pago PAID, callback de Flow recibido y suscripción +30 días una sola vez, aviso «¡Pago confirmado!» al volver. Ojo de operación: cambiar el plan en *Editar gimnasio* solo cambia la etiqueta `Gym.subscriptionPlan`; la suscripción real (la que fija el monto) se cambia con el selector de la lista de Gimnasios o desde Suscripciones. Pendiente: borrar el plan «Prueba Flow (borrar)» y dejar prueba5 en Go Pro; los pagos Flow PENDING que nadie completa no expiran (solo las transferencias vencen); correr `security`; quitar el alias `/superadmin/gym-payments/flow/confirm`. Ojo: el modal cobra siempre el precio del plan actual del gym (el monto nunca viene del cliente).

**2026-12-18 — PR #163 mergeado (carga de OKIRO) y alta de alumnos sin correo**. Modo directo. `POST /users?sendWelcome=false` crea el alumno sin enviar el correo de bienvenida; `scripts/importar-alumnos-okiro.py` (simulación por defecto, `--apply` escribe) crea los planes y alumnos con contraseña temporal propia (`mustChangePassword`) y deja `okiro-contrasenas-temporales.csv` (en `.gitignore`). Carga real en producción: 8 planes y 83 alumnos (81 con plan activo), sin enviar correos; quedan 2 alumnos sin plan para revisar (Felipe Tomas Cornejo Niñoles y Valentín Debouzy). Planes Day Pass y Open Box con parámetros supuestos: corregir en la web si hace falta. Pendiente: entregar cada contraseña a su alumno y luego borrar el CSV.

**2026-12-09 — PR #158 y #161 mergeados a `master`**. Modo directo. #158: página pública `/privacidad` (`apps/web/app/privacidad/`, contacto `contacto@tribu-box.cl` por Cloudflare Email Routing, probado) y `docs/GUIA_INSTALACION_ALUMNOS.md`. #161: la pestaña Pagos de superadmin muestra el plan pagado (`GET /superadmin/gym-payments` agrega `plan: {id,name}`). Se coló `apps/mobile/qr-dev.html` por error en #161 (solo tenía una IP local); se quita del índice y se agrega al `.gitignore`.

**2026-12-06 — PR #160 mergeado a `master` (`22c392bd8`): el plan del gym no se actualizaba al pagar**. Modo directo. `activateGymSubscriptionInTx` ahora sincroniza `Gym.subscriptionPlan` (campo denormalizado que lee el listado de gimnasios); migración de datos `20261206000000_sync_gym_subscription_plan` repara los gyms desfasados. Pendiente: eliminar el alias de Flow `/superadmin/gym-payments/flow/confirm` (Cristian: lo resolvemos juntos al final).

**2026-12-04 — PR #159 mergeado a `master`: `pnpm audit` volvía a fallar (avisos nuevos)**. Modo directo. Overrides en `pnpm-workspace.yaml`: `ws@8 >=8.23.0`, `ws@7 >=7.5.14`, nuevo `cross-spawn@7 >=7.1.0` (solo tooling: Prisma CLI y Expo CLI). Audit con código 0.

**2026-11-30 — PR #157 mergeado a `master` (`a95df513d`): el pago manual de suscripción funcionaba mal ("Datos inválidos") y pedía monto a mano**. Modo directo. `gym-billing.schema.ts` (`manualGymPaymentSchema`: `planId` en vez de `amount`, `notes`/`paidAt` aceptan null y fecha sola), `registerManualGymPayment` toma el monto de `plan.priceCLP` (plan inactivo 404, gratuito o precio 0 -> 422); web `superadmin/subscriptions` elige "Plan a cobrar" y muestra monto y duración de solo lectura. Decidido por Cristian: precio fijo del plan, sin monto manual.

**2026-11-28 — PR #156 mergeado a `master`: íconos y pantalla de carga de Tribu-Box en la app móvil (versionCode 2)**. Modo directo. `apps/mobile/assets/*` (icon, adaptive icon con fondo `#141414`, notification-icon blanco sobre transparente, splash), `app.json`. Reemplaza los íconos de plantilla de Expo que salieron en el primer build.

**2026-11-26 — PR #155 mergeado a `master`: proyecto EAS vinculado a la app móvil**. Modo directo. `app.json`: `extra.eas.projectId` (`8028f4ec-...`), `owner: crisriansz`, sin permiso de micrófono; se borró `apps/mobile/package-lock.json` (obsoleto, el monorepo usa pnpm). Primer APK interno (profile `preview`) instalado y probado en un Android real el 2026-11-30.

**2026-11-25 — PR #154 mergeado a `master`: configuración de la app móvil para publicar en tiendas (salida a producción con un gym en vivo: 2026-11-30)**. Modo directo. `apps/mobile/app.json`: nombre Tribu-Box, slug/scheme `tribubox`, `cl.tribubox.app` (iOS bundleIdentifier y Android package), buildNumber 1 / versionCode 1, `ITSAppUsesNonExemptEncryption=false`. Se quitó la ubicación (plugin, permisos y dependencia `expo-location`; ningún código la usaba; la asistencia `geo` no existe en mobile). Plan: Android por APK directo (EAS preview) el 30; iOS por TestFlight si Apple aprueba la cuenta a tiempo; tiendas en paralelo. **Pendiente de Cristian**: abrir cuentas Apple Developer, Google Play Console, Expo y Firebase; correr `npx eas-cli login` y `eas init` en `apps/mobile` (escribe `extra.eas.projectId`, necesario para push). **Pendiente mío**: primer build Android (APK); revisar `apps/mobile/package-lock.json` (tracked, desfasado, riesgo de que EAS lo use en vez de pnpm); evaluar quitar `READ_MEDIA_IMAGES` tras probar subida de fotos en Android real; política de privacidad y cuenta demo para revisores. Lo pausado de cobro/bancos está en memoria `project_pending_2026_11_25_billing`.

**2026-11-25 — PR #153 mergeado a `master`: la lista de `chile-banks.ts` pasa de 18 bancos a 40 instituciones (CMF)**. Modo directo; verificada con agente `web-fetch` contra las tablas "Vigentes" de la CMF: los 18 bancos coinciden exacto; se agregan 7 cooperativas de ahorro y crédito y 15 emisores de prepago no bancarios (Mercado Pago Emisora, Tenpo Payments, etc.). Banco Security queda fuera (fusión con BICE autorizada oct-2025). Campo renombrado "Banco o institución". Decisión de Cristian: aceptar toda institución que pueda recibir una transferencia legal. Decidido por Cristian (2026-11-25): los emisores que parecen B2B (Fintoc Pagos, Pomelo Tech, Haulmer, Global Card, Inversiones LP) se DEJAN en la lista; no volver a preguntarlo. Consulta de gyms con banco escrito a mano corrida en producción: 0 filas, nadie afectado. Abierto: recordatorio semestral de la lista pospuesto (necesita conectar GitHub con `/web-setup`).

**2026-11-24 — PR #152 mergeado a `master` (`16f1d29df`): banco y tipo de cuenta como lista cerrada (bancos CMF)**. Modo directo. Aplica a la transferencia de suscripción (`superadmin/pasarelas`) y a la cuenta bancaria del gym (`dashboard/settings` > Pagos). Lista en `apps/api/src/lib/chile-banks.ts` (18 entidades vigentes según CMF, revisada 2026-11-24; valida `gym-billing.schema.ts` y `gyms.schema.ts`); opciones por `GET /superadmin/billing-gateways` (`options`) y `GET /gyms/bank-options`. Nuevo `docs/MANTENIMIENTO_PRODUCCION.md` (tareas recurrentes; backups pendientes). **Pendiente para Cristian**: correr en producción la consulta de gyms con banco escrito a mano (no se corrió antes del merge): esos gyms ven "(elige uno de la lista)" y reciben 400 al guardar la cuenta hasta elegir uno válido; si hay filas, decidir entre avisarles o una migración que convierta lo reconocible ("Banco Estado" -> "BancoEstado"). Revisión semestral de la lista (próxima ~2027-05) y recordatorio programado, aún sin crear.

**2026-11-24 — PR #151 mergeado a `master` (`5578d06db`): cobro de suscripción a gyms (Flow, Stripe por env, transferencia)**. Modo directo (sin agentes en esta sesión; `security` ya había auditado la rama el 2026-11-22). Módulos: `apps/api/src/modules/gym-billing/`, migración `20261122000000_add_billing_gateways`, web `superadmin/pasarelas` y `dashboard/settings/subscription`. Credenciales de `billingGateways` ya van **cifradas** (`lib/field-crypto.ts`; la D1 quedó resuelta). Añadido `trustProxy` de 1 salto en prod (`src/index.ts`, `hop < 1`; con `<= 1` el cliente falseaba su IP). Pre-check de duplicados en `(gateway,gatewayOrderId)` corrido en producción: 0 filas. **Pendiente para Cristian**: crear `SECRETS_ENCRYPTION_KEY` en `api` de producción (`openssl rand -base64 32`, guardarla también en el gestor de contraseñas; sin ella la API arranca normal pero falla al GUARDAR credenciales de pasarela). Retirar alias `/superadmin/gym-payments/flow/confirm` ~2026-12-06. Sin probar en sandbox real (alta de Flow); falta entrada "Cobro a gyms" en `QUALITY.md` (qa-engineer).

**2026-11-22 — Pasarelas de cobro Tribu-Box -> gyms, parte API/DB (rama `feat/gym-billing-gateways`, sin commit/push)**. Diseño: `docs/design/gym-billing-gateways.md`. Migración `20261122000000_add_billing_gateways` (aplicada en DB local con `migrate deploy`; `migrate dev` sigue roto por la shadow DB): `PlatformSettings.billingGateways Json?`, `GymSubscriptionPayment` +`reference/receiptUrl/rejectionReason/confirmedById/confirmedAt` + `@@unique([gateway, gatewayOrderId])`. Módulo nuevo `modules/gym-billing/` (resolver `billing-config.service.ts` = único punto de lectura/escritura de credenciales, listo para cifrar D1; `activation.service.ts` activación idempotente que crea fila `GymSubscription` NUEVA, D3/D5; `gym-billing.service.ts` Flow admin-initiated + confirm server-to-server, transferencia, expiración 7d D4; `gym-billing.routes.ts`). D2: Stripe de gyms solo por env (el webhook ahora crea/valida un `GymSubscriptionPayment` PENDING propio por `metadata.paymentId`, ya no hay fila placeholder EXPIRED). Fix del spread en `/superadmin/config` (lista explícita). `/superadmin/gym-payments/flow/create` eliminado; `/superadmin/gym-payments/flow/confirm` queda como alias hasta ~2026-12-06 (borrar entonces). `/manual` activa de verdad y valida gym+plan; `/refund` exige PAID. Comprobantes en `/uploads/gym-billing/<gymId>/<file>` (ruta nueva en `media.routes.ts`: SUPER_ADMIN ve todos, ADMIN solo su gym). Tests: `gym-billing/__tests__/gym-billing.integration.test.ts` (50) + 3 en `secrets.test.ts`; suite completa 1310/1310, `tsc --noEmit` limpio. Pendiente: web (orquestador), security antes de deploy (endpoint público nuevo + upload + credenciales), D1 cifrado, email de notificación (fase 2), retirar alias Flow, sondear idempotencia de Flow en sandbox real (bloqueado por alta de Flow). Para qa-engineer: agregar "Cobro a gyms (Flow/transferencia/Stripe env)" a QUALITY.md: cubierto por tests de integración, sin sandbox real.

**Última actuación**: 2026-10-31 — hallazgo QA H02 del recorrido de conciliación (`qa/reports/2026-10-31-0801/conciliacion.md`, S3): `GET /payments/fintoc/movements` no validaba `status`/`limit`/`offset` con Zod — con `status=ALGO_INVALIDO`, `limit=abc` u `offset=-1` el `where.reconciliationStatus = status` crudo y el `parseInt` sin chequeo llegaban hasta Prisma, que devolvía su error nativo (con ruta absoluta del archivo del server) directo al cliente en el catch genérico `{ error: err.message }`. Cerrado.

**[BUG-S3][CERRADO 2026-10-31] `GET /payments/fintoc/movements` sin validación Zod en query params → filtraba error crudo de Prisma**: agregado `listBankMovementsSchema` en `payments.schema.ts` (`status: z.enum(['PENDING','MATCHED','CONFIRMED','REJECTED','MANUAL'])`, `limit`/`offset` con `z.coerce.number()` — necesario porque llegan como string desde query string — `limit` acotado a 1-100, `offset` >= 0, ambos opcionales). La ruta ahora hace `safeParse(request.query)` y devuelve `400 { error: 'Datos inválidos', details: parsed.error.flatten() }` antes de llamar a `listBankMovements`, mismo patrón `safeParse` que ya usan `confirmTransferSchema`/`rejectTransferSchema` en este archivo y que usa el resto del repo (`auth.routes.ts`, `gyms.routes.ts`, `users.routes.ts`). Con el valor ya validado, la query a Prisma nunca se ejecuta con basura, así que el error crudo deja de poder escapar por esa vía.

**Nota para el enum `ReconciliationStatus`**: el schema Prisma (`prisma/schema.prisma`) tiene 5 valores (`PENDING`, `MATCHED`, `CONFIRMED`, `REJECTED`, `MANUAL`), no 4 — confirmé contra el schema real antes de escribir el enum de Zod, el ticket original solo mencionaba 4.

**Test nuevo**: 4 tests agregados al describe existente `Fintoc: GET /api/payments/fintoc/movements — filtros, paginación, cross-gym` en `fintoc.integration.test.ts` — `status` inválido, `limit` no numérico, `offset` negativo, `limit` fuera de rango (>100), todos esperando 400 con `error: 'Datos inválidos'`; el primer test además hace asserts explícitos sobre el body crudo (`res.payload`) para confirmar que no aparece `PrismaClientValidationError`, ningún patrón de stack trace (`at ... (...:N:N)`) ni rutas absolutas del server. Archivo completo: 70/70 verde. Suite completa del repo: 1251/1251, `tsc --noEmit` limpio.

**Archivos tocados**: `apps/api/src/modules/payments/payments.schema.ts` (+`listBankMovementsSchema`), `apps/api/src/modules/payments/payments.routes.ts` (ruta `GET /payments/fintoc/movements`, ~línea 498), `apps/api/src/modules/payments/__tests__/fintoc.integration.test.ts` (+4 tests en Suite 5).

**Para qa-engineer**: actualizar `QUALITY.md` — hallazgo H02 del recorrido `2026-10-31-0801` (conciliación) cerrado y verificado con tests de los 3 parámetros inválidos (`status`, `limit`, `offset`) más chequeo explícito de que no se filtra ningún detalle interno del servidor en el body de error.

---

**Actuación anterior**: 2026-10-31 — hallazgo QA H02 (`qa/reports/2026-10-30-2300/alumno-api.md`, S3): `POST /payments/transfer/receipt` sin `Content-Type: multipart/form-data` devolvía 406 con el stack trace completo de `@fastify/multipart` (rutas absolutas del filesystem, `payments.routes.ts:372`) en el body. Cerrado.

**[BUG-S3][CERRADO 2026-10-31] `await (request as any).file()` fuera del `try/catch` del handler → fuga de stack trace**: `@fastify/multipart` lanza una excepción (no devuelve `undefined`) cuando la request no es multipart, y ese `await` estaba antes del `try` que envuelve el resto del endpoint — el error se escapaba al error handler global de Fastify sin recortar el detalle interno. Fix: el `await (request as any).file()` ahora está en su propio `try/catch` que devuelve `{ error: 'No se recibió archivo' }` con 400 (mismo mensaje que ya usa la línea siguiente para el caso `data` vacío, por consistencia). No se tocó la lógica de validación de MIME ni el resto del endpoint.

**Test nuevo**: 1 test agregado al describe existente `Transfer: POST /api/payments/transfer/receipt (multipart upload)` en `transfer.integration.test.ts` — request sin `content-type` multipart → 400 con mensaje limpio, y asserts explícitos de que el body no contiene `\.ts:\d+`, `node_modules` ni rutas `/home/`. Archivo completo sigue verde. Suite completa del repo: 1238/1238, `tsc --noEmit` limpio.

**Archivos tocados**: `apps/api/src/modules/payments/payments.routes.ts` (ruta `POST /payments/transfer/receipt`, ~línea 370), `apps/api/src/modules/payments/__tests__/transfer.integration.test.ts` (+1 test).

**Para qa-engineer**: actualizar `QUALITY.md` — hallazgo H02 del recorrido 2026-10-30-2300 cerrado y verificado. Con esto quedan cerrados H01 y H02 de ese recorrido en `payments/`; no quedan hallazgos S1/S2/S3 abiertos en este módulo de esa ronda.

---

**Actuación anterior**: 2026-10-30 — hallazgo QA H01 (`qa/reports/2026-10-30-2300/alumno-api.md`, S2): doble `POST /payments/transfer/receipt` concurrente (doble tap o retry de red) para el mismo alumno+plan creaba dos membresías `PENDING_REVIEW` duplicadas con las mismas fechas, sin ninguna señal de duplicado para el admin. Cerrado.

**[BUG-S2][CERRADO 2026-10-30] `submitTransferReceipt` sin ningún lock/chequeo previo → doble comprobante duplicaba la membresía**: a diferencia de `confirmTransfer`/`rejectTransfer` (ya arreglados el 2026-10-30, ver abajo), `submitTransferReceipt` no tenía ningún chequeo antes del `create` — dos requests concurrentes para el mismo `userId`+`planId` devolvían 201 las dos, con dos membresías `PENDING_REVIEW` distintas, mismo `startsAt`/`endsAt`. Si el admin confirmaba ambas por error, el alumno quedaba con dos períodos pagados/registrados encimados. Fix: mismo patrón de advisory lock que `bookClass`/`confirmPendingBooking` en `classes.service.ts` — dentro de `prisma.$transaction`, `SELECT pg_advisory_xact_lock(hashtext(userId+':'+planId))` serializa las requests concurrentes, y dentro de la transacción se chequea si ya existe una `PENDING_REVIEW` para ese `userId`+`planId` antes de crear. Si existe, lanza `"Ya tienes una transferencia pendiente de revisión para este plan"` (capturado por el wrapper genérico de la ruta → 400, igual que el resto de errores de este endpoint). La segunda request concurrente pierde la carrera con ese mensaje claro; la primera crea normalmente. También bloquea el caso secuencial (no solo el concurrente): mientras haya una `PENDING_REVIEW` sin resolver para ese alumno+plan, no se puede subir otro comprobante — el admin tiene que confirmar o rechazar la existente primero.

**Efecto colateral del fix sobre tests preexistentes**: varios tests de `transfer.integration.test.ts` escritos antes de este fix dejaban a propósito (o por efecto secundario de un 403/400 esperado) membresías `PENDING_REVIEW` sin resolver para `memberAId`+`planId`, y el siguiente test del archivo creaba otra sin problema porque no había ningún chequeo. Con el fix, eso ahora es exactamente el bug que se está cerrando — tuve que agregar un helper `clearPendingTransfersForMemberA()` y llamarlo antes de cada creación de comprobante "nuevo" en los tests afectados, para que cada test siga partiendo de un estado limpio sin depender de leftovers de otros tests. Ningún test cambió su intención original.

**Tests nuevos**: 2 describes agregados a `transfer.integration.test.ts` (Suite 11, "Bug 4") — uno llamando `submitTransferReceipt()` directo con `Promise.allSettled` (2 concurrentes para mismo userId+planId → solo 1 fulfilled, 1 rejected con el mensaje claro, y un segundo test que confirma que el bloqueo también aplica secuencial, no solo en carrera), y uno a nivel HTTP con `app.inject` + multipart real (2 `POST /transfer/receipt` concurrentes, mismo token, mismo plan → un 201 y un 400). Archivo completo: 35/35 verde. Suite completa del repo: 1232/1232, `tsc --noEmit` limpio.

**Archivos tocados**: `apps/api/src/modules/payments/payments.service.ts` (`submitTransferReceipt`, ~línea 1162), `apps/api/src/modules/payments/__tests__/transfer.integration.test.ts` (+2 describes nuevos, + helper `clearPendingTransfersForMemberA` + ajustes puntuales en ~10 tests preexistentes para no chocar con el nuevo chequeo).

**Para qa-engineer**: actualizar `QUALITY.md` — hallazgo H01 del recorrido 2026-10-30-2300 cerrado y verificado con test de concurrencia real (advisory lock). Mismo patrón de doble-submit que ya estaba resuelto en reservas (`bookClass`) ahora también en transferencias.

---

**Actuación anterior**: 2026-10-30 — 3 bugs de **transferencia bancaria** (`payments.service.ts`/`payments.routes.ts`) encontrados por qa-explorer (ficha `qa/charters/pagos.md`, gym `qa-box-norte`), diagnosticados por el orquestador, corregidos y verificados en vivo contra la API real. Los 3 cerrados.

**[BUG-S3][CERRADO 2026-10-30] `confirmTransfer`/`rejectTransfer` no eran atómicos (race condition)**: el guard `if (membership.transferStatus !== 'PENDING_REVIEW') throw ...` era un check-then-act clásico — dos `PATCH .../confirm` (o `/reject`) concurrentes sobre la misma transferencia pasaban los dos el chequeo antes de que ninguno escribiera, devolviendo 200 OK las dos veces (doble recálculo de `nextMembershipPeriod`, doble email). Fix: el chequeo de estado y el primer `data` ahora van juntos en un `prisma.membership.updateMany({ where: { id, transferStatus: 'PENDING_REVIEW' }, data: {...} })` atómico (mismo patrón que `confirmPendingBooking` en `classes.service.ts` y `completeCheckout` en este mismo archivo) — si `count === 0`, ya lo procesó otro request, se tira "Esta transferencia ya fue procesada" sin tocar nada más. En `confirmTransfer` el claim solo marca `transferStatus: 'CONFIRMED'`; el resto de los campos (status ACTIVE, paidAt, startsAt/endsAt, deactivar membresías previas) se escriben después, solo si el claim se ganó. En `rejectTransfer` el claim ya incluye todos los campos finales (no necesita cálculo previo). Verificado en vivo con 2 `curl` en paralelo contra la misma transferencia real (`qa-box-norte`, member3): una devolvió 200 (`ACTIVE`/`CONFIRMED`), la otra 400 `"Esta transferencia ya fue procesada"`. Test nuevo con `Promise.all` de 2 requests concurrentes (confirm y reject) en `transfer.integration.test.ts`, con `vi.mock` de `lib/email` para además confirmar que el email solo se manda una vez.

**[BUG-S3][CERRADO 2026-10-30] El alumno nunca se enteraba de que le rechazaron la transferencia**: `rejectTransfer` no mandaba ningún email, a diferencia de `confirmTransfer`. Fix: nueva función `sendPaymentRejection(gymId, { memberName, memberEmail, planName, reason })` en `apps/api/src/lib/email.ts` (mismo patrón que `sendPaymentConfirmation`: `wrapInLayout` + `escapeHtml`, incluye el motivo si se proporcionó), llamada desde `rejectTransfer` con `.catch(() => {})` para no romper el flujo si el envío falla. Verificado en vivo: `PATCH /transfer/:id/reject` con `reason` real contra `qa-box-norte` (member5/Rita Rechazo) generó un preview de Ethereal real (`[Email] Payment rejection preview: ...`) con el nombre del alumno y el motivo exacto en el HTML.

**[BUG-S3][CERRADO 2026-10-30] Sin validación Zod en confirm/reject → fuga de stack trace de Prisma**: `{ notes }`/`{ reason }` del body iban directo a Prisma sin tipar — un body con tipo incorrecto (ej. `{"reason": {"a":1}}`) daba 400 pero con el stack trace completo de Prisma (ruta absoluta del archivo, nombres de columnas internas) en el body de la respuesta. Fix: `confirmTransferSchema`/`rejectTransferSchema` (`z.object({ notes/reason: z.string().max(500).nullish() })`) agregados a `payments.schema.ts`, con el mismo patrón `safeParse` + `{ error: parsed.error.flatten() }` que ya usan el resto de los endpoints de este archivo (ej. `fintocLinkSchema`). Verificado en vivo: `{"notes": {"a":1}}` y `{"reason": 12345}` → ambos 400 con `fieldErrors` genérico de Zod, sin ninguna ruta `.ts` ni rastro de Prisma en la respuesta.

**Tests nuevos**: 7 agregados a `apps/api/src/modules/payments/__tests__/transfer.integration.test.ts` (32 tests en el archivo, todos verdes) — 2 de concurrencia (confirm/reject), 2 de email de rechazo (contenido + que un fallo de envío no rompe el 200), 3 de validación Zod (confirm inválido, reject inválido, body vacío sigue funcionando). Suite completa del repo: 1225/1226 — el único rojo (`classes.integration.test.ts` Caso 35b) es preexistente y no relacionado (confirmado reproduciéndolo igual con `git stash` antes de mis cambios). `tsc --noEmit` limpio.

**Archivos tocados**: `apps/api/src/modules/payments/payments.service.ts` (`confirmTransfer`/`rejectTransfer`, líneas ~1202-1278), `apps/api/src/modules/payments/payments.routes.ts` (rutas confirm/reject, ~407-429), `apps/api/src/modules/payments/payments.schema.ts` (2 schemas nuevos), `apps/api/src/lib/email.ts` (`sendPaymentRejection` nueva), `apps/api/src/modules/payments/__tests__/transfer.integration.test.ts` (+7 tests).

**Para qa-engineer**: actualizar `QUALITY.md` sección Pasarelas/Transferencia bancaria — los 3 bugs S3 reportados por qa-explorer en `qa/charters/pagos.md` quedan cerrados y verificados en vivo contra `qa-box-norte`. No se tocó mobile (pendiente aparte, ya anotado por el orquestador: `PlanesScreen.tsx`/`ProfileScreen.tsx` no muestran `transferStatus`/`paymentNotes`).

---

**Actuación anterior**: 2026-10-22 — Auditoría a fondo de Flow **por-gym** (alumno paga al gym con sus propias credenciales Flow, NO confundir con `superadmin/gym-payments.routes.ts` que es el Flow de plataforma con `FLOW_API_KEY`/`FLOW_SECRET_KEY` globales — ese no se tocó) antes de que un gym real empiece a cobrar. 1 bug crítico encontrado y corregido. 1206/1206 tests del repo sin regresiones.

**[BUG-CRÍTICO][CERRADO 2026-10-22] Callback de Flow nunca se habría procesado en producción (415)**: Flow llama a `urlConfirmation` con `Content-Type: application/x-www-form-urlencoded` (confirmado con el código real de Flow — todas sus integraciones de referencia leen `$_POST['token']`), pero Fastify solo tenía registrado un parser para `application/json` (en `index.ts`, para Stripe). Sin parser para ese content-type, Fastify responde **415 antes de llegar a la ruta** — `handleFlowCallback` nunca se ejecutaba. Verificado reproduciendo el 415 real con un Fastify mínimo y confirmando que la suite existente de Flow (16/17 tests previos) nunca lo detectó porque usaba `app.inject({ payload: {...} })`, que `light-my-request` serializa como JSON por defecto, no como Flow realmente lo manda. **Fix**: `app.addContentTypeParser('application/x-www-form-urlencoded', ...)` agregado DENTRO de `paymentRoutes` (`payments.routes.ts`), no en `index.ts` — confirmé con un repro aislado que el parser queda encapsulado al plugin de pagos (Fastify no lo propaga a otros módulos), así que no hizo falta tocar nada fuera de `modules/payments`. Test de regresión nuevo que manda `payload: 'token=...'` con el header real y verifica 200 + membresía activada, más un test que prueba que una ruta fuera de `paymentRoutes` sigue devolviendo 415 (aislamiento confirmado). Esto probablemente afecta también a Khipu/PayU/OpenPay (mismo patrón de confirmación por POST clásico), pero el pedido era auditar solo Flow — no se tocó nada de esos gateways, dejo la sospecha anotada para cuando toque su turno en el plan de cierre.

**[BUG-MENOR][CERRADO 2026-10-22] `commerceOrder` de Flow podía colisionar**: `commerceOrder = gymId.slice(0,8) + '-' + Date.now()` solo tiene resolución de milisegundo. Flow exige `commerceOrder` único por comercio (apiKey) — dos checkouts del mismo gym en el mismo milisegundo (doble click, retry de red) colisionarían y Flow rechazaría el segundo con un error confuso para el alumno, aunque sin riesgo de datos corruptos (el error ocurre antes de `recordCheckout`, no deja estado fantasma). Fix: sufijo random de 4 bytes hex agregado al `commerceOrder`. Test nuevo: 2 checkouts en paralelo del mismo gym → `commerceOrder` distintos.

**Verificado SÓLIDO, sin cambios (ya estaba bien antes de esta auditoría)** — el diseño actual con tabla `PaymentCheckout` (server-side, creada en el checkout con `gymId`/`userId`/`planId` del JWT) ya resuelve los puntos más peligrosos del checklist:
1. **Autenticidad del pago**: `handleFlowCallback` NUNCA confía en el body del callback más que para extraer el `token` opaco — llama server-to-server a `payment/getStatus` de Flow firmado con el `apiKey`/`secretKey` del gym correcto (resuelto por `checkout.gymId`, no por nada que mande el cliente) y exige `status === 2`. No hay forma de falsificar una confirmación sin que Flow realmente confirme el pago.
2. **Idempotencia**: `completeCheckout` hace un reclamo atómico (`updateMany` con `completedAt: null` como filtro) antes de activar la membresía — dos callbacks simultáneos o duplicados no generan doble membresía. Si `activateMembership` falla a mitad de camino, el reclamo se libera (`completedAt: null` de nuevo) para que el reintento de Flow pueda procesar bien, sin dejar estado fantasma.
3. **Multi-tenancy**: `gymId`/`planId`/`userId` del body del callback se ignoran por completo — todo sale de `checkout.gymId/userId/planId`, grabado en el checkout al crearlo (con el `gymId` del JWT, nunca del cliente). Test existente lo prueba explícitamente ("gymId/planId/userId del body se ignoran").
4. **Monto**: `assertPaidAmount` compara el monto que informa Flow contra `checkout.amountCents` (del plan real, al momento del checkout) con tolerancia <1 unidad mayor. Cubierto por test.
5. **Sandbox por gym**: `cfg.sandbox` se lee de `Gym.paymentGateways.flow` en cada llamada (checkout y callback) — no hay flag global que mezcle gyms. En el panel web (`apps/web/app/dashboard/settings/page.tsx`), el checkbox de sandbox siempre tiene default `true` (tanto al crear como al cargar config existente con `gw.flow?.sandbox ?? true`), así que un gym nuevo nunca cae en producción real sin marcarlo explícitamente.
6. **Errores**: si Flow API falla (red, 5xx) o el gym deshabilita Flow a mitad de camino, el checkout queda intacto (nunca se reclama) y Flow puede reintentar sin duplicar ni perder el pago.

**Gaps conocidos, no corregidos a propósito (fuera del mandato de esta auditoría, pedir si se quiere resolver)**:
- No se verifica la **moneda** que devuelve Flow en `getStatus`, solo el monto numérico — no agregué ese check porque no tengo forma de confirmar el nombre exacto del campo contra un sandbox real sin arriesgar falsos rechazos de pagos válidos. **Pendiente de prueba manual de Cristian** (ver abajo).
- `urlReturn` (redirect del navegador tras pagar) no lleva `?token=` en la URL — Flow redirige el navegador con POST, no GET, así que la página de éxito en web no puede leer el token de la query string. Esto es UX (web-dev), no seguridad: la confirmación real del pago sucede por el `urlConfirmation` server-to-server, independiente de este redirect. Dejo anotado para que Cristian lo pruebe manualmente — puede verse como "pago exitoso pero la pantalla no confirma nada claro".
- No existe tabla `PaymentAttempt`/log de auditoría (regla de oro #7 del rol) para ningún gateway, incluido Flow — es un gap transversal de diseño, no algo que se haya introducido ahora. No lo resolví porque el pedido era auditar Flow específicamente, no rediseñar logging; lo marco para cuando el plan de cierre llegue al resto de pasarelas.
- No hay límite/expiración de `PaymentCheckout` abandonados (alumno nunca paga) — solo crecimiento de tabla, no riesgo de seguridad.

**Archivos tocados**: `apps/api/src/modules/payments/payments.routes.ts` (parser form-urlencoded scoped al plugin), `apps/api/src/modules/payments/payments.service.ts` (`commerceOrder` con sufijo random), `apps/api/src/modules/payments/__tests__/flow.integration.test.ts` (+3 tests: callback real con content-type correcto, aislamiento del parser, colisión de `commerceOrder` en paralelo). Sin cambios de schema, sin tocar `superadmin/gym-payments.routes.ts`.

**Pendiente para Cristian, antes de activar Flow con plata real de un gym**:
1. Confirmar que `BACKEND_URL` está seteado en Railway al dominio público real de la API (`https://api.tudominio.com`, HTTPS, alcanzable por Flow) — si falta o apunta a localhost, Flow nunca podrá llamar al `urlConfirmation` aunque el código ya esté bien. Ver `.env.example` línea 18.
2. Probar el flujo end-to-end con una cuenta Flow real en modo sandbox: crear checkout desde un gym de prueba, pagar con tarjeta de prueba de Flow, confirmar que la membresía se activa sola (sin intervención manual) y que el status real que vuelve `getStatus` tiene la forma esperada (en particular, si existe un campo de moneda, para que yo pueda agregar el check que dejé pendiente arriba).
3. Repetir el pago con una tarjeta que Flow rechaza (status 1/3) y confirmar que no se activa nada y que el error mostrado al alumno es razonable.
4. Verificar visualmente qué ve el alumno en `urlReturn` tras pagar (dado el gap de arriba, puede no decir nada claro) — decidir si hace falta un fix en web (fuera de mi alcance).
5. Antes de dar por "listo para producción" las demás pasarelas chilenas (Khipu, PayU, OpenPay) que puedan compartir el mismo patrón de confirmación por POST-formulario, pedirme auditarlas puntualmente — por ahora ya quedan cubiertas por el mismo parser (al estar en el mismo plugin), pero no verifiqué el resto de su checklist de cierre en esta sesión.

**Pasarelas en estado real del código** (histórico, sin cambios salvo lo de arriba):

**Pasarelas en estado real del código**:
- Stripe: código completo + auto-renovación + webhook. Tests de integración: 12/12 verdes.
- Mercado Pago: completo. **Validación firma x-signature HMAC-SHA256 IMPLEMENTADA.** 401 si secret configurado y firma ausente/inválida.
- Transferencia bancaria: completo. 23 tests verdes.
- Khipu: completo. **Validación firma x-khipu-signature HMAC-SHA256 IMPLEMENTADA.** 401 si secret configurado y firma ausente/inválida.
- Flow: completo (checkout + callback con HMAC en requests salientes). Sin tests de webhook entrante.
- PayU: completo (checkout + callback con MD5 firma). Sin tests.
- Kushki: completo. **Validación x-kushki-token JWT IMPLEMENTADA (presencia + formato + merchantId).** 401 si gym tiene privateMerchantId y token ausente/inválido. Verificación criptográfica completa queda pendiente (requiere clave pública Kushki).
- OpenPay: completo (callback es GET redirect del navegador, no tiene firma — diseño correcto). Sin tests.
- MACH Business: completo. **Validación Authorization Bearer webhookSecret IMPLEMENTADA.** 401 si gym tiene webhookSecret y token ausente/inválido. Comparación con timingSafeEqual.
- PayPal: NO existe en el código.
- **Fintoc (conciliación): IMPLEMENTADO 2026-05-05.**

**Validación de firma entrante (2026-05-05 — segundo turno)**:
- `validateMercadoPagoSignature(xSignature, xRequestId, notificationId, secret)` — parsea `ts=<ts>,v1=<hash>`, construye template `id:<id>;request-id:<req-id>;ts:<ts>`, verifica HMAC-SHA256. Si no hay secret configurado, pasa (sin rechazar). Si hay secret y falta firma → 401.
- `validateKhipuSignature(xKhipuSignature, rawBody, secret)` — HMAC-SHA256 del raw body. Si gym tiene `cfg.secret`, la firma es obligatoria.
- `validateKushkiToken(xKushkiToken, expectedMerchantId)` — verifica presencia, formato JWT (3 segmentos), decodifica payload y verifica merchantId. Firma criptográfica completa pendiente (requiere clave pública Kushki no expuesta en sandbox).
- `validateMachWebhookToken(authorizationHeader, webhookSecret)` — verifica Bearer token vs webhookSecret con `crypto.timingSafeEqual`. Si gym tiene `cfg.webhookSecret`, es obligatorio.
- vitest.config.ts: agregado `include: ['src/**/*.test.ts', ...]` y `exclude: ['dist/**']` para evitar error CJS preexistente al correr los tests compilados. **549/549 pasando.**

**Fintoc Payments (Pay by Bank) — implementado (2026-05-06)**:
- Schema: enum `FintocPayStatus` (PENDING|SUCCEEDED|FAILED|EXPIRED) + modelo `FintocPaymentIntent` (fintocIntentId @unique, relación Gym). Migración `20260507012707_add_fintoc_payment_intent` aplicada.
- Service: `createFintocPayCheckout` (llama API Fintoc, persiste intent PENDING), `getFintocPayStatus` (lookup por fintocIntentId + guard userId), `handleFintocPayWebhook` (HMAC-SHA256 rawBody, idempotencia por status, activa membresía, envía email).
- Routes: `POST /payments/checkout/fintoc-pay` (authenticate), `GET /payments/fintoc-pay/status/:paymentIntentId` (authenticate), `POST /payments/webhook/fintoc-pay` (sin auth, 401 si firma inválida).
- Config per-gym: `paymentGateways.fintocPayments { enabled, secretKey, webhookSecret, currency }`.
- Typecheck: 0 errores. Tests: 645/645 sin regresiones.
- Gotcha: `prisma.fintocPaymentIntent` se accede via `(prisma as any)` porque el cliente generado necesita regenerarse tras la migración en entornos de CI — en runtime funciona correctamente.

**Fintoc — implementado (2026-05-05)**:
- Schema: tablas `FintocLink` (1:1 por gym, upsert) y `BankMovement` (idempotencia por `fintocMovementId`).
- Migración: `20260505195857_add_fintoc` aplicada.
- Service: `saveFintocLink`, `getFintocStatus`, `importFintocMovements`, `runMatcher`, `listBankMovements`, `confirmBankMovement`, `rejectBankMovement`, `handleFintocWebhook`.
- Matcher 2 fases: Fase 1 `exact_rut` (confirma automáticamente), Fase 2 `amount_only` (±72h, solo marca MATCHED, requiere revisión humana).
- Endpoints: POST /payments/fintoc/link, GET /payments/fintoc/status, POST /payments/fintoc/sync, GET /payments/fintoc/movements, PATCH /payments/fintoc/movements/:id/confirm, PATCH /payments/fintoc/movements/:id/reject, POST /payments/webhook/fintoc.
- Webhook Fintoc: valida HMAC-SHA256 con secret por gym (`paymentGateways.fintoc.webhookSecret`) o fallback a `FINTOC_WEBHOOK_SECRET` global. gymId viene en el payload.
- MVP: no llama API real Fintoc. El frontend usa el Widget y envía movimientos al backend.
- Build TypeScript: 0 errores. Tests: 549/549 verdes (sin regresiones).

**Bugs encontrados y corregidos (2026-04-30)**:
1. `@fastify/rawbody` no existe en npm. CORREGIDO: `addContentTypeParser` con `parseAs: 'buffer'` en `index.ts`.
2. Body vacío en webhook → 500. CORREGIDO: parser devuelve `null`.

**Foco pendiente para qa-engineer**: E2E del flujo alumno-reserva-WOD. Tests de sandbox Fintoc Pay cuando payments-specialist los tenga en sandbox real.

---

## architect

**2026-11-22 — Diseño pasarelas de cobro Tribu-Box -> gyms** (PROPUESTO, sin implementar): `docs/design/gym-billing-gateways.md`. `PlatformSettings.billingGateways` (Json, fallback a env), campos nuevos en `GymSubscriptionPayment` + unique (gateway, gatewayOrderId), Flow iniciado por admin del gym con confirm idempotente, transferencia con comprobante confirmada por superadmin. Hallazgos: `/superadmin/config` filtraría secretos por spread; Flow confirm actual sin idempotencia ni activación real; renovación reutiliza fila de suscripción (pierde días/plan). Tocará: schema, `lib/secrets.ts`, `superadmin/{config,gym-payments}.routes.ts`, módulo nuevo `gym-billing`, `gyms.routes.ts`, web superadmin/config y suscripción del gym; Stripe en payments -> payments-specialist. Siguiente: responder decisiones abiertas D1-D5, luego implementar fases 1-2 en modo directo, payments-specialist fase 3, qa-engineer y security antes de deploy.

**Última actuación**: 2026-10-04 — Diseño + implementación de cascade delete para `DELETE /superadmin/gyms/:id/permanent` (hallazgo QA H04, `qa/reports/2026-10-02-1141-staging/superadmin.md`).

**Diseños vigentes pendientes de implementar**:
- `calculateLoad(rm, porcentaje, redondeo)` — RESUELTO.
- Campo `weightRounding` en modelo Gym — RESUELTO.
- Refresh Token (auth) — RESUELTO.
- Fintoc conciliación bancaria — RESUELTO.
- Fintoc Payments (Pay by Bank) — RESUELTO.
- WOD Results + Leaderboard — RESUELTO (implementado por backend-dev 2026-06-11/13).
- **[NUEVO] Gym cascade delete** — Implementado 2026-10-04 directamente (schema + migración + test; sin necesidad de backend-dev porque no requería cambios de lógica de negocio, solo FKs). 19 relaciones pasadas de `RESTRICT`/`SET NULL` a `onDelete: Cascade` en `apps/api/prisma/schema.prisma`: directas a Gym (`User.gym`, `Plan.gym`, `ClassType.gym`, `Class.gym`, `Wod.gym`, `GymSkill.gym`, `GymSubscription.gym`, `GymSubscriptionPayment.gym`, `FintocLink.gym`, `BankMovement.gym`, `WodResult.gym`, `FintocPaymentIntent.gym`, `Benchmark.gym`) + sin gymId propio cascadeando vía User/Plan/Class (`Booking.user`, `Booking.class`, `RmRecord.user`, `GymnasticProgress.user`, `Membership.user`, `Membership.plan`). Migración `20261004000000_add_gym_cascade_delete` aplicada en DB local (vía `prisma migrate deploy`, no `migrate dev` — ver gotcha de shadow DB abajo). Detalle completo del razonamiento "diamante" (por qué NO se tocó `Class.coach`, `Class.classType`, `Wod.classType`, `WodResult.user/recordedByUser`, `BankMovement.link/membership`, `GymSubscriptionPayment.subscription`) en memoria persistente del architect (`project_gym_cascade_delete.md`). Test nuevo en `apps/api/src/modules/superadmin/__tests__/superadmin.integration.test.ts` (Suite 6b): crea gym+admin+coach+member+plan+classType+class+membership+booking, soft-delete, hard-delete, verifica 200 y que las 7 entidades desaparecieron de la DB real. Verificado que el test FALLA (400) si se revierten las FKs a su estado original (regresión confirmada manualmente, no commiteada). 1084/1084 tests del repo pasando sin regresiones. Sin cambios de código en `superadmin.routes.ts` (el endpoint ya estaba bien escrito, solo le faltaba que `prisma.gym.delete` no reventara). Sin cambios de RLS (solo ALTER de FKs, no tablas nuevas). Cambios sin commitear a propósito — working tree queda así para que el usuario abra el PR.
- **Gotcha de infra (nuevo, importante para cualquier migración futura)**: `prisma migrate dev` (y `--create-only`) está roto desde la migración `20260927010000_rls_enforced` — falla con P3006 en la shadow database (`REVOKE ALL ON TABLE "_prisma_migrations"` falla ahí). Workaround usado: `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` (compara contra el estado real de la DB, no contra la shadow DB) + escribir el archivo de migración a mano + `prisma migrate deploy` (no usa shadow DB). Afecta a CUALQUIER agente/dev que intente generar una migración nueva en este repo de ahora en adelante — vale la pena que backend-dev o devops lo arreglen de raíz (la migración RLS asume que `_prisma_migrations` ya existe en el momento en que corre, cosa que no es cierta en el replay de la shadow DB).

**Contratos de API**: desactualizados (no hay docs/api-contracts.md). Gym cascade delete no agrega/cambia endpoints, solo el comportamiento interno de uno ya existente.

**[NUEVO 2026-10-19] Diseño: conectar Benchmark ↔ WOD (progreso del alumno)** — pedido por Cristian al investigar por qué un alumno no podía ver el listado de benchmarks. Hallazgo: `Benchmark`/`BenchmarkResult` (catálogo + logging ad-hoc del alumno) y `Wod`/`WodResult` (WOD del día de una clase + resultado del alumno) estaban totalmente desconectados — el editor web (`ClassDetail.tsx`, `applyBenchmark`) solo copiaba texto de un benchmark al formulario del WOD, sin dejar rastro. Pedido explícito de Cristian: cuando un alumno hace en clase un WOD basado en un benchmark, el resultado debe modelarse como progreso propio del alumno (mismo espíritu que `RmRecord`/`GymnasticProgress`/`PillarAward`), no del WOD/clase/benchmark.

Diseño aprobado y **migración ya aplicada en la DB local** (`prisma migrate deploy`, workaround shadow-DB rota — ver gotcha de 2026-10-04 arriba):
- `prisma/schema.prisma`: `Wod.benchmarkId String?` (FK a `Benchmark`, `onDelete: SetNull` — si se borra un benchmark custom, el WOD y los `WodResult` ya cargados no desaparecen, esa historia ya es del alumno). `Benchmark.wods Wod[]` (relación inversa). `WodResult` gana `@@index([gymId, userId])` (la query de "mi historial" no tenía índice dedicado).
- Migración `20261019000000_add_wod_benchmark_link` — aplicada y verificada (`migrate diff` queda vacío, policy `tenant_isolation` de `Wod` intacta sin cambios, no requiere RLS nueva porque la policy ya es `gymId = current_gym_id()` sin importar esta columna).
- **No se duplica en `BenchmarkResult`**: el histórico de progreso se lee vía join `WodResult → Wod → Benchmark`, sin tabla nueva. `BenchmarkResult`/`POST /benchmarks/:id/result` se mantienen tal cual, como vía alternativa para "el alumno hizo el benchmark por su cuenta" (sigue alimentando Pizarra/TV — `GET /benchmarks/board`, `/benchmarks/:id/leaderboard`, que NO se tocan).
- Endpoints a modificar (backend-dev): `POST /wods` y `PUT /wods/:id` aceptan `benchmarkId?: string | null` (validado contra catálogo oficial o del propio gym, nunca confiar en el id del body sin chequear); `GET /wod-results/me` y `GET /wods/:id/results/me` devuelven `benchmarkId/benchmarkName/benchmarkCategory`; `GET /users/:id` (`users.service.ts getUserById`) suma `benchmarkHistory` (WodResult cuyo wod tiene `benchmarkId` no null) para la ficha del alumno. Refactor menor: mover `formatScore`/`computeRank` de `wod.routes.ts` a `wod.service.ts` (exportados) para reusarlos en `users.service.ts` sin duplicar lógica en una route.
- Permisos: `GET /benchmarks` y `GET /benchmarks/:id` pasan de `requireCoachOrAdmin` a `authenticate` (catálogo de lectura, mismo patrón que `GET /movements`); leaderboard/board de benchmarks siguen coach/admin-only.
- **Gaps conocidos, documentados y NO resueltos a propósito** (fuera de alcance de este pedido): el Board/TV de benchmarks sigue sin ver los benchmarks hechos en clase (solo lee `BenchmarkResult`, no `WodResult`); `apps/mobile/src/screens/BenchmarksScreen.tsx` sigue sin registrarse en `AppNavigator.tsx`.
- Detalle completo (contratos exactos, archivos y líneas, tests) en memoria persistente del architect (`project_wod_benchmark_link.md`) y en el reporte entregado a quien invocó este diseño.

**[NUEVO 2026-10-19, mismo día] Diseño + implementación: historial unificado de benchmarks (clase + personal)** — Cristian pidió resolver el gap de arriba en su forma de "vista del alumno" (no el Board/TV, que sigue igual): dos vías de carga conviven — (A) `WodResult` con `wod.benchmarkId` (benchmark hecho en clase) y (B) `BenchmarkResult` vía `POST /benchmarks/:id/result` (cargado por el alumno por su cuenta, nunca se desconectó) — y deben verse juntas, cada entrada identificada con su origen.

- **Sin cambios de esquema.** Es un merge de lectura en memoria, mismo patrón que `calculateConsistency`/`awardSemesterPillarsForGym` (cruzan Booking+Wod+WodResult sin N+1).
- Nueva función `getBenchmarkHistory(gymId, userId)` en `apps/api/src/modules/analytics/benchmark.service.ts` (archivo nuevo): dos queries indexadas (`WodResult` con `wod.benchmarkId != null` incluyendo `wod.benchmark`; `BenchmarkResult` incluyendo `benchmark`), normaliza a un shape común y hace merge+sort por fecha desc. Shape: `{ id: 'class_'|'personal_' + uuid, source: 'class'|'personal', benchmarkId, benchmarkName, benchmarkCategory, date, score, scoreText, scoreFormatted, rx }`. `scoreFormatted` reusa `formatScore` de `wod.service.ts` — funciona igual para ambas fuentes porque `BenchmarkResult.scoreType` (string suelto) usa el mismo vocabulario y unidades que `WodScoreType` (ver comentario en schema.prisma), no hizo falta normalizar nada ahí.
- **Consumido en dos lados, sin duplicar lógica**: `users.service.ts getUserById` (`benchmarkHistory` en la ficha del alumno web) ahora llama a `getBenchmarkHistory` en vez de armar su propia query solo-`WodResult` — esto es additivo y retrocompatible (los campos que ya consumía `apps/web/app/dashboard/users/[id]/page.tsx` siguen iguales, solo gana `source`). Endpoint nuevo `GET /benchmarks/history/me` (`authenticate`) en `benchmark.routes.ts` para mobile — **complementa**, no reemplaza, a `GET /wod-results/me` (ese sigue siendo "todos mis resultados de WOD con rank", un concepto más amplio que no tiene sentido mezclar acá).
- Tests nuevos: `apps/api/src/modules/analytics/__tests__/benchmark-history.integration.test.ts` (5 tests: merge+orden+source, aislamiento cross-gym, lista vacía, 401 sin token, 200 con ambas fuentes en el endpoint). Suite completa: 1203/1203 verdes, sin regresiones.
- **No tocado a propósito, sigue pendiente**: cablear `BenchmarksScreen.tsx` en `AppNavigator.tsx` y el diseño visual del badge "en clase"/"por tu cuenta" — lo resuelve Cristian en modo directo, el contrato ya expone `source` para eso. El Board/TV (`GET /benchmarks/board`, `/benchmarks/:id/leaderboard`) sigue sin ver resultados de clase — eso es un gap distinto (ranking agregado del gym, no historial personal) y sigue sin pedirse.

**[NUEVO 2026-10-20] Diseño + implementación: tipo de bloque en WOD (`WodBlockType`)** — Cristian compartió la estructura oficial de clase CrossFit (pizarra → calentamiento → habilidad/fuerza → WOD → vuelta a la calma) y pidió que el sistema sepa cuál bloque de un `Wod` ES cuál fase, para resolver un bug de UX real: `applyBenchmark()` en `ClassDetail.tsx` reemplaza TODOS los bloques del WOD al aplicar un benchmark porque no hay forma de apuntar solo al bloque `WOD`.

- `prisma/schema.prisma`: enum nuevo `WodBlockType` (`WARMUP`, `SKILL_STRENGTH`, `WOD`, `COOLDOWN`, `OTHER`) y `WodBlock.type WodBlockType @default(OTHER)` — no nullable, default `OTHER` cubre los ~cientos de bloques existentes (todos sin tipo) y los nuevos que el coach deje sin clasificar (los bloques son opcionales/libres, el tipo no obliga). La pizarra/briefing NO es un bloque (decisión de Cristian, no se guarda). Habilidad y fuerza son un solo tipo combinado (`SKILL_STRENGTH`), no se separan.
- Migración `20261020000000_add_wod_block_type` — aplicada (`prisma migrate deploy`, workaround shadow-DB rota, ver gotcha de 2026-10-04 arriba) y verificada: `migrate diff` queda vacío, policy `tenant_isolation` de `WodBlock` confirmada intacta en la DB real (vía `pg_get_expr`) — no necesitó cambios porque la policy ya es un `EXISTS` contra `Wod` sin depender de columnas propias de `WodBlock`.
- Contrato: `wodBlockSchema` en `wod.routes.ts` (`POST /wods`, `PUT /wods/:id`) suma `type: z.enum(WodBlockType).default('OTHER')` — opcional en el payload, mismo espíritu que el resto del bloque (libre). `sanitizeBlocks` persiste `b.type ?? 'OTHER'`. `includeBlocks` (`wod.service.ts`) no necesitó cambios — Prisma ya devuelve el campo nuevo en el include existente, llega solo a `GET /wods`, `GET /wods/:id`, `GET /wods/class/:classId`, `GET /wod-results/me` (dentro de cada bloque).
- Verificado sin regresiones: `tsc --noEmit` limpio, suite `wod.integration.test.ts` (79/79) y `rls.integration.test.ts` (22/22) en verde tras el cambio.
- **Fuera de alcance de este diseño, para implementar en modo directo (Cristian)**: UI del editor de bloques en `apps/web/app/dashboard/classes/_components/ClassDetail.tsx` (selector de tipo por bloque) y, sobre todo, arreglar `applyBenchmark()` para que reemplace solo el bloque `type === 'WOD'` en vez de todos los bloques — esa es la razón de ser de este diseño. También queda afuera la UI de mobile donde se muestran los bloques (ningún archivo mobile tocado).
- Detalle completo en memoria persistente del architect (`project_wod_block_type.md`).
- Detalle completo en memoria persistente del architect (`project_benchmark_history_unified.md`).

**[NUEVO 2026-10-29] Diseño + implementación: desglose por movimiento en resultado de WOD (`WodResult.movementResults`)** — Cristian probó el registro de resultado en mobile y pidió que el alumno pueda anotar qué hizo en cada movimiento (ej. Barbara: Pull-up/Push-up/Sit-up/Air Squat), no solo el total. 3 decisiones ya cerradas por Cristian antes de este diseño: (1) desglose solo si hay >1 movimiento relevante, definidos como los de bloques `type === 'WOD'`, con fallback a `OTHER` si el WOD no tiene ningún bloque `WOD` (dato legacy); (2) el total que alimenta el leaderboard sigue siendo el `score`/`scoreText` manual de siempre — el desglose es puramente informativo, no se calcula ni se toca `formatScore`/ranking; (3) RX/Scaled no cambia (sigue en el modelo y en el leaderboard, solo se oculta del formulario del alumno en mobile).

- **Sin tabla nueva.** Columna `WodResult.movementResults Json?` (nullable) — snapshot libre `[{ movementId, movementName, value }]`, sin FK real a `WodMovement` (mismo patrón "snapshot, no referencia viva" que ya usa este módulo con `Wod.benchmarkId`/`WodResult`). No amerita tabla relacional porque no se consulta vía índice ni participa de ningún cálculo.
- Migración `20261029000000_add_wod_result_movement_results` — aplicada (`prisma migrate deploy`, workaround shadow-DB rota, ver gotcha de 2026-10-04 arriba) y verificada: `migrate diff` queda vacío. **Sin cambios de RLS**: columna nueva en tabla ya protegida, policy `tenant_isolation` de `WodResult` depende solo de `gymId` (confirmado contra `migration.sql` de `20260927010000_rls_enforced`).
- `POST /wods/:id/results/me` (`wod.routes.ts`, único endpoint tocado para escritura): `memberResultSchema` suma `movementResults?: { movementId, movementName, value }[]` (max 50 items, `value` max 500 chars). Se persiste sin validar contra `WodMovement` real (es informativo). Semántica de **overwrite completo**, igual que el resto del endpoint: reenviar el form sin `movementResults` borra un desglose previamente guardado (no hace merge) — se usa `Prisma.DbNull` para limpiar la columna (un `null` literal no tipa contra el campo `Json?` generado por Prisma, hace falta `Prisma.DbNull`/`Prisma.JsonNull`).
- `GET /wods/:id/results/me` no necesitó cambios de código — `movementResults` llega gratis en el `...result` que ya devuelve (sin `select`).
- **Permiso corregido por inconsistencia real detectada**: `GET /wods/:id` pasó de `requireCoachOrAdmin` a `authenticate` — era el único de los 3 endpoints de lectura de WOD (`/wods`, `/wods/class/:classId`, `/wods/:id`) que bloqueaba a MEMBER/ATHLETE pese a devolver exactamente los mismos campos (`blocks[].movements[]` con `type`) que los otros dos ya exponen a cualquier rol. El alumno lo necesita para armar el catálogo de movimientos del formulario cuando llega a la pantalla de resultado sin pasar por `/wods/class/:classId` (ej. desde el historial en `ProgressScreen`). No expone nada nuevo, solo lo pone al mismo nivel de sus hermanos.
- Tests nuevos en `apps/api/src/modules/wod/__tests__/wod.integration.test.ts` (suite `movementResults`): guardar con desglose + reflejo en GET, guardar sin desglose (sigue como antes), overwrite completo borra desglose previo, `value` de 501 chars → 400, aislamiento cross-gym (`adminB` sobre WOD de `gymA` → 404). Test viejo de `GET /wods/:id` (`MEMBER → 403`) actualizado a `200` por el cambio de permiso. Suite `wod` completa 110/110 verde, `rls.integration.test.ts` 22/22 verde, `tsc --noEmit` limpio.
- **Fuera de alcance de este diseño, para implementar en modo directo (Cristian)**: UI de `MemberWodScreen.tsx`/`LogResultModal` (ocultar RX/Scaled, armar inputs por movimiento, resolver qué bloques son "relevantes" con la regla WOD→fallback OTHER del lado del cliente) y lo mismo en web si aplica. Ningún archivo de `apps/mobile`/`apps/web` tocado en este pase.
- Detalle completo en memoria persistente del architect (`project_wod_movement_results.md`).

**Siguiente paso**: ninguno pendiente de este diseño en particular — esquema + endpoints + tests ya hechos. Invocar `qa-engineer` solo si Cristian quiere cobertura adicional después de que mobile/web implementen la UI.

---

## backend-dev

**Última actuación**: 2026-06-13 — Endpoint `PATCH /memberships/:id` para gestión administrativa de membresías. 0 errores TypeScript.

**Membresías siempre 30 días** (2026-06-13):
- `plans.service.ts`: `assignMembership` y `renewMembership` — `plan.durationDays` → `30`.
- `payments.service.ts`: 10 ocurrencias `endsAt.setDate(... + durationDays)` → `+ 30` (activateMembership, autoRenew trigger, 6 gateways email, manual, transfer). Línea 1823 (`fitPlan.durationDays`) es suscripción de plataforma FitApp — no tocada.
- 2026-09-27: confirmada. Constante `MEMBERSHIP_DAYS` en `apps/api/src/lib/membership.ts`; `durationDays` sale del input de planes (se guarda siempre 30, migración `20260927000000_plan_duration_always_30` normaliza los existentes); descripciones de cobro usan 30; se quitó el selector de duración en web (planes, onboarding) y mobile (admin/PlansScreen).

**Restricción de planes por clase** (2026-06-13):
- `prisma/schema.prisma`: many-to-many `ClassAllowedPlans` entre `Class` y `Plan`. Migración `20260613071332_add_class_allowed_plans`. `prisma generate` ejecutado.
- `classes.schema.ts`: `allowedPlanIds: z.array(z.string().uuid()).optional()` en `createClassSchema`. Nuevo `updateClassAllowedPlansSchema`.
- `classes.service.ts`: `createClass` con `allowedPlanIds`. `listClasses`/`getClassById` incluyen `allowedPlans`. `bookClass` valida que el plan activo del alumno esté en `allowedPlans` (si la clase tiene restricciones).
- `classes.routes.ts`: `POST /classes` pasa `allowedPlanIds`. `PATCH /classes/:id` soporta `allowedPlanIds`. Nuevo `PUT /classes/:id/allowed-plans` (set completo).
- Pendiente qa-engineer: bookClass con plan restringido/no-restringido, PUT allowed-plans, PATCH con allowedPlanIds.
- Pendiente web-dev: selector multi-plan en form de creación/edición de clase.

**Última actuación previa**: 2026-06-12 — Registro de asistencia enriquecido: campos `attended`/`attendedAt` en modelo `Booking` + 2 endpoints nuevos. 0 errores TypeScript.

**Asistencia enriquecida en Booking** (2026-06-12):
- `prisma/schema.prisma`: campos `attended Boolean @default(false)` y `attendedAt DateTime?` agregados al modelo `Booking`. Migración `20260612132834_add_attendance_to_booking` aplicada. `prisma generate` ejecutado.
- `classes.routes.ts` líneas 323-387: 2 endpoints nuevos insertados ANTES de `/my-bookings`:
  - `PATCH /classes/:id/bookings/:userId/attend` (preHandler: `requireCoachOrAdmin`) — marca/desmarca asistencia por composite key `userId_classId`. Actualiza `attended`, `attendedAt` y `status` (ATTENDED ↔ CONFIRMED) en sincronía.
  - `GET /classes/:id/attendees` (preHandler: `requireCoachOrAdmin`) — devuelve lista completa con totales `{ classId, total, attended, bookings[] }`.
- Gotcha: `prisma generate` fue necesario explícitamente para que los nuevos campos `attended`/`attendedAt` fueran reconocidos por el compilador TS (ver memoria `feedback_prisma_generate_after_migrate`).
- Pendiente para qa-engineer: tests de ambos endpoints (marcar, desmarcar, userId de otro gym, classId de otro gym, userId sin reserva, total/attended count correcto).
- Pendiente para web-dev y mobile-dev: consumir `PATCH /classes/:id/bookings/:userId/attend` con body `{ attended: boolean }` y `GET /classes/:id/attendees` con shape `{ classId, total, attended, bookings[{userId, userName, userEmail, userAvatar, status, attended, attendedAt, bookedAt}] }`.

**Última actuación previa**: 2026-06-12 — Endpoint `GET /users/export` para exportación de miembros en CSV. 0 errores TypeScript.

**Exportación de miembros CSV** (2026-06-12):
- `users.routes.ts`: nuevo endpoint `GET /users/export` (preHandler: `requireCoachOrAdmin`) insertado en línea 28, ANTES de `GET /users/:id` (línea 88) para evitar que "export" sea capturado como `:id`.
- Query params soportados: `format=csv` (default), `status=ACTIVE|INACTIVE|TRIAL|all` (default `all`), `role=MEMBER|COACH|ADMIN` (default `MEMBER`).
- Lógica: `prisma.user.findMany` con `gymId` del JWT, `include: memberships[take:1, orderBy:endsAt desc]`, genera CSV con BOM UTF-8 (para compatibilidad con Excel).
- Cabeceras: `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment; filename="miembros_YYYY-MM-DD.csv"`.
- Campos CSV: Nombre, Email, Teléfono, RUT, Género, Plan activo, Vencimiento, Estado, Registrado. Campos con comas/comillas escapados con RFC 4180.
- Pendiente para qa-engineer: tests del endpoint (membresía ACTIVE vs TRIAL vs sin membresía, filtro por status, filtro por role, campos con coma en el nombre, respuesta vacía).
- Pendiente para web-dev: botón "Exportar CSV" en `/dashboard/usuarios` que llame `GET /users/export` y dispare descarga del archivo.

**Última actuación previa**: 2026-06-12 — Endpoints `/me` para resultados WOD de miembros. 2 endpoints nuevos. 0 errores TypeScript.

**WOD Results /me** (2026-06-12):
- `wod.routes.ts`: 2 endpoints nuevos para que miembros registren/consulten su propio resultado sin permisos de coach/admin.
  - `GET /wods/:id/results/me` (auth: solo JWT) — devuelve el resultado del usuario autenticado para ese WOD, o `null` si no existe.
  - `POST /wods/:id/results/me` (auth: solo JWT) — upsert del resultado propio. Body: `{ score, scoreText?, rx, notes? }`. `recordedBy` se setea al `userId` del JWT. Responde 201 con el resultado + `scoreFormatted`.
- Ambas rutas ubicadas ANTES del `PUT /wods/:id/results/:userId` para evitar que "me" sea capturado como `:userId`.
- Import estático de `zod` agregado en el top del archivo.
- Typecheck: `tsc --noEmit` sin errores.
- Pendiente para qa-engineer: tests upsert (crear, actualizar, gym incorrecto), GET null vs con resultado, validación Zod (score negativo, notes > 500 chars).
- Pendiente para mobile-dev: consumir `POST /wods/:id/results/me` (body `{score, scoreText?, rx, notes?}`) y `GET /wods/:id/results/me` para precargar el form.

**Última actuación previa**: 2026-06-11 — WOD Results + Leaderboard implementado. Schema + migración + 4 endpoints. 0 errores TypeScript.

**WOD Results + Leaderboard** (2026-06-11):
- `prisma/schema.prisma`: enum `WodScoreType` (TIME|REPS|WEIGHT|ROUNDS|CUSTOM). Campo `scoreType WodScoreType @default(REPS)` en modelo `Wod`. Relación `results WodResult[]` en `Wod`. Nuevo modelo `WodResult` (gymId, wodId, userId, score Float, scoreText?, rx bool, notes?, recordedBy; unique [wodId, userId]; onDelete Cascade desde Wod). Relaciones `wodResults`/`wodResultsRecorded` en `User`. Relación `wodResults` en `Gym`.
- Migración: `20260612033012_add_wod_results_and_score_type` aplicada. `prisma generate` ejecutado.
- `wod.routes.ts`: 4 endpoints nuevos: `POST /wods/:id/results` (upsert, coach|admin), `GET /wods/:id/leaderboard` (cualquier auth, query rx=all|true|false, rank independiente RX vs Scaled, formatScore TIME→M:SS), `PUT /wods/:id/results/:userId` (patch parcial, coach|admin), `DELETE /wods/:id/results/:userId` (coach|admin). PUT `/wods/:id` extendido con `scoreType` opcional. Función utilitaria `formatScore` en el mismo archivo. Interfaz `AuthUser` para tipado fuerte (sin `any` en el JWT user).
- Typecheck: `tsc --noEmit` sin errores.
- Pendiente para qa-engineer: tests de integración de los 4 endpoints + casos borde (userId de otro gym, doble upsert, leaderboard vacío, filtro rx, orden TIME ascendente vs REPS descendente).
- Pendiente para web-dev y mobile-dev: consumir `GET /wods/:id/leaderboard` y `POST /wods/:id/results` con shape `{ wodId, scoreType, total, entries[{rank, category, userId, user{id,name,avatarUrl}, score, scoreFormatted, rx, notes}] }`.

**Última actuación previa**: 2026-06-10 — Bug timezone en bookings corregido. Schema Gym +campo `timezone`. Helper `startOfDayUTC`.

**Fix timezone en bookings** (2026-06-10):
- `prisma/schema.prisma`: campo `timezone String @default("America/Santiago")` en modelo `Gym`. Migración `20260611014306_add_gym_timezone` aplicada.
- `classes.service.ts`: helper `startOfDayUTC(date, timezone)` calcula la medianoche real en la zona horaria del gym usando `Intl.DateTimeFormat`. Fix en `bookClass`: `dayStart/dayEnd` ahora calculados con la TZ del gym en lugar de `setUTCHours(0,0,0,0)`, que ubicaba clases nocturnas chilenas en el día UTC siguiente y bloqueaba reservas incorrectamente.
- `cron.ts`: `runPendingConfirmExpiryJob` incluye `class.startsAt` para calcular `minsUntilClass` al promover desde waitlist. Lógica `needsManualConfirm = waitlistConfirmEnabled && minsUntilClass > waitlistConfirmMins` (si hay poco tiempo antes de la clase, se confirma automáticamente aunque el modo sea manual).

**Última actuación previa**: 2026-05-05 — Refresh token implementado. Tabla `RefreshToken`, rotación en `$transaction`, revocación idempotente. Endpoints POST /auth/refresh y POST /auth/logout. 528/528 tests estables.

**Implementado (2026-05-05) — Refresh Token**:
- `prisma/schema.prisma`: modelo `RefreshToken` (id, tokenHash UNIQUE, userId, expiresAt, revokedAt, createdAt) + relación `refreshTokens` en `User`.
- Migración: `20260505143307_add_refresh_tokens`.
- `auth.service.ts`: funciones `createRefreshToken`, `rotateRefreshToken` (usa `$transaction` para revocar el anterior y crear el nuevo), `revokeRefreshToken` (idempotente).
- `auth.routes.ts`: login ahora devuelve `{ token, refreshToken, user }` con `expiresIn: JWT_EXPIRES_IN ?? '15m'`. Nuevos endpoints `POST /auth/refresh` (sin auth, rota el token) y `POST /auth/logout` (requiere JWT, revoca el refresh token).
- Typecheck: limpio. Tests: 528/528 estables.
- Pendiente para qa-engineer: tests de integración de refresh/logout.
- Pendiente para web-dev y mobile-dev: almacenar `refreshToken` en respuesta de login, llamar `/auth/refresh` cuando el access token expira, llamar `/auth/logout` al cerrar sesión.

**Última actuación previa**: 2026-05-05 — BUG-FLAKY autorenew Caso 24: 528/528 estable en paralelo (8 runs consecutivos sin fallo).

**Fix aplicado (2026-05-04) — BUG-SECURITY tenancy cerrado**:
- `rm.service.ts`: `getRmsByUser(userId, gymId)` y `getGymnasticProgressByUser(userId, gymId)` ahora reciben `gymId` y validan con `user.findFirst({ where: { id: userId, gymId } })` antes de devolver datos. Retornan `null` si el usuario no pertenece al gym.
- `rm.routes.ts`: endpoints `/rms/user/:userId` y `/gymnastic-progress/user/:userId` pasan `user.gymId` del token al service. Si el service devuelve `null`, responden 404 (no revelan que el usuario existe).
- `rm.routes.ts`: endpoints `/me` actualizados para pasar `user.gymId` también (typecheck lo requería).
- `analytics.integration.test.ts`: 2 tests cross-gym actualizados de `200` a `404`. Encabezado corregido para reflejar el comportamiento correcto.
- Resultado: 387/387 tests pasando. Typecheck limpio.

**Fix aplicado (2026-05-04) — GAP weightRounding cerrado**:
- `gyms.service.ts`: añadido `weightRounding: true` al `select` de `getGym()`. El campo existía en Prisma pero era omitido en la respuesta.
- `gyms.schema.ts`: añadido `weightRounding: z.number().positive().optional()` en `updateGymSchema` para que PUT /gyms/me también acepte y persista el campo.
- Resultado: 348/348 tests pasando. Typecheck limpio (`tsc --noEmit` sin errores).

**Fix anterior (2026-05-04) — BUG-SECURITY cerrado**:
- `users.service.ts`: añadida función helper `sanitizeUser<T>` que hace destructuring `{ passwordHash: _removed, ...safeUser }`.
- Aplicada en los 4 métodos que retornan datos de usuario: `listUsers`, `getUserById`, `createUser`, `updateUser`.

**Implementado recientemente** (según código actual):
- Todos los módulos de API están funcionando: auth, users, gyms, plans, classes, wod, analytics, payments (8 pasarelas), superadmin
- Cron jobs: expiración de membresías, auto-renovación Stripe, auto-asistencia, suspensión de gyms, waitlist
- Email con nodemailer + SMTP configurable por gym
- Push notifications con expo-server-sdk

**Bloqueos resueltos (2026-04-30)**:
- `calculateLoad` integrada en `wod.service.ts` — `recommendedKg` calcula por género
- `weightRounding` agregado al schema Gym — migración aplicada

---

## Resumen de completitud por módulo (actualizado 2026-05-05)

| Módulo | Implementación | Tests | Notas |
|---|---|---|---|
| Auth (login, registro, refresh token, logout) | 100% | ✅ 39 tests | Refresh token con rotación atómica, web+mobile actualizados |
| Users CRUD | 100% | ✅ 45 tests | passwordHash removido de respuestas |
| Gyms / Settings | 95% | ✅ 53 tests | weightRounding en GET/PUT me |
| Plans + Memberships | 95% | ✅ 69 tests | activateMembership + CRUD completo |
| Classes + Bookings | 97% | ✅ 73 tests | ClassType, Class instancias, bookings, waitlist, timezone fix |
| WOD + Bloques + Movimientos | 100% | ✅ 71 tests | calculateLoad integrada, recommendedKg por género, Results+Leaderboard implementados (sin tests aún) |
| Payments / Stripe | 95% | ✅ 12+54 tests | webhook OK. Falta sandbox pago real |
| Payments / MercadoPago | 95% | ✅ 16+27 tests | HMAC-SHA256 implementada. checkout+webhook integración. Falta sandbox |
| Payments / Transferencia | 100% | ✅ 23 tests | submit, confirm, reject, idempotencia |
| Payments / Khipu | 90% | ✅ 16 tests | checkout (7: auth, Zod, plan/gym inválido, API error, éxito, firma HMAC), callback (9: params, getPayment falla, pending, sin firma/firma inválida→401, éxito+membresía, idempotencia, cross-gym fix, bug secret=undefined documentado) |
| Payments / Kushki, MACH | 90% | ✅ firma tests | Firmas implementadas. Falta sandbox. Kushki JWT completo pendiente |
| Payments / Flow | 90% | ✅ 16 tests | checkout (firma HMAC, api ok/error, plan/gym inválido), callback (status 2/3/1, idempotencia, cross-gym). Bug: no valida userId cross-gym |
| Payments / PayU, OpenPay | 80% | ❌ 0 | Codeados, sin firma entrante ni sandbox |
| Auto-renovación (cron job) | 100% | ✅ 27 tests | Reintentos, extensión desde endsAt, fake timers |
| Fintoc conciliación bancaria | 90% | ✅ 57 tests | Matcher 2 fases, 7 endpoints. Pantalla web implementada |
| Fintoc Payments (Pay by Bank) | 90% | ✅ 19 tests | 3 endpoints cubiertos: checkout (mock fetch), status (ownership), webhook (HMAC+idempotencia+FAILED) |
| Analytics / RM / Progresión | 100% | ✅ 39 tests | Tenancy bug corregido |
| Multi-tenancy | 100% | ✅ 24 tests | 0 vulnerabilidades |
| Seed benchmarks | 100% | ✅ 20 tests | 113 benchmarks, idempotencia 3x |
| IA de retención y proyecciones | 85% | ✅ 22 tests | retention-alerts (DB pura, 7 casos), insights (mock Anthropic, 6 casos), athlete-projection (mock Anthropic, 9 casos). vi.hoisted() obligatorio para mock SDK top-level. |
| Email automatizado | 85% | ✅ 21 tests | nodemailer + SMTP configurable, Ethereal fallback, vi.mock() hoisting pattern |
| Push notifications | 80% | ✅ 13 tests | sendPushNotification + sendPushToMany: token inválido, chunks, data, swallow errors, múltiples chunks |
| Web admin (Next.js) | 85% | ❌ 0 E2E | Falta pantalla Fintoc |
| Mobile (React Native Expo) | 88% | ❌ 0 E2E | HomeScreen refactorizado, ProgressScreen nueva, ProfileScreen limpiado, ClassesScreen mejorado |
| Superadmin | 85% | ❌ 0 | |
| Framework de tests | 100% | — | vitest 4.1.5, 895/895 tests pasando |
| CI/CD | 80% | — | GitHub Actions CI+CD, docker-compose.prod.yml. Falta: plataforma, Dockerfiles, dominio |
| E2E flujo crítico API | ✅ | ✅ 16 tests | flujo alumno end-to-end: clasType→clase→WOD→reserva→asistencia→pago→membresía |
| E2E web (Playwright) | ✅ | ✅ 28/28 | 6 flujos: login, planes, clases+WOD, Excel, Fintoc, Alertas IA |
| E2E mobile (Maestro) | 0% | — | Sin implementar |

**Completitud global estimada**: ~92% implementación, ~60% cobertura de tests (32 suites API 895 tests + 6 suites E2E Playwright 28 tests = 923 tests pasando).

---

## Agentes excepcionales (solo escriben acá cuando actúan)

### web-dev
**Última actuación**: 2026-06-23 — Refactor editor de clases: ClassPanel convertido de modal overlay a página dedicada.

- `apps/web/app/dashboard/classes/_components/ClassDetail.tsx` (NUEVO): contiene `ClassPanel` (exportado), `AttendanceSection`, `MovementPicker`, `WodEditorModal` y todas sus interfaces y helpers. `ClassPanel` en versión página: sin backdrop `fixed inset-0`, con botón "Volver" (`onClose → router.back()`), navegacion entre clases con `ChevronLeft/Right` horizontales, `h1` en lugar de `h2`. `WodEditorModal` mantiene su overlay `fixed inset-0 z-[59]` (correcto: se superpone dentro de la página). Confirm delete también mantiene su overlay.
- `apps/web/app/dashboard/classes/[classId]/page.tsx` (NUEVO): página `'use client'` que recibe `params: Promise<{classId}>` con `use()`, monta `<ClassPanel>` con `onNavigate→router.push`, `onClose→router.back()`, `onRefresh→router.refresh()`, `onDeleted→router.push('/dashboard/classes')`.
- `apps/web/app/dashboard/classes/page.tsx` (MODIFICADO): eliminados `AttendanceSection`, `ClassPanel`, `MovementPicker`, `WodEditorModal`, `ClassDetail`/`AttendeeBooking`/`AttendeesData` interfaces, `CF_MOVEMENTS` import, `API_BASE` import, lucide icons no usados. `openClass(id)` ahora hace `router.push('/dashboard/classes/' + id)` en lugar de `setSelectedId(id)`. Estado `selectedId` y render `<ClassPanel>` eliminados. `NewClassModal` y `ClassesParamsWatcher` conservados sin cambios. TypeScript: 0 errores (solo e2e/fixtures preexistentes).

**Pendiente para qa-engineer**: E2E del flujo click-en-clase → navega a `/dashboard/classes/:id` → sidebar visible, sin overlay; verificar botón Volver regresa al calendario; verificar flechas prev/next entre clases; verificar WOD editor se abre como overlay dentro de la página; verificar editar/eliminar clase desde la página dedicada.

**Última actuación previa**: 2026-06-13 — Acciones de membresía agregadas a `/dashboard/users/[id]`.

- `apps/web/app/dashboard/users/[id]/page.tsx`: 5 cambios quirúrgicos sin tocar lógica existente. (1) 5 estados nuevos: `showExtendModal`, `showReversalModal`, `extendDays`, `reversalNotes`, `membershipActionLoading`. (2) 3 handlers nuevos: `handleToggleMembership` (ACTIVE↔INACTIVE via `PATCH /memberships/:id` con `{status}`), `handleExtend` (extiende con `{extendDays}`), `handleReversal` (reversa con `{reversalNotes}`). Todos llaman `fetchData(false)` al terminar. (3) Row de 3 botones al pie de la card "Membresía activa": Extender (abre modal), Desactivar/Activar (toggle inline), Reversar pago (abre modal, estilo rojo). (4) Columna "Acciones" en tabla de historial de membresías — botón Desactivar/Activar por fila para status ACTIVE|TRIAL|INACTIVE. (5) 2 modales nuevos: ExtendModal (input days, preview fecha nuevo vencimiento) y ReversalModal (textarea motivo opcional). Ambos con overlay blur + confirmación. TypeScript: 0 errores nuevos (solo preexistentes en e2e/fixtures).
- Endpoint consumido: `PATCH /memberships/:id` (backend-dev 2026-06-13). Bodies: `{status}`, `{extendDays}`, `{reversalNotes}`.

**Pendiente para qa-engineer**: verificar botón "Desactivar" en card activa hace toggle y recarga; verificar modal Extender calcula fecha correctamente; verificar modal Reversar desactiva con motivo; verificar botones en tabla de historial para cada status; verificar `membershipActionLoading` bloquea doble-click.

**Última actuación previa**: 2026-06-13 — Selector de planes ("Restricción de planes") agregado a `NewClassModal` en `/dashboard/classes`.

- `apps/web/app/dashboard/classes/page.tsx`: 5 cambios quirúrgicos en `NewClassModal`: (1) estados `plans: any[]` y `allowedPlanIds: string[]` nuevos; (2) `api.get('/plans')` en el `Promise.all` de mount, filtra `isActive === true`; (3) función `togglePlan(planId)` para toggle; (4) sección "Restricción de planes" entre "Configuración base" y "Días de la semana" — oculta si no hay planes activos, pills toggleables con Trial badge, indicador "Todos los planes" cuando nada seleccionado, botón para limpiar selección; (5) `allowedPlanIds` incluido en el cuerpo del `POST /classes` solo si el array es no vacío. TypeScript: 0 errores nuevos (solo preexistentes en e2e/fixtures).
- Endpoints consumidos: `GET /plans` (nuevo), `POST /classes` (campo `allowedPlanIds` nuevo, aguarda backend-dev para activarlo en API).

**Pendiente para qa-engineer**: verificar que la sección aparece solo si hay planes activos; verificar toggle activo/inactivo de cada pill; verificar badge Trial; verificar botón "Limpiar selección"; verificar que al crear una clase con planes seleccionados el payload incluye `allowedPlanIds`; verificar que sin selección el campo se omite.

**Última actuación previa**: 2026-06-13 — Corrección de errores TypeScript en `apps/web/app/dashboard/classes/page.tsx`. 0 errores en el archivo (solo errores preexistentes en e2e/fixtures).

- Agregados imports `LayoutList` y `CalendarDays` de lucide-react (línea 7).
- Agregados estados faltantes en `ClassesPage`: `displayMode` ('list'|'calendar'), `view` (ViewMode), `currentDate`, `weekOffset`, `calendarClasses`, `calendarLoading` con type local `ViewMode`.
- Agregadas funciones faltantes: `navigate(dir)`, `titleLabel()`, `getCalendarWeekRange()`, `getClassesForDay(day)`, `getWeekDays()`, `getMonthDays()`, `groupByTime(cls)`, `refreshCurrentRange()` + `useEffect([weekOffset])` para fetch del modo calendario.
- Agregados componentes `WeekTimeline` y `CalendarWeekView` antes de `ClassesPage` (antes eran referencias a funciones/componentes indefinidos).
- Reemplazadas 3 llamadas a `fetchClasses()` (0 args, firma requiere 2) por `refreshCurrentRange()` que maneja ambos modos (lista + calendario) internamente.
- Total errores antes: 55 en `classes/page`. Total después: 0.

**Última actuación previa**: 2026-06-12 — Settings page modernizada con nav lateral de 9 secciones, sport theme selector visual y toast auto-dismiss.

- `apps/web/app/dashboard/settings/page.tsx`: reescrito completamente manteniendo toda la lógica CRUD existente. Layout 2 columnas (220px nav + contenido). 9 secciones: Perfil del box, Marca y diseño, Reservas y clases, Notificaciones, Asistencia, Lista de espera, Facturación, Pagos (cuenta bancaria + pasarelas), Avanzado. Sport theme selector: grid de cards visuales con emoji, color propio por tema, borde coloreado cuando activo, sombra glow, dispara `sport-theme-changed` event y persiste en localStorage + backend. Toast component fijo en bottom-right, auto-dismiss 3.5s. Spinner `Loader2` dentro de cada botón guardar mientras saving. `SectionCard`, `FieldLabel`, `PillSelector`, `Toggle`, `GatewayRow`, `SaveButton` como sub-componentes inline. `sportTheme` se lee/escribe en `PUT /gyms/me`. TypeScript: 0 errores nuevos.

**Pendiente para qa-engineer**: Verificar que nav lateral muestra sección activa con `--primary`; verificar sport theme selector aplica colores al panel en tiempo real; verificar toast de éxito/error con auto-dismiss 3s; verificar spinner en cada botón de guardar; verificar que toda la lógica CRUD de cada sección sigue funcionando.

**Última actuación previa**: 2026-06-12 — Sección "Registro de asistencia" integrada en `ClassPanel` de `/dashboard/classes`.

- `apps/web/app/dashboard/classes/page.tsx` líneas 227-408: nuevo componente `AttendanceSection({ classId })`. Fetcha `GET /classes/:id/attendees` al montar. Muestra resumen "N/M asistieron" con barra de progreso coloreada (verde ≥70%, brand-primary ≥40%, amarillo <40%). Lista de asistentes con avatar de iniciales, nombre, estado (hora si asistió / "Reservado" si no), toggle circular. Click en fila llama `PATCH /classes/:id/bookings/:userId/attend` con toggle optimista. Estado `toggling: Set<string>` por userId. Skeleton de 3 filas mientras carga. Interfaces TypeScript `AttendeeBooking` y `AttendeesData`.
- Integración en `ClassPanel` (líneas 1045-1053): nueva card `.card.rounded-xl` con header "REGISTRO DE ASISTENCIA" renderizada condicionalmente con `{canManage && ...}` al final de la columna derecha, después de la card de asistencia existente.
- No se tocó la lógica de edición/eliminación de clases ni la card de asistencia existente (bookingId-based).
- TypeScript: 0 errores nuevos. Solo errores preexistentes en e2e/fixtures.

**Pendiente para qa-engineer**: Verificar que la sección aparece para ADMIN y COACH pero no para MEMBER; verificar barra de progreso con distintos valores; verificar toggle asistencia marca/desmarca optimistamente; verificar skeleton durante carga; verificar que no se muestra si el fetch falla (devuelve null silenciosamente).

**Última actuación previa**: 2026-06-12 — Página `/dashboard/plans` modernizada con vista de pricing cards.

- `apps/web/app/dashboard/plans/page.tsx`: reescrita completamente manteniendo toda la lógica CRUD existente. Cambios: (1) Header mejorado con subtítulo "Configuracion de planes", h1 grande display font, descripción y botón "Nuevo plan" a la derecha; (2) `PlanCard` nuevo — tarjeta de pricing con badge "MAS POPULAR" para planes de 30 días (position absolute, gradient-btn), badge TRIAL (purple), badge PAUSADO (gris), precio prominente (34px display font, gradient en trial/gratis), features con iconos lucide (Calendar, Layers, FlaskConical, Clock) y colores de `--primary`, divider, botones Editar + Trash con hover states; (3) `EditCard` como componente separado con estado local — reemplaza el edit inline anterior, borde `--primary`, campos reutilizan `PlanFormFields`; (4) `SkeletonCard` — 3 cards skeleton con `.skeleton` CSS class mientras carga; (5) `EmptyState` — icono circular con `--primary-dim`, texto + botón "Crear primer plan"; (6) Grid 3 columnas `lg:grid-cols-3` (antes 2); (7) Summary strip al pie con total/activos/trial cuando hay datos; (8) `PlanFormFields` labels con `var(--text-3)` (antes slate-700 hardcodeado); (9) Toast de success auto-dismiss 3.5s; (10) `FormShape` con state local en `EditCard` en lugar de estado compartido `editForm` en el padre — evita race conditions. Toda la lógica CRUD `handleCreate`, `handleSaveEdit`, `handleDelete`, `fetchPlans` conservada idéntica. Importación: `Edit2, Trash2, Calendar, Layers, Infinity` (ya no `Tag, Clock` hardcoded).
- Endpoints: `GET /plans`, `POST /plans`, `PUT /plans/:id`, `DELETE /plans/:id` (sin cambios).
- TypeScript: 0 errores nuevos.

**Pendiente para qa-engineer**: Verificar que badge "MAS POPULAR" aparece en plan de 30 días; verificar skeleton 3 cards en carga; verificar empty state con botón cuando no hay planes; verificar que editar un plan abre EditCard inline en esa posición; verificar toast success auto-dismiss; verificar summary strip con contadores; verificar que CRUD completo sigue funcionando (crear, editar, eliminar).

**Última actuación previa**: 2026-06-12 — Botón "Exportar CSV" agregado a `/dashboard/users`. Solo visible para ADMIN y SUPER_ADMIN. Llama `GET /users/export?format=csv` con Axios (blob) y dispara descarga del archivo `miembros_YYYY-MM-DD.csv`.

- `apps/web/app/dashboard/users/page.tsx`: línea 9: `Download` agregado al import de lucide-react. Líneas 997-998: estado `exporting` nuevo. Líneas 1089-1112: `canExport` (ADMIN|SUPER_ADMIN) + `handleExportCSV` (GET blob → Blob → `<a>` temporal → click → revoke). Líneas 1137-1153: botón renderizado condicionalmente con spinner durante la exportación, ubicado antes de "Importar Excel" en el header.
- Endpoint consumido: `GET /users/export?format=csv` (implementado por backend-dev 2026-06-12).
- TypeScript: 0 errores nuevos. Solo errores preexistentes en e2e/fixtures.

**Pendiente para qa-engineer**: verificar que el botón aparece para ADMIN/SUPER_ADMIN y no para COACH; verificar que se descarga el CSV con nombre correcto; verificar spinner durante descarga; verificar alert en caso de error del endpoint.

**Última actuación previa**: 2026-06-12 — Tab "Analítica" agregado a `/dashboard/reports` (página de reportes). 5 secciones nuevas sin romper tabs existentes.

- `apps/web/app/dashboard/reports/page.tsx`: nuevo tab `'analitica'` con icono `Activity`. Helpers SVG inline nuevos: `OccupancyBarChart` (barras SVG sin librerías, gradient/verde por umbral 80%), `GenderDonut` (donut stroke-dasharray 3 segmentos: primario/rosa/gris), `Sparkline` (polyline bezier 64px). `SkeletonBlock` genérico reutilizable. Estados nuevos: `gymStats`, `occupancy`, `plans`, `occupancyPeriod`, `loadingAnalitica`, `errorAnalitica`. `fetchAnalitica` con `Promise.allSettled` (3 endpoints en paralelo). `fetchOccupancy` para cambio de período sin re-fetch de stats/plans. Sección 1: 4 KPI cards (retención con badge verde/amarillo/rojo, ocupación promedio con sparkline, clases hoy, membresías por vencer con badge naranja). Sección 2: gráfica de barras SVG con selector de 5 períodos (pills). Sección 3+4: grid 2 columnas (donut género + insights topType/topSlot). Sección 5: grid de planes con precio, duración, clases máx., membresías por vencer. Bonus: tabla de alumnos sin membresía activa (max 10 del backend). Error state con retry button. Skeletons en todas las secciones.
- Endpoints consumidos: `GET /gyms/me/stats`, `GET /gyms/me/occupancy?period=...`, `GET /plans`.
- TypeScript: 0 errores nuevos (solo errores preexistentes en e2e/fixtures).

**Pendiente para qa-engineer**: verificar que tabs Ingresos/Alertas/Evolución/Pagos no tienen regresiones; verificar 5 secciones del tab Analítica; verificar selector de período recarga solo ocupación; verificar donut con datos de género; verificar skeleton en carga lenta; verificar error state y retry; verificar que topType/topSlot muestran bien si son null.

**Última actuación previa**: 2026-06-12 — Vista de calendario semanal agregada a `/dashboard/classes`.

- `apps/web/app/dashboard/classes/page.tsx`: toggle "Lista / Semana" en header del main area. Estado nuevo: `displayMode` ('list'|'calendar'), `weekOffset` (int), `calendarClasses` (Class[]), `calendarLoading` (bool). Componente nuevo `CalendarWeekView` (inline en mismo archivo): CSS grid 8 columnas (48px labels + 7 días), 6am–22pm, bloques posicionados absolutamente por minutos. Fetch propio con `useEffect([displayMode, weekOffset])` → `GET /classes?from=...&to=...&limit=200`. Navegacion ← → Hoy para cambiar semana, label "DD MMM – DD MMM YYYY". Click en bloque abre `ClassPanel` existente. Modo 'list' conserva todas las vistas existentes (día/semana/mes) sin ninguna modificación. Iconos nuevos: `LayoutList`, `CalendarDays` de lucide-react. Import `React` explícito para usar `React.Fragment` con key en el map de horas.
- Endpoint consumido: `GET /classes?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=200` (ya existía en la API).

**Pendiente para qa-engineer**: verificar toggle Lista/Semana; verificar que navegacion de semana carga clases correctas; verificar que click en bloque abre ClassPanel; verificar que vista Lista no tiene regresiones; verificar highlight del día de hoy; verificar bloques con diferentes duraciones.

**Última actuación previa**: 2026-06-12 — Página de perfil de miembro mejorada (`/dashboard/users/[id]`).

- `apps/web/app/dashboard/users/[id]/page.tsx`: reescrito manteniendo toda la funcionalidad previa (edición, avatar, PaymentModal, ResetPasswordModal, renovar membresía). Cambios nuevos: (1) Skeleton loading completo con 5 niveles de placeholder mientras carga; (2) Header de perfil con Avatar de iniciales (72px, border-radius proporcional, gradiente `--gradient-btn`), badges de estado dinámicos (ACTIVE/TRIAL/EXPIRED/INACTIVE con colores semánticos), pill de membresía activa con fecha de vencimiento y días restantes, meta-row con ícono Phone/User2/Calendar para teléfono/género/edad calculada desde birthDate; (3) Sección de estadísticas rápidas 2x2/4x1 con 4 `QuickStatCard` (Membresías, Récords personales, Hitos gimnásticos, Días como miembro); (4) Historial de membresías en tabla HTML con columnas Plan/Inicio/Vencimiento/Método/Monto/Estado, reemplaza lista anterior; (5) Récords personales con hover highlight amarillo y fecha del registro; (6) Progresión gimnástica conservada sin cambios; (7) Botones de acción consolidados en el header (Renovar + Registrar pago + Editar). Sin endpoints nuevos: todo se extrae del payload de `GET /users/:id` que ya incluye `rmRecords`, `gymnasticProgress`, `memberships`, `birthDate`. `Promise.allSettled` no fue necesario (sólo 1 request de datos + `/plans`). Endpoints consumidos: `GET /users/:id`, `GET /plans`.

**Pendiente para qa-engineer**: Verificar skeleton durante carga lenta; verificar avatar con/sin imagen; verificar badge de estado en los 4 casos (ACTIVE/TRIAL/EXPIRED/INACTIVE); verificar tabla de historial con múltiples membresías; verificar stat cards con valores correctos; verificar funcionamiento de edición y modales de pago/resetPassword sin regresiones.

**Última actuación previa**: 2026-06-12 — Command palette (⌘K / Ctrl+K) implementado en el dashboard.

- `apps/web/app/dashboard/components/CommandPalette.tsx`: componente nuevo `'use client'`. Overlay global con backdrop blur. Panel centrado con animación slide-down. Input de búsqueda con debounce 250ms para `GET /users?role=MEMBER&search=QUERY&limit=5`. Resultados agrupados por categoría (Acciones rápidas / Miembros / Navegación / Configuración). Navegación con ↑↓ teclado + Enter para navegar + ESC para cerrar. Listener de evento personalizado `open-command-palette` para el hint del sidebar. 12 ítems de navegación estática + 1 acción rápida. Keyframe animations con prefijo `cp-` para evitar colisiones. TypeScript estricto, 0 errores.
- `apps/web/app/dashboard/layout.tsx`: import `CommandPalette` + `Search` de lucide-react agregados. Botón hint pill `⌘K` en el header del sidebar (visible solo cuando expandido), dispara `window.dispatchEvent(new CustomEvent('open-command-palette'))`. `<CommandPalette />` montado al final del JSX junto al `OnboardingWizard`.
- Endpoint consumido: `GET /users?role=MEMBER&search=QUERY&limit=5`.
- TypeScript: 0 errores nuevos (solo errores preexistentes en e2e/fixtures).

**Pendiente para qa-engineer**: Verificar que ⌘K/Ctrl+K abre el palette desde cualquier página del dashboard; verificar búsqueda de alumnos por nombre; verificar navegación con teclado (↑↓↵); verificar cierre con ESC y click en backdrop; verificar que el botón hint del sidebar abre el palette; verificar que el palette no aparece fuera del layout /dashboard.

**Última actuación previa**: 2026-06-12 — Centro de notificaciones (campana) implementado en sidebar.

- `apps/web/app/dashboard/components/NotificationBell.tsx`: componente nuevo `'use client'`. Poll cada 5 min a `GET /gyms/stats`. Genera notificaciones de tipo `expiring` (membresías por vencer) y `inactive` (alumnos sin membresía, máx 5). Badge numérico rojo (>= 2 días urgencia alta) o amarillo (urgencia media). Dropdown panel 320px con lista scrollable, íconos por tipo (Clock/UserX), colores por urgencia. Footer con link a `/dashboard/alerts`. Cierre al click fuera. En sidebar colapsado: panel abre a la derecha. En sidebar expandido: panel abre hacia arriba. Solo renderizado para roles ADMIN y SUPER_ADMIN.
- `apps/web/app/dashboard/layout.tsx`: import `NotificationBell` (línea 7). En footer colapsado: `{isAdmin && <NotificationBell collapsed={true} />}` entre toggleTheme y avatar (línea 587). En footer expandido: `{isAdmin && <div style={{marginTop:4}}><NotificationBell collapsed={false} /></div>}` en la fila de botones entre toggleTheme y logout (líneas 636-640).
- TypeScript: 0 errores nuevos (solo errores preexistentes en e2e/fixtures).
- Endpoint consumido: `GET /gyms/stats` (campos: `expiringMemberships[]{id,endsAt,user{id,name}}`, `inactiveMembers[]{id,name}`).

**Pendiente para qa-engineer**: Verificar que badge aparece con membresías por vencer; verificar click en notificación navega a /dashboard/users/:id; verificar cierre al click fuera; verificar que COACH no ve la campana; verificar posición del panel en sidebar colapsado vs expandido.

**Última actuación previa**: 2026-06-11 — Onboarding wizard implementado (overlay de 4 pasos para nuevos gyms).

- `apps/web/app/dashboard/onboarding/OnboardingWizard.tsx`: componente client nuevo. Overlay full-screen con backdrop blur. Tarjeta `card rounded-xl` centrada. Indicador de 4 pasos con dots conectados por línea. Paso 1 (perfil/link a settings), Paso 2 (crear tipo de clase via POST /class-types), Paso 3 (crear plan via POST /plans con priceCents=precio*100), Paso 4 (invitar staff via POST /users + pantalla de celebración con accesos rápidos). Botón X cierra en cualquier paso. "Hacer despues" en pasos 2 y 3 avanza sin bloquear. Pantalla celebración con 3 accesos rápidos (clases, alumnos, reportes). CSS vars en todos los colores.
- `apps/web/app/dashboard/layout.tsx`: import OnboardingWizard (línea 6). Estado `showOnboarding` (línea 115). useEffect que consulta GET /class-types + GET /plans en paralelo (líneas 198-220) — solo ADMIN/SUPER_ADMIN, respeta `fitapp_onboarding_done` en localStorage. Montura del wizard al final del JSX (líneas 773-783), cierre guarda `fitapp_onboarding_done`.
- TypeScript: 0 errores nuevos (solo errores preexistentes en e2e/fixtures).

**Pendiente para qa-engineer**: E2E del flujo wizard (gym sin class-types ni planes → wizard aparece → completar pasos → localStorage marca done → wizard no reaparece); verificar X cierra y guarda flag; verificar "Hacer despues" avanza; verificar pantalla celebración y navegación.

- `apps/web/app/dashboard/classes/page.tsx` (WodEditorModal): campo `scoreType` agregado al estado del formulario (default `'REPS'`, lee `wod.scoreType` si existe). Incluido en payload de `save()`. UI: bloque de pills con 5 opciones (REPS/TIME/WEIGHT/ROUNDS/CUSTOM) antes de la sección de bloques de movimientos.
- `apps/web/app/dashboard/wods/page.tsx`: reescrito desde redirect a página real. Lista WODs de últimos 60 días + próximos 14. Tarjeta por WOD con badge de scoreType y botón "Ver pizarra" → `/dashboard/wods/${id}/leaderboard`. Skeleton loading + error state con retry.
- `apps/web/app/dashboard/wods/[id]/leaderboard/page.tsx`: nueva página. Header con info del WOD (título, fecha, scoreType con icono). Dos columnas RX/Scaled. Skeleton + error con retry + empty state. Modal de registro de resultado (selector de atleta con búsqueda, campo score, toggle RX/Scaled, notas). Solo visible para COACH/ADMIN. Consume: `GET /wods/:id`, `GET /wods/:id/leaderboard`, `POST /wods/:id/results`, `GET /users?role=MEMBER`.
- `apps/web/app/dashboard/layout.tsx`: item "Pizarra" con icono `Trophy` agregado a `allNavItems` (entre Clases y Planes, `coachAllowed: true`). Import `Trophy` añadido a lucide-react.

**Pendiente para qa-engineer**: E2E del flujo registrar resultado; verificar columnas RX/Scaled; verificar que el scoreType guardado en el editor persiste al reabrir.

**Última actuación previa**: 2026-06-11 — Dashboard modernizado (5 mejoras UI en page.tsx).

- `DashboardSkeleton`: reemplaza el spinner de texto. Muestra header, KPI strip y grid con tarjetas placeholder animadas (`skeletonPulse` keyframe inline). Usado en admin view y coach view.
- `Sparkline`: reemplaza `MiniBarChart` (eliminado). SVG con línea suave bezier, área degradada y punto final. Dos referencias actualizadas en la sección de ocupación de clases.
- Tarjeta "Salud del box": nueva en columna derecha (entre Composición y Inactivos). Badge Excelente/Regular/Critico con color condicional, número grande de `activeRate%`, barra de progreso y 3 métricas (Por vencer / Sin membresía / En trial).
- Coach view rediseñado: fetch real de clases y WODs del día en `useEffect` (eliminado el `setLoading(false)` temprano). Grid 3+2 columnas con lista de clases (badge EN VIVO, color por ocupación), tarjeta WOD del día con botón Gestionar/Publicar, y 3 accesos rápidos en grid (sin WODs, ya está en la tarjeta).
- Animaciones escalonadas: `animationDelay: \`${i * 60}ms\`` en KPI cards y `animationDelay` en tarjetas del grid derecho (0ms, 60ms, 120ms, 180ms, 240ms).
- TypeScript: 0 errores nuevos. Errores preexistentes en e2e/fixtures sin cambio.

**Última actuación previa**: 2026-05-06 — Pantalla Fintoc conciliación bancaria implementada.

- `apps/web/app/dashboard/fintoc/page.tsx`: pantalla completa `'use client'`. Status card con info de cuenta bancaria. 3 stat cards (Pendientes/Coincidencias/Confirmados hoy). 4 tabs filtrando por `reconciliationStatus`. Tabla con columnas Fecha/Monto/Emisor/Referencia/Estado/Membresía/Acciones. Modal Confirmar (MATCHED prefill membershipId, PENDING input manual). Modal Rechazar (textarea motivo opcional). Paginación server-side limit=50. Botón Sincronizar con estado loading. Error state con Retry button. Carga paralela status+movimientos con `Promise.all`.
- `apps/web/app/dashboard/layout.tsx`: nav item `{ label: 'Conciliacion', href: '/dashboard/fintoc', icon: Landmark, coachAllowed: false }` agregado. Import `Landmark` añadido a lucide-react.
- Build `pnpm build`: 0 errores TypeScript, 37/37 páginas generadas (incluye `/dashboard/fintoc`).

2026-05-05 — Refresh token: store y interceptor Axios actualizados.

- `store/auth.store.ts`: nuevo campo `refreshToken: string | null` (clave localStorage `fitapp_refresh_token`). Nuevo método `setAuth(token, refreshToken, user)`. `login()` persiste `data.refreshToken` si el backend lo devuelve. `logout()` ahora es `async` y llama `POST /auth/logout` con el refreshToken (best-effort) antes de limpiar estado. `switchSede()` también persiste refreshToken.
- `lib/api.ts`: interceptor de respuesta reescrito. Ante 401 con refreshToken disponible → llama `POST /auth/refresh`, rota tokens, reintenta la request original. Múltiples 401 simultáneos se encolan y se reintentan juntos. Si el refresh falla o la request fallida era `/auth/refresh` → logout inmediato. Flag `_retry` evita loops infinitos. Importación lazy del store evita ciclo de dependencias.
- Build `pnpm build` verificado: 0 errores TypeScript, 36/36 páginas generadas.
- El endpoint `/auth/refresh` y `/auth/logout` en el backend está pendiente de implementación (architect/backend-dev). El interceptor hace logout limpio con 404 por ahora.

2026-04-30 (inferido del código): Implementados dashboard completo, importación Excel (WODs, clases, tipos de clase), pantalla de alertas IA, evolución de alumnos, comprobantes de transferencia, QR scanner, branding dinámico, superadmin.

### mobile-dev

**Última actuación**: 2026-06-15 — Refactor BottomSheet: 7 bottom-sheets manuales reemplazados por el componente `BottomSheet` unificado en 7 archivos. Modales full-screen (BenchmarksScreen, MemberWodScreen, ProfileScreen) intactos.

**Archivos modificados**:
- `HomeScreen.tsx`: 1 bottom-sheet (detalle de clase). `Modal` eliminado del import.
- `PlanesScreen.tsx`: 1 bottom-sheet (`PayModal`). Modal Fintoc WebView (full-screen) conservado. `Modal` sigue en import para Fintoc.
- `ProgressScreen.tsx`: 2 BottomSheets independientes para el flujo de 2 pasos del modal RM (paso 1: picker de movimiento, paso 2: ingresar peso). `Modal` eliminado del import.
- `admin/CreateClassScreen.tsx`: 2 bottom-sheets (Type Picker + Coach Picker). `Modal` eliminado del import.
- `admin/CommunicationsScreen.tsx`: 1 bottom-sheet (Member Picker). `Modal` + `ScrollView` del sheet eliminados del import.
- `admin/CreateWodScreen.tsx`: 1 bottom-sheet (Type Picker). `Modal` eliminado del import.

**Estilos eliminados**: `modalOverlay`, `modalSheet`, `modalHandle`, `modalCard`, `overlay`, `sheet`, `sheetTitle`, `pickerSheet`, `weightSheet`, `modalHeaderRow`, `modalTitle`, `cancelText`, `modalMovName` — solo los relativos al wrapper del bottom-sheet. Contenido de los modales preservado exactamente.

**Anteriores**: todos los modales full-screen (`pageSheet`, WebView) sin cambios.

**Última actuación previa**: 2026-06-12 — ProfileScreen: mejoras menores en las secciones de días como miembro y récords personales. (1) Stat de días como miembro: texto `${memberDays} dias como miembro` → `🏋️ ${memberDays} días entrenando` (cero días → `🏋️ Miembro desde hoy`). (2) Sección "Mis récords": removida la condición `topRms.length > 0` del bloque exterior — la sección siempre se renderiza con el título "Mis récords"; cuando `topRms` está vacío muestra "Aún no tienes récords registrados" en lugar de ocultar la sección. El link "Ver todos" solo aparece si hay registros. Estilos de las tarjetas de RM ajustados a `flex: 1`, `alignItems: 'center'`, `backgroundColor: rgba(255,255,255,0.05)`, `borderColor: rgba(255,255,255,0.1)` — alineados con el diseño solicitado. Datos de membresía, auto-renovación, cambio de contraseña y logout sin cambios.

**Última actuación previa**: 2026-06-12 — Reserva rápida en HomeScreen (ajuste). La feature ya estaba implementada. Corregido: `Alert.alert('Error', msg)` → `Alert.alert('Aviso', msg)` en `handleBook` catch (linea 148). Sin cambios de comportamiento ni de lógica.

**Última actuación previa**: 2026-06-12 — Formulario "Registrar mi resultado" en MemberWodScreen. Modal slide-up con form adaptado por scoreType.

**MemberWodScreen — formulario de resultado** (`apps/mobile/src/screens/MemberWodScreen.tsx`):
- Estado nuevo: `myResult: MyResult | null`, `logModalVisible: boolean`.
- `fetchLeaderboard` usa `Promise.allSettled` para cargar leaderboard + `GET /wods/:id/results/me` en paralelo. Si la request de /me falla o devuelve null, `myResult` queda null sin bloquear la pantalla.
- Botón flotante visible solo para `user?.role === 'MEMBER'`. Estado visual dual: primario opaco si sin resultado, borde semitransparente si ya hay resultado con texto "Mi resultado: X (RX/Scaled)". Hint "Toca para actualizar".
- `LogResultModal`: `Modal` con `animationType="slide"` y `presentationStyle="pageSheet"`. `KeyboardAvoidingView` para iOS/Android. Preload de valores cuando `myResult` existe. Toggle RX/Scaled con accesibilidad (`accessibilityRole="radio"`). Inputs adaptativos por scoreType: TIME (dos campos min/seg separados con validación seg 0-59), REPS/ROUNDS/WEIGHT (un campo numérico con placeholder apropiado), CUSTOM (texto libre + número opcional). Notas multiline maxLength=200 con contador. Validación local antes del POST con `Alert.alert` para mensajes de error. Submit hace `POST /wods/:id/results/me`, llama `onSaved(data)` + cierra modal + refresca leaderboard.
- Endpoints: `GET /wods/:id/results/me`, `POST /wods/:id/results/me`.
- Scoreype default: `'REPS'` si ni leaderboard ni route.params lo proveen.

**Última actuación previa**: 2026-06-11 — MemberWodScreen nueva (leaderboard solo lectura para MEMBER). HomeScreen WOD card navegable.

**MemberWodScreen** (`apps/mobile/src/screens/MemberWodScreen.tsx`):
- Pantalla solo lectura. Acepta `route.params`: `wodId`, `wodTitle?`, `wodDate?`, `scoreType?`.
- Consume `GET /wods/:id/leaderboard`. Muestra RX y Scaled en secciones verticales separadas con `CategorySection`.
- Medallas 🥇🥈🥉 para top 3 de cada categoría. Fila del usuario actual resaltada (borde izquierdo primario + texto "yo").
- Stats row con totales: Resultados / RX / Scaled. `ScoreTypeBadge` en el header con color por tipo.
- Sin formularios ni botones de edición. `useNavigation + useRoute` (sin props de navegación directas).
- Header con boton ← navegación back. Error state con retry. Loading state con `ActivityIndicator`.

**AppNavigator.tsx** — `MemberHomeStack()` nuevo: wrappea `HomeScreen` (ruta `HomeMain`) y agrega `MemberWodScreen` (ruta `MemberWod`). Tab `Home` ahora usa `MemberHomeStack` en lugar de `HomeScreen` directamente.

**HomeScreen.tsx** — WOD card envuelto en `TouchableOpacity`. `onPress` navega a `MemberWod` con `{ wodId, wodTitle, wodDate, scoreType }`. Hint "Ver pizarra →" al pie del card (estilo `wodLeaderboardHint`).

**Última actuación previa**: 2026-06-11 — WODScreen rediseñado con Pizarra (leaderboard), tabs de tipo de clase y cargas personales.

**WODScreen rediseñado** (`apps/mobile/src/screens/WODScreen.tsx`):
- Tabs horizontales de tipo de clase con color dinámico por tipo. "Todos" seleccionado por defecto.
- Tarjeta glassmorphism (`rgba(255,255,255,0.05)`) por WOD con barra accent del color del tipo de clase.
- Badge de scoreType: TIME/REPS/WEIGHT/ROUNDS/CUSTOM con emoji e icono de color propio.
- Bloques con movimientos: inline con `MovementRow` (carga calculada del backend, weight Rx, o % si no hay RM).
- Pizarra: `GET /wods/:id/leaderboard` por WOD al cargar. Top 5 RX + Top 5 Scaled con medallas 🥇🥈🥉. Fila del usuario autenticado resaltada (borde izquierdo primario). Botón "Ver todos (+N)" para expandir. Cero recálculo en cliente.
- Mis cargas: `GET /wods/class/:classId/my-loads` por WOD, mostradas inline en cada movimiento y como bloque resumen.
- `RefreshControl` + `useSafeAreaInsets` para padding top correcto.
- TypeScript estricto: interfaces tipadas (`Wod`, `LeaderboardData`, `LeaderboardEntry`, `WodBlock`, `WodMovement`, `MyLoad`). Sin `any` en props. Llaves balanceadas (793 líneas).
- Nota: la pantalla existe pero no está en el tab navigator (ProgressScreen ocupa esa pestaña). Puede importarse cuando sea necesario o añadirse como pantalla dentro de un stack.

**Última actuación previa**: 2026-06-10 — HomeScreen refactorizado, ProgressScreen nueva, ProfileScreen limpiado, ClassesScreen mejorado.

**ProgressScreen nueva** (`apps/mobile/src/screens/ProgressScreen.tsx`):
- Reemplaza la pestaña WOD del navigator de MEMBER (ícono `trending-up`, label "Progreso").
- Tab "Marcas personales": RMs agrupados por categoría (usa `movementLibrary` del gym como fuente única). Card por categoría, peso actual destacado, indicador `+X kg ↑` en verde. Botón "Registrar nueva marca".
- Tab "Gimnasia": habilidades del gym desde `/skills`, barra de progreso por skill, hitos con dot check, tap para marcar como logrado (`POST /gymnastic-progress/me`). Badge "Siguiente: X" al pie.
- Modal de agregar RM en **2 pasos**: Paso 1 — picker de movimientos del gym con búsqueda (sin texto libre, `SectionList` agrupado por categoría). Paso 2 — peso y notas + botón Cancelar y "← Cambiar" para volver al listado.
- Categorías resueltas con `movementLibrary[i].category` si existe, fallback a tabla estándar CF.

**HomeScreen refactorizado** (`apps/mobile/src/screens/HomeScreen.tsx`):
- Membresía fusionada dentro del bloque hero (nombre + plan pill + días restantes + fecha de vencimiento). Ganancia de espacio vertical.
- Campana de notificaciones movida al interior del bloque hero, esquina superior derecha.
- "Mi próxima clase": muestra todas las clases del mismo día (no solo la primera).
- Pizarra: renderiza `wod.blocks[].movements` (corregido bug que usaba `wod.movements` inexistente). Con 2+ tipos de clase del día → tabs horizontales de selección; contenido único que cambia al tocar la pestaña.
- Colores del bloque hero alineados con estilo glass del bloque "próxima clase" (`rgba(255,255,255,0.08)` background, sin fondos sólidos chilenos en pills).

**ClassesScreen mejorado** (`apps/mobile/src/screens/ClassesScreen.tsx`):
- `cancelCutoffMins` cargado desde `/gyms/me`; botón Cancelar deshabilitado dentro de la ventana de corte.
- Booking map tipado con `confirmDeadline?: string | null`. Botón Confirmar muestra cuenta regresiva `⏱ Confirmar · Xm`.

**ProfileScreen limpiado** (`apps/mobile/src/screens/ProfileScreen.tsx`):
- Eliminadas secciones de RMs y progresión gimnástica (ahora viven en ProgressScreen).
- Eliminados: constantes `MOVEMENTS`, `DEFAULT_SKILLS`, `SKILL_GIFS`; estado `rms`, `progress`, `gymSkills`, `showRMModal`, `showSkillModal`, etc.; funciones `saveRM`, `saveProgress`, `saveProgressWithEvidence`, `isMilestoneCompleted`, `getSkillProgress`, `toLibras`; modales RM y Skill.
- Queda: hero con estadísticas de asistencia, info del gym, datos personales, cambio de contraseña, confirmaciones pendientes de waitlist, auto-renovación, QR, logout.

**AppNavigator.tsx**:
- `WODScreen` → `ProgressScreen`. Tab name `WOD` → `Progress`. `TAB_ICONS` actualizado a `trending-up/trending-up-outline`.

---

2026-05-06 — Fintoc Pay integrado en PlanesScreen.tsx (flujo en-app con WebView).

- `GATEWAY_LABEL`, `GATEWAY_ICON`, `GATEWAY_CHECKOUT_PATH`: agregada clave `fintoc_pay` en los tres mapas.
- Estado nuevo en `PayModal`: `fintocWebViewUrl`, `fintocPaymentIntentId`, `pollingStatus` ('idle'|'polling'|'success'|'failed').
- `handleFintocPay(planId)`: llama `POST /payments/checkout/fintoc-pay`, guarda `widgetUrl` y `paymentIntentId`, activa polling.
- `closeFintocWebView()`: limpia los tres estados, cancela polling implícitamente (pollingStatus → idle).
- `useEffect` de polling: interval cada 3s, `GET /payments/fintoc-pay/status/:id`. SUCCEEDED → cierra WebView + `onPaid()` + Alert. FAILED → cierra WebView + Alert error. Timeout 5 min → cierra WebView + Alert "en proceso". Cleanup correcto con `clearInterval` + `clearTimeout`.
- Info box: caso `fintoc_pay` con texto explicativo antes del ternario transfer/online.
- Botón de acción: tercer branch `fintoc_pay → handleFintocPay(plan.id)` sin romper transfer ni online checkout.
- Modal WebView full-screen: header con título + "Verificando..." si polling activo + botón X. `<WebView>` con `startInLoadingState` + `renderLoading` con `ActivityIndicator`. Estilos nuevos: `fintocModalContainer`, `fintocHeader`, `fintocHeaderTitle`, `fintocHeaderClose`, `fintocLoading`.
- Import: `import { WebView } from 'react-native-webview'` (paquete v13.15.0 ya instalado).
- TypeScript: 0 errores nuevos. Errores preexistentes en `MainScreen.tsx` y `themes.ts` sin cambio.
- Endpoint consumido: `POST /payments/checkout/fintoc-pay` (body: planId) + `GET /payments/fintoc-pay/status/:paymentIntentId`.

2026-05-05 — Refresh token client: `store/auth.store.ts` + `lib/api.ts` actualizados.
- `AuthState` tiene nuevo campo `refreshToken: string | null` persistido en `fitapp_refresh_token` (AsyncStorage).
- Nueva acción `setTokens(token, refreshToken)` — usada por el interceptor para actualizar tokens tras renovación exitosa.
- `login()` guarda `data.refreshToken` si el backend lo devuelve (retrocompatible si aún no existe).
- `logout()` hace `POST /auth/logout` con `refreshToken` (best effort) antes de limpiar store.
- `loadFromStorage()` carga también `fitapp_refresh_token` al arrancar la app.
- `lib/api.ts`: response interceptor nuevo — ante 401 llama `POST /auth/refresh`, rota tokens, reintenta petición original. Evita loop infinito con flag `_retry` y chequeando que la petición fallida no sea `/auth/refresh`. Dependencia circular resuelta con `import()` diferido.
- Errores TS preexistentes en `MainScreen.tsx` y `themes.ts` (no relacionados con este cambio).

2026-04-30 (inferido del código): Implementadas todas las pantallas críticas: login, home, clases, WOD, reservas, profile, QR, benchmarks, planes, admin screens (members, payments, WOD management, QR scanner).

### product-owner

**Actuación**: 2026-10-06 — Evaluación de alcance (sin cambios de código): ¿duración de membresía configurable por gym en vez de los 30 días fijos?

**Contexto**: durante QA de esta semana (fix de `maxClasses` atado al período real `membership.startsAt/endsAt`), Cristian propuso al pasar que cada box pudiera configurar su propia duración de membresía en vez de `MEMBERSHIP_DAYS = 30` fijo (`apps/api/src/lib/membership.ts`). No se implementó nada; se pidió solo veredicto de producto.

**Decisión: POSTERGADO** (no bloquea MVP, no hay trade-off ofrecido).
- `docs/WEB_REQUIREMENTS.md` §4.6 ya documenta esto como decisión de negocio **confirmada dos veces** (2026-06-13 y 2026-09-27): "la duración no es configurable". Hay migración de normalización (`20260927000000_plan_duration_always_30`) y el selector de duración fue **retirado** de web y mobile a propósito. Reabrir esto ahora reintroduce complejidad recién eliminada, sin que ningún cliente real lo haya pedido — es el patrón "Cristian cambia de opinión durante QA" que este rol existe para frenar.
- Costo estimado: medio-alto. Tocaría `plans.service.ts` (`assignMembership`/`renewMembership`), ~10 ocurrencias en `payments.service.ts`, el cron de auto-renovación, UI de planes en web y mobile (recién removida), y actualizaría tests en `plans.integration`, `autorenew.integration`, `activateMembership.integration` y el E2E crítico — todos asumen 30 días fijos hoy.
- No se tocó `BACKLOG.md` ni `docs/WEB_REQUIREMENTS.md`: no corresponde agregarlo al backlog todavía porque no hay trade-off explícito de Cristian ni demanda real documentada. Si él decide priorizarlo, agregar a `BACKLOG.md` bajo "📦 Backlog post-MVP" con el trade-off que él elija, y definir ANTES con él si es campo de `Plan` (como ya existe `maxClasses`) o default a nivel `Gym` — son lecturas distintas de "cada box lo decide" y no deben asumirse (ver memoria `feedback_ask_dont_assume`).

**Recomendación al usuario**: nadie por ahora — es un "no por ahora" documentado. Si Cristian insiste en priorizarlo, invocar primero a **él mismo** (decisión: Plan vs Gym) y recién después a **architect** (modelo de datos + migración) y **qa-engineer** (impacto en las suites existentes que asumen 30 días).

**Nota aparte (housekeeping, no bloquea nada)**: este repo (`fitapp`, antes referido como FitHub) no tiene un archivo `requirements_v1_5.md` en disco — el documento de requerimientos vigente es `docs/WEB_REQUIREMENTS.md` ("Panel de Administración · v1.5"), cuya numeración de secciones (§4.6 planes, §5 pantallas pendientes, §8 modelo de datos) no coincide con la convención `§3/§4/§5/§8` de mis instrucciones de rol (MVP/Fase 2/backlog/multi-idioma). El backlog post-MVP real (multi-sede, marketplace, Webpay Plus, multi-idioma, CSV) vive en `BACKLOG.md`, no en `WEB_REQUIREMENTS.md`. Sigo la convención ya usada por mi actuación anterior (2026-05-06, línea de arriba) de tratar ambos documentos como la fuente de verdad combinada.

---

**Actuación**: 2026-05-06 — Tres decisiones de scope aplicadas a BACKLOG.md:

1. **Stripe → post-MVP**: Stripe sandbox eliminado de 🔴. Stripe (checkout, auto-renovación, sandbox) movido a bloque post-MVP con nota de contexto: no viable para cobros domésticos en CL. El item de auto-renovación en 🔴 actualizado para aclarar que aplica solo a pasarelas activas (Stripe excluido hasta post-MVP).

2. **Fintoc Payments (Pay by Bank) → nuevo item aprobado en 🟡**: `[NEW]` agregado bajo "Pasarelas restantes". Responsable: payments-specialist + architect. Estimación: 2-3 días. Diferenciado explícitamente de Fintoc Movements (conciliación, ya implementada).

3. **Prioridad de sandboxes en 🟡 reordenada**: Flow (PRIORIDAD 1), Khipu (PRIORIDAD 2), Mercado Pago (PRIORIDAD 3), resto sin prioridad inmediata. El E2E de pre-release actualizado para reemplazar Stripe por Flow/transferencia.

**Archivos modificados**: BACKLOG.md (no se tocó requirements_v1_5.md, las tres decisiones son de prioridad/scope, no de requisitos).

**Recomendación**: invocar payments-specialist para que planifique el sandbox de Flow como primera tarea. Invocar architect si Fintoc Payments (Pay by Bank) requiere nuevas tablas o contratos de API antes de que payments-specialist lo implemente.

### devops

**Ultima actuacion**: 2026-05-05 — Setup inicial CI/CD y produccion.

**Archivos creados**:
- `.github/workflows/ci.yml` — CI en cada push/PR: lint + test-api (con Prisma mocks, sin DB real) + build-api + build-web. Node 20, pnpm 9.
- `.github/workflows/deploy.yml` — CD con aprobacion manual via `environment: production`. Placeholders para Railway, Render, VPS.
- `docker-compose.prod.yml` — Stack completo para VPS: Postgres 16, Redis 7, API, Web, Nginx + Certbot (Let's Encrypt).
- `nginx/nginx.conf` — Reverse proxy: api.dominio.com → :3001, app.dominio.com → :3000. SSL configurado.
- `.env.production.example` — Todas las variables documentadas (DATABASE_URL, JWT_SECRET, Stripe, MercadoPago, Khipu, Kushki, MACH, Fintoc, Anthropic, SMTP, Sentry, S3).
- `scripts/deploy.sh` — Deploy manual en VPS (git pull + prisma migrate deploy + docker compose up).
- `apps/api/src/lib/sentry.ts` — Inicializacion de Sentry preparada (codigo comentado, lista para activar).
- `docs/devops.md` — Documentacion completa de infraestructura.

**Cambios en archivos existentes**:
- `apps/api/src/index.ts` — Agregado endpoint `/healthz` que valida Postgres antes de responder.
- `apps/api/package.json` — Agregado `@sentry/node@^8.0.0` en dependencies (no instalado aun — correr `pnpm install` cuando se active Sentry).

**Bloqueados por decision de Cristian**:
- Plataforma de backend (Railway / Render / VPS) — descomentar bloque en deploy.yml
- Dockerfiles de API y Web (solo si VPS)
- DSN de Sentry para activar monitoreo
- Dominio real (reemplazar dominio.com en nginx.conf)

---

## Notas para Cristian

1. **`calculateLoad` integrada y testeada (100%).** `wod.service.ts` ya llama a `calculateLoad` y devuelve `recommendedKg` calculado por género. 26 tests verdes.

2. **Bug Stripe corregido.** `/payments/webhook` ahora usa `rawBody`. La verificación de firma funciona. Sigue sin haber tests contra sandbox real — ese es el próximo paso.

3. **Multi-tenancy es el riesgo más alto sin resolver.** Los servicios filtran por `gymId` del JWT pero nadie ha verificado que un atacante no pueda ver datos de otro gym manipulando el token o los query params. Sin tests de aislamiento, no se puede hacer release.

4. **Las 8 pasarelas están codeadas pero ninguna fue probada contra sandbox real.** El riesgo de cobros fallidos en producción es alto. Priorizar Stripe primero (la única con sandbox disponible de inmediato).

5. **Vitest instalado y funcionando.** Scripts: `pnpm test`, `pnpm test:watch`, `pnpm test:coverage`. La pirámide de tests puede crecer ahora.

---

### devops
**Última actuación**: 2026-06-15 — Checklist pre-deploy ejecutado. 7 controles de seguridad aplicados. Dockerfiles creados. Plataforma elegida: Railway.

**Controles aplicados**:
- `@fastify/helmet` → HSTS + X-Content-Type + X-Frame en todos los responses de la API
- CORS restrictivo → origin: función que valida contra `FRONTEND_URL`; requests sin origin (mobile) siempre pasan
- Rate limit → global 120 req/min; auth routes 10 req/15min
- JWT_SECRET guard → `process.exit(1)` si no está configurado
- Error handler seguro → oculta stack traces en producción
- Next.js security headers → CSP, HSTS, X-Frame, Referrer, Permissions-Policy en `next.config.ts`
- RLS PostgreSQL → activo en 10 tablas; **pendiente middleware Fastify** que inyecte `app.current_gym_id` antes de cada query
- `@fastify/jwt` actualizado 10.0.0 → 10.1.0 (3 CVEs críticos resueltos)

**Archivos nuevos**: `apps/api/Dockerfile`, `apps/web/Dockerfile`, `apps/api/.dockerignore`, `apps/web/.dockerignore`, `apps/api/.env.example`, `apps/web/.env.example`, `apps/api/prisma/migrations/20260616000000_enable_rls/migration.sql`, `.claude/agents/security.md`

**Plataforma elegida**: Railway (API + Web + Postgres + Redis), dominio + CDN en Cloudflare. Ver `docs/SECURITY.md` y `docs/devops.md` para pasos detallados.

**Pendiente crítico**: middleware Fastify para `SET LOCAL app.current_gym_id = $gymId` antes de cada request autenticado. Sin esto el RLS no funciona. Ver `docs/SECURITY.md § P1`.

**2026-06-18 — Cumplimiento tiendas**:
- `apps/mobile/app.json`: NSLocation agregado, NSMicrophone eliminado, NSCamera corregido, android.permissions explícitos, plugins expo-camera/location/notifications añadidos
- `DELETE /users/me` en users.routes.ts (obligatorio Google Play — eliminación de cuenta desde la app)
- `ProfileScreen.tsx`: sección Legal (Privacidad + Términos) + botón "Eliminar mi cuenta" con BottomSheet de confirmación
- **Pendiente Cristian**: publicar Privacy Policy y ToS en URL pública → actualizar links en ProfileScreen → llenar Data Safety (Play) y App Privacy (App Store Connect)

**2026-10-12 — Acceso a Railway producción + redeploy a `master` + fix de auto-deploy (CIERRA el tema deploy, precursor de `docs/PLAN_DE_PRUEBAS_PRODUCCION.md`)**:

- **Acceso**: CLI `@railway/cli` instalado via `npm install -g` (bin en `~/.npm-global/bin`, agregar al PATH). Ya había sesión válida (`railway whoami` → cristian silva, silvacrist@gmail.com). Proyecto `patient-serenity` (ID `64161894-1b63-4c8f-a4bf-bd2053107bd9`), ambientes `production` (ID `61e71eba-8ac0-4554-b4db-fed704b56121`) y `staging` (ID `9d9806e0-7815-4e75-9797-4d3d7ddc8b13`). Servicios (mismo `serviceId` en ambos ambientes): `api` = `32108344-0f12-4de8-a2d6-06af27248bfc`, `web` = `3f97b4a9-9fa3-4233-bba1-d5669ec926e5`.
- **URLs reales de producción** (en `.env.production`, no versionado, como `RAILWAY_API_URL`/`RAILWAY_WEB_URL`):
  - API: `https://api-production-ff3c.up.railway.app`
  - Web: `https://web-production-1f7d5.up.railway.app`
- **Hallazgo inicial**: producción corría commits muy viejos (API en PR #43, web en un commit aún anterior — ~90-99 commits atrás de `master`/PR #89), pese a que se asumía auto-deploy activo. Causa raíz: `serviceInstanceAutoDeployStatus` (GraphQL) daba `{enabled: false, canEnable: true}` en los 3 pares revisados — el repo estaba conectado (`source.repo`, `hasEverDeployed: true`) pero el auto-deploy nunca se había activado.
- **Resolución (Cristian, desde su propia terminal — las mutaciones de escritura en producción están bloqueadas para este agente por el sandbox)**:
  1. Redeploy manual de `api` a `master` vía dashboard (botón Deploy/Redeploy).
  2. Redeploy manual de `web` a `master` vía dashboard.
  3. `railway service source connect --repo szcris001/fitapp --branch master --service <api|web> --environment <production|staging>` corrido para los 4 pares — recrea el deployment trigger (lo que faltaba) y de paso disparó un redeploy adicional en cada uno.
- **Estado final verificado (2026-10-12, vía `railway api` GraphQL sobre cada deployment, no solo por fecha)**:
  - `api`/production: deployment `714dda27-c951-4029-af08-e5b4e0882784`, `status: SUCCESS`, `branch: master`, `commitHash: 8fa8df5c67f9115bd797f35d2cf31070006364bf` ✅ (= HEAD de `master`/`origin/master`, PR #89, verificado también con `git log origin/master -1`).
  - `web`/production: deployment `a611a86c-46d9-4c39-b05f-bc5cfb0307e7`, `status: SUCCESS`, `branch: master`, `commitHash: 8fa8df5c67f9115bd797f35d2cf31070006364bf` ✅ (mismo commit).
  - Auto-deploy (`serviceInstanceAutoDeployStatus`) ahora `enabled: true` en los 4 pares: `api`/production, `web`/production, `api`/staging, `web`/staging. Ya no debería volver a desincronizarse de `master`.
  - Health post-deploy: `GET /health` → 200, `GET /healthz` → 200 `{status:ok, db:ok}` en API producción. `GET /login` → 200 en web producción (headers de seguridad presentes: CSP, HSTS, X-Frame-Options, etc. — no hay header de versión/commit expuesto, por diseño).
- **Pendiente, no bloqueante**: verificar manualmente en el dashboard de Railway si las pasarelas de pago (`STRIPE_SECRET_KEY`, `MERCADOPAGO_ACCESS_TOKEN`, `FINTOC_API_KEY`, etc.) están en modo live o test — bloqueado para este agente por el sandbox (`railway variables` denegado tanto en lectura de valores como `--help`).
- Repo del agente quedó linkeado a `patient-serenity` / `production` / servicio `api`. Cambiar ambiente/servicio con `railway environment <nombre>` / `railway service <nombre>`.
- **Verificación del fix (2026-10-12, PR #90 "refresh de token /superadmin + fast-jwt", commit `08baad4f02fb48399f8ab2586ced81d67f3b6edd`)**: el auto-deploy funcionó solo, sin tocar el dashboard. `api` y `web` de producción iniciaron build ~1 minuto después del merge (`createdAt: 2026-10-12T15:04:05Z` en ambos deployments, `reason: "deploy"`, vs. merge commit `2026-10-12T12:04:03-03:00` = `15:04:03Z`) y terminaron en `SUCCESS` con `commitHash: 08baad4f...` en ambos. Health OK (`/health`, `/healthz`, `/login` → 200). Auto-deploy confirmado funcionando end-to-end — no hace falta seguir de guardia por esto.

---

## security

**Última actuación**: 2026-11-22 — Auditoría pre-deploy de `feat/gym-billing-gateways` (cobro Tribu-Box -> gyms: Flow/Stripe/transferencia). Veredicto: apto con condiciones (ver abajo). Sin críticos/altos de código.

**Corregido**: ALTO `pnpm audit` (effect ReDoS vía prisma CLI) -> override `effect@3` en `pnpm-workspace.yaml` + lockfile (audit exit 0). BAJO: timeout 15 s (`AbortSignal`) en los fetch a Flow (create/getStatus) en `gym-billing.service.ts`; guard `https://` al redirigir en `SubscriptionPayModal.tsx`.

**Pendiente / condiciones de deploy**: (1) pre-check de duplicados antes de la migración del unique `(gateway,gatewayOrderId)` (el webhook Stripe viejo no era idempotente: puede haber filas duplicadas); (2) credenciales `billingGateways` en claro en DB (decisión D1 abierta); (3) verificar `trustProxy` en prod (no está seteado: `req.ip` podría ser el del proxy y los rate limits compartirse); (4) retirar alias `/superadmin/gym-payments/flow/confirm` ~2026-12-06.

---

**Actuación anterior**: 2026-10-06 — Fix de `pnpm audit --audit-level=high` bloqueando CI en `master` (PR #88, `fix/security-audit-high-vulns`, no mergeado aún).

**Hallazgos corregidos** (overrides en `pnpm-workspace.yaml`, patch dentro del mismo major):
- ALTO: `source-map-js <1.2.2` (GHSA-68fv-2mgg-jv7q, DoS event-loop) vía `apps/api > @vitest/coverage-v8 > magicast` → `>=1.2.2 <2`
- ALTO: `compression <1.8.2` (GHSA-vc2v-76pw-4v95, memory leak DoS) vía `apps/mobile > expo > @expo/cli` → `>=1.8.2 <2`
- CRÍTICO (nuevo, publicado el mismo 2026-10-06): `shell-quote` (GHSA-pqg4-j6r4-53mv, command injection) vía `apps/mobile > react-native > react-devtools-core`; override existente `>=1.9.0 <2` resolvía a 1.10.0 vulnerable → endurecido a `>=1.11.0 <2`

Verificado: `pnpm audit --audit-level=high` exit 0 (25 low/moderate preexistentes sin tocar, fuera de scope). `pnpm build` (api+web), `pnpm vitest run` en apps/api (1099 tests/45 archivos) y `pnpm vitest run --coverage` pasan. `pnpm typecheck` en mobile y `pnpm lint` en web sin errores nuevos.

**Pendiente**: mergear PR #88 para desbloquear CI de otros PRs abiertos (ej. #87). Ver memoria `dependency_audit_pattern.md` en `.claude/agent-memory/security/` para el patrón de overrides/ignoreGhsas de este repo.

---

**Actuación anterior**: 2026-06-25 — Auditoría completa de auth/multi-tenancy. 6 vulnerabilidades corregidas.

**Hallazgos corregidos**:
- CRÍTICO: Path traversal en `/uploads/avatars/:filename`, `/uploads/:filename`, `/uploads/evidence/:filename` — `safeResolvePath()` implementado en `index.ts`
- ALTO: JWT sin expiresIn en `POST /gyms/switch-sede` — ahora usa `process.env.JWT_EXPIRES_IN ?? '15m'`
- ALTO: `POST /auth/refresh` sin rate limit — ahora usa `authRateLimit` (10 req/15min en prod)
- MEDIO: `/auth/me PUT` — email uniqueness verificaba cross-tenant; ahora filtra por `gymId`
- MEDIO: `PATCH /classes/:id` — `coachId` y `classTypeId` del body no verificados contra gymId; añadida validación
- MEDIO: `/uploads/evidence/:filename` sin autenticación — ahora requiere JWT + ownership del progress
- DISEÑO: `SUPER_ADMIN` con `gymId=null` podía pasar `requireAdmin` y llegar a endpoints de gym — bloqueado en middleware con allowlist de rutas permitidas
- BAJO: `GET /ai/athlete-projection/:userId` — MEMBER podía pasar userId arbitrario (aunque service lo ignoraba); denegación explícita añadida

**RLS ampliado** (nueva migración `20260625000000_rls_missing_tables`):
- 8 tablas adicionales cubiertas: Membership, Booking, RmRecord, GymnasticProgress, GymSkillMilestone, WodBlock, WodMovement, BenchmarkResult

**Pendiente (requiere acción externa)**:
- Middleware Fastify para inyectar `SET LOCAL app.current_gym_id` en cada request — sin esto el RLS no actúa
- Aplicar migración `20260625000000_rls_missing_tables` en producción
- `pnpm audit` en CI — verificar 0 high/critical tras cambios

**Riesgos residuales confirmados (aceptados por diseño)**:
- Lockout login es in-memory (se pierde al reiniciar instancia) — Redis recomendado si se escala horizontal
- `allowedPlanIds` en PATCH /classes/:id no verifica que los planIds sean del gym correcto (los planes de otro gym simplemente no existirían en producción por multi-tenancy, pero se debería añadir validación explícita)

---

## Tips para mantener este archivo útil

- Si un agente olvida actualizar su sección, recuérdaselo: "update STATE.md"
- Mantén cada sección en menos de 10 líneas. Si crece mucho, resume
- Antes de invocar un agente, dile: "lee STATE.md sección [nombre]"
- Este archivo es lo único que sobrevive entre sesiones. Si está vacío, los agentes arrancan ciegos
