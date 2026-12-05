<?php

use App\Http\Controllers\AuditLogController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\DocumentController;
use App\Http\Controllers\OrganizationController;
use App\Http\Controllers\SystemController;
use App\Http\Controllers\TenantController;
use App\Http\Controllers\UserController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    // Rutas públicas
    Route::post('/auth/login', [AuthController::class, 'login']);
    // Consulta interna de reputación por hash SHA-256 (la API Key nunca sale de core-api)
    Route::post('/internal/security/check-hash', [TenantController::class, 'internalCheckHash']);

    // Rutas protegidas por Sanctum
    Route::middleware('auth:sanctum')->group(function () {
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::post('/auth/logout', [AuthController::class, 'logout']);

        // Catálogos de Organización (Lectura general + Gestión con dept:manage)
        Route::get('/departments', [OrganizationController::class, 'listDepartments']);
        Route::get('/categories', [OrganizationController::class, 'listCategories']);

        Route::middleware('abac:dept:manage')->group(function () {
            Route::post('/departments', [OrganizationController::class, 'storeDepartment']);
            Route::patch('/departments/{id}', [OrganizationController::class, 'updateDepartment']);
            Route::delete('/departments/{id}', [OrganizationController::class, 'destroyDepartment']);

            Route::post('/categories', [OrganizationController::class, 'storeCategory']);
            Route::patch('/categories/{id}', [OrganizationController::class, 'updateCategory']);
            Route::delete('/categories/{id}', [OrganizationController::class, 'destroyCategory']);
        });

        Route::prefix('documents')->group(function () {
            // Lectura y descarga de documentos (VIEWER, EDITOR, APPROVER, TENANT_ADMIN, SYSTEM_ADMIN)
            Route::get('/', [DocumentController::class, 'index'])->middleware('abac:doc:read');
            Route::get('/{id}', [DocumentController::class, 'show'])->middleware('abac:doc:read');
            Route::get('/{id}/versions', [DocumentController::class, 'versions'])->middleware('abac:doc:read');
            Route::get('/{id}/versions/{versionId}/download', [DocumentController::class, 'download'])
                ->middleware('abac:doc:download');

            // Creación
            Route::post('/', [DocumentController::class, 'store'])->middleware('abac:doc:create');

            // Concurrencia y Control de Candados
            Route::post('/{id}/checkout', [DocumentController::class, 'checkout'])->middleware('abac:doc:checkout');
            Route::post('/{id}/checkin', [DocumentController::class, 'checkin'])->middleware('abac:doc:checkin');
            Route::post('/{id}/discard-checkout', [DocumentController::class, 'discardCheckout'])->middleware('abac:doc:discard_checkout');
            Route::post('/{id}/force-unlock', [DocumentController::class, 'forceUnlock'])->middleware('abac:doc:force_unlock');

            // Gobernanza Forense: Forward-Rollback
            Route::post('/{id}/rollback', [DocumentController::class, 'rollback'])->middleware('abac:doc:rollback');

            // Flujo de Aprobación y Rechazo (APPROVER / TENANT_ADMIN / SYSTEM_ADMIN)
            Route::post('/{id}/versions/{versionId}/approve', [DocumentController::class, 'approve'])
                ->middleware('abac:doc:approve');
            Route::post('/{id}/versions/{versionId}/reject', [DocumentController::class, 'reject'])
                ->middleware('abac:doc:reject');
        });

        // Auditoría Forense (TENANT_ADMIN y APPROVER)
        Route::middleware('abac:audit:read')->get('/audit-logs', [AuditLogController::class, 'index']);

        // Gestión de Usuarios del Tenant
        Route::middleware('abac:user:manage')->prefix('users')->group(function () {
            Route::get('/', [UserController::class, 'index']);
            Route::post('/', [UserController::class, 'store']);
            Route::get('/{id}', [UserController::class, 'show']);
            Route::patch('/{id}', [UserController::class, 'update']);
            Route::delete('/{id}', [UserController::class, 'destroy']);
        });

        // Rutas exclusivas de SYSTEM_ADMIN (Gestión de Plataforma y Tenants)
        Route::middleware('abac:tenant:manage')->prefix('tenants')->group(function () {
            Route::get('/', [TenantController::class, 'index']);
            Route::post('/', [TenantController::class, 'store']);
            Route::patch('/{id}', [TenantController::class, 'update']);
            Route::patch('/{id}/status', [TenantController::class, 'updateStatus']);
        });

        Route::middleware('abac:system:metrics')->get('/system/overview', [SystemController::class, 'overview']);
            // Bóveda de Cuarentena (SYSTEM_ADMIN - permiso quarantine:manage)
            Route::middleware('abac:quarantine:manage')->prefix('system/quarantine')->group(function () {
                Route::get('/', [SystemController::class, 'quarantineIndex']);
                Route::delete('/', [SystemController::class, 'quarantinePurge']);
            });

            // Integración VirusTotal BYOK (TENANT_ADMIN para su propia empresa, o SYSTEM_ADMIN por tenant)
            Route::middleware('abac:dept:manage')->patch('/tenant/security-integration', [TenantController::class, 'updateSecurityIntegration']);
            Route::middleware('abac:tenant:manage')->patch('/tenants/{id}/security-integration', [TenantController::class, 'updateSecurityIntegration']);
            Route::middleware('abac:dept:manage')->get('/tenant/security-quota', [TenantController::class, 'getSecurityQuota']);
    });
});