<?php

namespace App\Http\Controllers;

use App\Models\Tenant;
use App\Models\User;
use App\Traits\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\Http;

class TenantController extends Controller
{
    use ApiResponse;

    /**
     * Lista todas las organizaciones (Tenants) con conteo real de usuarios, departamentos y documentos.
     */
    public function index(): JsonResponse
    {
        $tenants = Tenant::withCount([
            'users' => fn ($query) => $query->withoutGlobalScopes(),
            'departments' => fn ($query) => $query->withoutGlobalScopes(),
            'documents' => fn ($query) => $query->withoutGlobalScopes(),
        ])
            ->orderBy('created_at', 'desc')
            ->get();

        return $this->success($tenants, 'Organizaciones recuperadas exitosamente.');
    }

    /**
     * Crea una nueva organización (Tenant) y aprovisiona su primer TENANT_ADMIN de forma atómica.
     */
    public function store(Request $request): JsonResponse
    {
        $sysAdmin = $request->user();

        $request->merge([
            'name' => mb_strtoupper(trim((string) $request->input('name')), 'UTF-8'),
            'slug' => strtolower(trim((string) $request->input('slug'))),
        ]);

        $validated = $request->validate([
            'name'           => 'required|string|max:150|unique:tenants,name',
            'slug'           => 'required|string|max:100|alpha_dash|unique:tenants,slug',
            'admin_name'     => 'required|string|max:150',
            'admin_email'    => 'required|email|max:255|unique:users,email',
            'admin_password' => 'required|string|min:8',
        ]);

        return DB::transaction(function () use ($sysAdmin, $validated) {
            // 1. Crear el Tenant
            $tenant = Tenant::create([
                'id'     => Str::uuid()->toString(),
                'name'   => $validated['name'],
                'slug'   => $validated['slug'],
                'status' => 'ACTIVE',
            ]);

            // 2. Crear el usuario Administrador de la Organización
            $tenantAdmin = User::create([
                'id'            => Str::uuid()->toString(),
                'tenant_id'     => $tenant->id,
                'department_id' => null,
                'email'         => $validated['admin_email'],
                'full_name'     => $validated['admin_name'],
                'password'      => Hash::make($validated['admin_password']),
                'status'        => 'ACTIVE',
            ]);

            // 3. Asignar el rol TENANT_ADMIN en la tabla pivote
            DB::table('user_roles')->insert([
                'id'          => Str::uuid()->toString(),
                'user_id'     => $tenantAdmin->id,
                'role_id'     => 'TENANT_ADMIN',
                'tenant_id'   => $tenant->id,
                'assigned_by' => $sysAdmin->id,
                'assigned_at' => now(),
            ]);

            return $this->success([
                'tenant' => $tenant,
                'admin'  => [
                    'id'        => $tenantAdmin->id,
                    'full_name' => $tenantAdmin->full_name,
                    'email'     => $tenantAdmin->email,
                    'role'      => 'TENANT_ADMIN',
                ],
            ], 'Organización y administrador aprovisionados exitosamente.', 201);
        });
    }

    public function update(Request $request, string $id): JsonResponse
    {
        $tenant = Tenant::findOrFail($id);

        if ($tenant->slug === 'platform-system') {
            return $this->error('No se puede modificar la organización raíz del sistema.', 403);
        }

        $request->merge([
            'name' => mb_strtoupper(trim((string) $request->input('name')), 'UTF-8'),
            'slug' => strtolower(trim((string) $request->input('slug'))),
        ]);

        $validated = $request->validate([
            'name' => ['required', 'string', 'max:150', Rule::unique('tenants', 'name')->ignore($tenant->id)],
            'slug' => ['required', 'string', 'max:100', 'alpha_dash', Rule::unique('tenants', 'slug')->ignore($tenant->id)],
        ]);

        $tenant->update([
            'name' => $validated['name'],
            'slug' => $validated['slug'],
        ]);

        return $this->success(
            $tenant->loadCount([
                'users' => fn ($query) => $query->withoutGlobalScopes(),
                'departments' => fn ($query) => $query->withoutGlobalScopes(),
                'documents' => fn ($query) => $query->withoutGlobalScopes(),
            ]),
            'Organización actualizada correctamente.'
        );
    }

