# Document Management Platform (Multi-Tenant ABAC Vault)

Plataforma documental empresarial multi-tenant con control de acceso basado en atributos (ABAC), versionamiento inmutable, bloqueo pesimista (`checkout` / `checkin`), flujo de aprobación/rechazo (`APPROVER`), *Forward-Rollback*, bitácora forense (`document_audit_logs`) e inspección de seguridad en dos capas (validación local de *magic bytes*/EICAR/SHA-256 + integración opcional VirusTotal BYOK) respaldada por MinIO S3.

---

## Arquitectura y Servicios Locales

| Servicio | Tecnología | URL Local (Navegador / Host) | Red Interna Docker |
| :--- | :--- | :--- | :--- |
| **Frontend** | Next.js 16 + Tailwind CSS | http://localhost:3000 | `frontend:3000` |
| **Core API** | Laravel + Sanctum + ABAC | http://localhost:8000 | `http://core-api:8000` |
| **Doc Processor** | NestJS + MinIO S3 SDK | http://localhost:3001 | `http://doc-processor:3000` |
| **MinIO Console** | MinIO Object Storage UI | http://localhost:9003 | `minio:9000` |
| **PostgreSQL** | PostgreSQL 16 Alpine | `localhost:5433` | `postgres:5432` |

> **Credenciales de consola MinIO (`http://localhost:9003`):** usuario `minio_admin` / contraseña `minio_secret_key`.

---

## ¿Por qué Laravel + NestJS? 

La plataforma divide el backend en dos servicios especializados para combinar **consistencia transaccional** en la lógica de negocio con **procesamiento binario no bloqueante**:

- **Laravel (`services/core-api`) — Gobernanza, Multi-Tenancy, ABAC y Auditoría ACID:**
  - Centraliza el modelo relacional multi-tenant en PostgreSQL (`BelongsToTenant`), la autenticación con **Sanctum** y la autorización granular **RBAC/ABAC** por rol, permiso y departamento.
  - Garantiza integridad transaccional con **bloqueos pesimistas (`lockForUpdate()`)** en `checkout`, `checkin`, `approve`, `reject` y `rollback` (Forward-Rollback), además de registrar cada evento en la bitácora forense inmutable (`document_audit_logs`).
  - Custodia y cifra en reposo las credenciales sensibles (como la API Key BYOK de VirusTotal) para que nunca salgan hacia el frontend ni al procesador de archivos.

- **NestJS (`services/doc-processor`) — Ingesta Binaria, Streaming I/O y Cuarentena S3:**
  - Desacopla la carga de binarios pesados (PDF, DOCX, imágenes, video) del ciclo de peticiones de PHP/Laravel, aprovechando el *event loop* y *streams* de Node.js para manipular buffers y transferencias hacia MinIO S3 sin saturar los *workers* transaccionales.
  - Ejecuta el pipeline de seguridad en dos capas antes de promover un archivo: **Capa 1 local** (validación de *magic bytes* reales, firma EICAR y cálculo SHA-256) y **Capa 2** (consulta interna por hash hacia `core-api` si el tenant habilitó VirusTotal BYOK).
  - Administra físicamente los buckets aislados en MinIO (`quarantine-vault`, `processed-documents` y `audit-logs`) y sirve los streams de descarga auditada a `core-api`.

---

## Levantar el Entorno Localmente

> **Listo para usar tras `git clone`:** Todas las variables necesarias para Docker Compose ya vienen preconfiguradas (`localhost`, base de datos, MinIO y `APP_KEY` de desarrollo), por lo que no necesitas crear archivos `.env` manualmente para probar la plataforma con Docker.

### 1. Construir y levantar todos los contenedores

Desde la raíz del repositorio ejecuta:

```bash
docker compose up -d --build
```

### 2. Inicializar la base de datos (elige una opción)

Una vez que PostgreSQL y `core-api` estén activos, elige cómo deseas iniciar la base de datos:

- **Opción A — Base de datos poblada con datos de demostración (Recomendado):**
  Crea todas las tablas, roles/permisos ABAC, organizaciones demo, usuarios de prueba y expedientes de ejemplo:
  ```bash
  docker compose exec core-api php artisan migrate:fresh --seed
  ```

- **Opción B — Base de datos vacía (solo estructura de tablas, sin datos demo):**
  Crea el esquema completo en PostgreSQL sin usuarios ni documentos de prueba:
  ```bash
  docker compose exec core-api php artisan migrate:fresh
  ```
  *(Opcional: si luego deseas cargar únicamente el catálogo base de roles y permisos sin datos demo, ejecuta `docker compose exec core-api php artisan db:seed --class=RolesAndPermissionsSeeder`.)*

*(Si ejecutas los servicios manualmente fuera de Docker, copia `frontend/.env.local.example` a `frontend/.env.local`, copia `services/core-api/.env.example` a `services/core-api/.env`, genera `php artisan key:generate` y ejecuta el comando correspondiente sin el prefijo `docker compose exec core-api`.)*

### 3. Acceder a la aplicación

Abre tu navegador en:

- **Aplicación Web:** http://localhost:3000
- **API REST (Core API):** http://localhost:8000/api/v1
- **Procesador de Documentos (NestJS):** http://localhost:3001
- **Consola MinIO:** http://localhost:9003

---

## Credenciales de Prueba

Todas las cuentas de demostración sembradas por `TestScenarioSeeder` comparten la contraseña **`password123`**:

| Rol | Tenant | Correo | Contraseña | Acceso Principal |
| :--- | :--- | :--- | :--- | :--- |
| **`SYSTEM_ADMIN`** | Platform Root | `sysadmin@platform.local` | `password123` | http://localhost:3000/admin |
| **`TENANT_ADMIN`** | Clínica de los Olivos | `jhoel.admin.clinica@gmail.com` | `password123` | http://localhost:3000/tenant |
| **`APPROVER`** | Clínica de los Olivos | `patricia.revisora.med@gmail.com` | `password123` | http://localhost:3000/documents |
| **`EDITOR`** | Clínica de los Olivos | `carlos.mendoza.cir@gmail.com` | `password123` | http://localhost:3000/documents |
| **`VIEWER`** | Clínica de los Olivos | `victor.pinto.view@gmail.com` | `password123` | http://localhost:3000/documents |

---

## Pruebas Automatizadas (Core API)

```bash
docker compose exec core-api php artisan test
```
