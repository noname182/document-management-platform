<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\DatabaseTransactions;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class QuarantineAndVirusTotalTest extends TestCase
{
    use DatabaseTransactions;

    protected function setUp(): void
    {
        parent::setUp();

        if (DB::table('roles')->count() === 0) {
            $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);
        }
    }

    private function createUserWithRole(Tenant $tenant, string $roleId): User
    {
        $user = User::create([
            'id'        => Str::uuid()->toString(),
            'tenant_id' => $tenant->id,
            'email'     => strtolower($roleId) . '-' . Str::random(6) . '@test.local',
            'full_name' => "Test {$roleId}",
            'password'  => bcrypt('password123'),
            'status'    => 'ACTIVE',
        ]);

        DB::table('user_roles')->insert([
            'id'          => Str::uuid()->toString(),
            'user_id'     => $user->id,
            'role_id'     => $roleId,
            'tenant_id'   => $tenant->id,
            'assigned_at' => now(),
        ]);

        return $user;
    }

    public function test_tenant_admin_puede_configurar_su_api_key_de_virustotal_cifrada(): void
    {
        $slug = 'tenant-vt-' . Str::lower(Str::random(6));
        $tenant = Tenant::create([
            'id'     => Str::uuid()->toString(),
            'name'   => 'TENANT PRUEBA VT',
            'slug'   => $slug,
            'status' => 'ACTIVE',
        ]);

        $tenantAdmin = $this->createUserWithRole($tenant, 'TENANT_ADMIN');
        Sanctum::actingAs($tenantAdmin);

        $fakeApiKey = str_repeat('a', 64);

        $response = $this->patchJson('/api/v1/tenant/security-integration', [
            'virustotal_enabled' => true,
            'virustotal_api_key' => $fakeApiKey,
        ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.virustotal_enabled', true)
            ->assertJsonPath('data.has_virustotal_key', true)
            ->assertJsonMissing(['virustotal_api_key' => $fakeApiKey]);

        $rawDbValue = DB::table('tenants')->where('id', $tenant->id)->value('virustotal_api_key');
        $this->assertNotEquals($fakeApiKey, $rawDbValue);
        $this->assertEquals($fakeApiKey, $tenant->fresh()->virustotal_api_key);
    }

    public function test_consulta_interna_de_hash_detecta_malware_simulado_en_virustotal(): void
    {
        $slug = 'tenant-hash-' . Str::lower(Str::random(6));
        Tenant::create([
            'id'                 => Str::uuid()->toString(),
            'name'               => 'TENANT PRUEBA HASH',
            'slug'               => $slug,
            'status'             => 'ACTIVE',
            'virustotal_enabled' => true,
            'virustotal_api_key' => str_repeat('b', 64),
        ]);

        $maliciousSha256 = str_repeat('f', 64);

        Http::fake([
            "https://www.virustotal.com/api/v3/files/{$maliciousSha256}" => Http::response([
                'data' => [
                    'attributes' => [
                        'last_analysis_stats' => [
                            'malicious' => 14,
                            'harmless'  => 50,
                        ],
                    ],
                ],
            ], 200),
        ]);

        $response = $this->withHeaders([
            'X-Internal-Secret' => env('INTERNAL_SERVICE_SECRET', 'doc-platform-internal-secret'),
        ])->postJson('/api/v1/internal/security/check-hash', [
            'tenant_slug' => $slug,
            'sha256'      => $maliciousSha256,
        ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'MALICIOUS')
            ->assertJsonPath('data.malicious', true)
            ->assertJsonPath('data.malicious_count', 14);
    }

    public function test_system_admin_puede_listar_y_purgar_cuarentena_pero_editor_no(): void
    {
        $slug = 'tenant-sys-' . Str::lower(Str::random(6));
        $sysTenant = Tenant::create([
            'id'     => Str::uuid()->toString(),
            'name'   => 'TENANT PRUEBA SYS',
            'slug'   => $slug,
            'status' => 'ACTIVE',
        ]);

        $sysAdmin = $this->createUserWithRole($sysTenant, 'SYSTEM_ADMIN');
        $editor = $this->createUserWithRole($sysTenant, 'EDITOR');

        Sanctum::actingAs($editor);
        $this->getJson('/api/v1/system/quarantine')->assertStatus(403);

        Http::fake([
            '*/documents/quarantine*' => Http::sequence()
                ->push([
                    'status' => 'success',
                    'data'   => [
                        ['key' => "{$slug}/raw/123-eicar.pdf", 'scan_layer' => 'LAYER_1_LOCAL'],
                    ],
                ], 200)
                ->push(['status' => 'success'], 200),
        ]);

        Sanctum::actingAs($sysAdmin);

        $this->getJson('/api/v1/system/quarantine')
            ->assertStatus(200)
            ->assertJsonCount(1, 'data');

        $this->deleteJson("/api/v1/system/quarantine?key={$slug}/raw/123-eicar.pdf")
            ->assertStatus(200);
    }

    public function test_tenant_admin_puede_consultar_cuota_virustotal_con_cache_y_estados(): void
    {
        $slug = 'tenant-quota-' . Str::lower(Str::random(6));
        $apiKey = str_repeat('c', 64);
        $tenant = Tenant::create([
            'id'                 => Str::uuid()->toString(),
            'name'               => 'TENANT CUOTA VT',
            'slug'               => $slug,
            'status'             => 'ACTIVE',
            'virustotal_enabled' => true,
            'virustotal_api_key' => $apiKey,
        ]);

        $tenantAdmin = $this->createUserWithRole($tenant, 'TENANT_ADMIN');
        $editor = $this->createUserWithRole($tenant, 'EDITOR');

        Sanctum::actingAs($editor);
        $this->getJson('/api/v1/tenant/security-quota')->assertStatus(403);

        Cache::flush();

        Http::fake([
            "https://www.virustotal.com/api/v3/users/{$apiKey}" => Http::sequence()
                ->push([
                    'data' => [
                        'attributes' => [
                            'quotas' => [
                                'api_requests_daily'   => ['used' => 120, 'allowed' => 500],
                                'api_requests_monthly' => ['used' => 1500, 'allowed' => 15500],
                            ],
                        ],
                    ],
                ], 200)
                ->push([], 401),
        ]);

        Sanctum::actingAs($tenantAdmin);

        // Primera llamada consulta VT y cachea 5 minutos
        $this->getJson('/api/v1/tenant/security-quota')
            ->assertStatus(200)
            ->assertJsonPath('data.status', 'ACTIVE')
            ->assertJsonPath('data.daily.used', 120)
            ->assertJsonPath('data.daily.allowed', 500)
            ->assertJsonPath('data.monthly.used', 1500)
            ->assertJsonPath('data.monthly.allowed', 15500);

        // Segunda llamada sin refresh debe usar caché (solo 1 request HTTP emitido)
        $this->getJson('/api/v1/tenant/security-quota')
            ->assertStatus(200)
            ->assertJsonPath('data.status', 'ACTIVE');

        Http::assertSentCount(1);

        // Con refresh=1 invalida caché y detecta INVALID_KEY (401)
        $this->getJson('/api/v1/tenant/security-quota?refresh=1')
            ->assertStatus(200)
            ->assertJsonPath('data.status', 'INVALID_KEY');

        Http::assertSentCount(2);
    }
}