    /**
     * Cambia el estado de una organización (ACTIVE / SUSPENDED) y revoca tokens si se suspende.
     */
    public function updateStatus(Request $request, string $id): JsonResponse
    {
        $tenant = Tenant::findOrFail($id);

        if ($tenant->slug === 'platform-system') {
            return $this->error('No se puede suspender el tenant raíz de la plataforma.', 422);
        }

        $validated = $request->validate([
            'status' => ['required', Rule::in(['ACTIVE', 'SUSPENDED'])],
        ]);

        DB::transaction(function () use ($tenant, $validated) {
            $tenant->update(['status' => $validated['status']]);

            // Si se da de baja (SUSPENDED), revocamos todas las sesiones activas de sus usuarios
            if ($validated['status'] === 'SUSPENDED') {
                $userIds = User::withoutGlobalScopes()
                    ->where('tenant_id', $tenant->id)
                    ->pluck('id');

                DB::table('personal_access_tokens')
                    ->whereIn('tokenable_id', $userIds)
                    ->delete();
            }
        });

        return $this->success($tenant->fresh(), "Estado de la organización actualizado a {$validated['status']}.");
    }

    public function updateSecurityIntegration(Request $request, ?string $id = null): JsonResponse
    {
        $user = $request->user();
        $tenantId = $id ?: $user->tenant_id;
        $tenant = Tenant::findOrFail($tenantId);

        $validated = $request->validate([
            'virustotal_enabled' => 'required|boolean',
            'virustotal_api_key' => 'nullable|string|min:32|max:128',
        ]);

        $data = [
            'virustotal_enabled' => $validated['virustotal_enabled'],
        ];

        if (array_key_exists('virustotal_api_key', $validated) && !empty($validated['virustotal_api_key'])) {
            $data['virustotal_api_key'] = trim($validated['virustotal_api_key']);
        }

        if (!$validated['virustotal_enabled'] && $request->boolean('clear_key')) {
            $data['virustotal_api_key'] = null;
        }

        $previousKey = (string) ($tenant->virustotal_api_key ?? '');
        $tenant->update($data);

        if ($previousKey !== '') {
            Cache::forget("vt_security_quota:{$tenant->id}:" . sha1($previousKey));
        }
        if (!empty($data['virustotal_api_key'])) {
            Cache::forget("vt_security_quota:{$tenant->id}:" . sha1((string) $data['virustotal_api_key']));
        }

        return $this->success($tenant->fresh(), 'Configuración de escaneo VirusTotal actualizada.');
    }

