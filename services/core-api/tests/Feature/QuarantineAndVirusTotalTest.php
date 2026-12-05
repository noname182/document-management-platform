<?php

namespace Tests\Feature;

use App\Models\Tenant;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class QuarantineAndVirusTotalTest extends TestCase
{
    use RefreshDatabase;

    private function createUserWithRole(Tenant $tenant, string $roleId): User
    {
        $user = User::create([
            'id'        => Str::uuid()->toString(),
            'tenant_id' => $tenant->id,
            'email'     => strtolower($roleId) . '-' . Str::random(5) . '@test.local',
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
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $tenant = Tenant::create([
            'id'     => Str::uuid()->toString(),
            'name'   => 'CLINICA OLIVOS',
            'slug'   => 'clinica-olivos',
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
            ->assertJsonMissing(['virustotal_api_key' => $fakeApiKey]); // Nunca se expone en JSON

        // Verificar que en BD quedó cifrada (distinta al texto plano) y al leer el modelo se desencripta
        $rawDbValue = DB::table('tenants')->where('id', $tenant->id)->value('virustotal_api_key');
        $this->assertNotEquals($fakeApiKey, $rawDbValue);
        $this->assertEquals($fakeApiKey, $tenant->fresh()->virustotal_api_key);
    }

    public function test_consulta_interna_de_hash_detecta_malware_simulado_en_virustotal(): void
    {
        $tenant = Tenant::create([
            'id'                 => Str::uuid()->toString(),
            'name'               => 'CLINICA OLIVOS',
            'slug'               => 'clinica-olivos',
            'status'             => 'ACTIVE',
            'virustotal_enabled' => true,
            'virustotal_api_key' => str_repeat('b', 64),
        ]);

        $maliciousSha256 = str_repeat('f', 64);

        // Simulamos la respuesta de la API v3 de VirusTotal sin salir a internet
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
            'tenant_slug' => 'clinica-olivos',
            'sha256'      => $maliciousSha256,
        ]);

        $response->assertStatus(200)
            ->assertJsonPath('data.status', 'MALICIOUS')
            ->assertJsonPath('data.malicious', true)
            ->assertJsonPath('data.malicious_count', 14);
    }

    public function test_system_admin_puede_listar_y_purgar_cuarentena_pero_editor_no(): void
    {
        $this->seed(\Database\Seeders\RolesAndPermissionsSeeder::class);

        $sysTenant = Tenant::create([
            'id'     => Str::uuid()->toString(),
            'name'   => 'PLATFORM SYSTEM',
            'slug'   => 'platform-system',
            'status' => 'ACTIVE',
        ]);

        $sysAdmin = $this->createUserWithRole($sysTenant, 'SYSTEM_ADMIN');
        $editor = $this->createUserWithRole($sysTenant, 'EDITOR');

        // 1. Un EDITOR debe recibir 403 Forbidden
        Sanctum::actingAs($editor);
        $this->getJson('/api/v1/system/quarantine')->assertStatus(403);

        // 2. Un SYSTEM_ADMIN puede listar y purgar objetos de doc-processor
        Http::fake([
            '*/documents/quarantine*' => Http::sequence()
                ->push([
                    'status' => 'success',
                    'data'   => [
                        ['key' => 'clinica-olivos/raw/123-eicar.pdf', 'scan_layer' => 'LAYER_1_LOCAL'],
                    ],
                ], 200)
                ->push(['status' => 'success'], 200),
        ]);

        Sanctum::actingAs($sysAdmin);

        $this->getJson('/api/v1/system/quarantine')
            ->assertStatus(200)
            ->assertJsonCount(1, 'data');

        $this->deleteJson('/api/v1/system/quarantine?key=clinica-olivos/raw/123-eicar.pdf')
            ->assertStatus(200);
    }
}