    /**
     * Consulta la cuota diaria y mensual de la API Key de VirusTotal del tenant actual (cacheada 5 minutos).
     */
    public function getSecurityQuota(Request $request): JsonResponse
    {
        $tenant = Tenant::findOrFail($request->user()->tenant_id);
        $apiKey = trim((string) ($tenant->virustotal_api_key ?? ''));

        if ($apiKey === '') {
            return $this->success([
                'status'  => 'INVALID_KEY',
                'daily'   => ['used' => 0, 'allowed' => 0],
                'monthly' => ['used' => 0, 'allowed' => 0],
            ], 'El tenant no tiene una API Key de VirusTotal configurada.');
        }

        $cacheKey = "vt_security_quota:{$tenant->id}:" . sha1($apiKey);
        if ($request->boolean('refresh')) {
            Cache::forget($cacheKey);
        }

        $quota = Cache::remember($cacheKey, now()->addMinutes(5), function () use ($apiKey) {
            try {
                $encodedKey = rawurlencode($apiKey);
                $response = Http::timeout(6)
                    ->withHeaders(['x-apikey' => $apiKey])
                    ->get("https://www.virustotal.com/api/v3/users/{$encodedKey}");

                if (in_array($response->status(), [401, 403], true)) {
                    return [
                        'status'  => 'INVALID_KEY',
                        'daily'   => ['used' => 0, 'allowed' => 0],
                        'monthly' => ['used' => 0, 'allowed' => 0],
                    ];
                }

                if ($response->status() === 429) {
                    return [
                        'status'  => 'QUOTA_EXCEEDED',
                        'daily'   => ['used' => 0, 'allowed' => 0],
                        'monthly' => ['used' => 0, 'allowed' => 0],
                    ];
                }

                if (! $response->successful()) {
                    return null;
                }

                $quotas = data_get($response->json(), 'data.attributes.quotas', []);
                $dailyUsed = (int) data_get($quotas, 'api_requests_daily.used', 0);
                $dailyAllowed = (int) data_get($quotas, 'api_requests_daily.allowed', 0);
                $monthlyUsed = (int) data_get($quotas, 'api_requests_monthly.used', 0);
                $monthlyAllowed = (int) data_get($quotas, 'api_requests_monthly.allowed', 0);

                $isExceeded = ($dailyAllowed > 0 && $dailyUsed >= $dailyAllowed)
                    || ($monthlyAllowed > 0 && $monthlyUsed >= $monthlyAllowed);

                return [
                    'status'  => $isExceeded ? 'QUOTA_EXCEEDED' : 'ACTIVE',
                    'daily'   => [
                        'used'    => $dailyUsed,
                        'allowed' => $dailyAllowed,
                    ],
                    'monthly' => [
                        'used'    => $monthlyUsed,
                        'allowed' => $monthlyAllowed,
                    ],
                ];
            } catch (\Throwable $e) {
                return null;
            }
        });

        if ($quota === null) {
            Cache::forget($cacheKey);
            return $this->error('No se pudo consultar la cuota de VirusTotal en este momento.', 502);
        }

        return $this->success($quota, 'Cuota de VirusTotal recuperada.');
    }

    public function internalCheckHash(Request $request): JsonResponse
    {
        $expectedSecret = env('INTERNAL_SERVICE_SECRET', 'doc-platform-internal-secret');
        if ($request->header('X-Internal-Secret') !== $expectedSecret) {
            return $this->error('No autorizado.', 401);
        }

        $validated = $request->validate([
            'tenant_slug' => 'required|string|max:100',
            'sha256'      => 'required|string|size:64',
        ]);

        $tenant = Tenant::where('slug', $validated['tenant_slug'])->first();

        if (! $tenant || ! $tenant->virustotal_enabled || empty($tenant->virustotal_api_key)) {
            return $this->success([
                'status'          => 'SKIPPED',
                'malicious'       => false,
                'malicious_count' => 0,
            ]);
        }

        try {
            $response = Http::timeout(4)
                ->withHeaders(['x-apikey' => $tenant->virustotal_api_key])
                ->get("https://www.virustotal.com/api/v3/files/{$validated['sha256']}");

            if ($response->status() === 404) {
                return $this->success([
                    'status'          => 'UNKNOWN_HASH',
                    'malicious'       => false,
                    'malicious_count' => 0,
                ]);
            }

            if ($response->status() === 429) {
                return $this->success([
                    'status'          => 'RATE_LIMITED',
                    'malicious'       => false,
                    'malicious_count' => 0,
                ]);
            }

            if (! $response->successful()) {
                return $this->success([
                    'status'          => 'SKIPPED',
                    'malicious'       => false,
                    'malicious_count' => 0,
                ]);
            }

            $maliciousCount = (int) data_get($response->json(), 'data.attributes.last_analysis_stats.malicious', 0);

            return $this->success([
                'status'          => $maliciousCount > 0 ? 'MALICIOUS' : 'CLEAN',
                'malicious'       => $maliciousCount > 0,
                'malicious_count' => $maliciousCount,
                'reason'          => $maliciousCount > 0
                    ? "VirusTotal reportó {$maliciousCount} motores positivos para el hash SHA-256"
                    : null,
            ]);
        } catch (\Throwable $e) {
            return $this->success([
                'status'          => 'SKIPPED',
                'malicious'       => false,
                'malicious_count' => 0,
            ]);
        }
    }
}