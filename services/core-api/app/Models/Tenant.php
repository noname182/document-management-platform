<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\HasMany;

class Tenant extends BaseModel
{
    protected $table = 'tenants';

    protected $fillable = [
        'id',
        'name',
        'slug',
        'status',
        'virustotal_api_key',
        'virustotal_enabled',
    ];

    protected $hidden = [
        'virustotal_api_key',
    ];

    protected $casts = [
        'virustotal_api_key' => 'encrypted',
        'virustotal_enabled' => 'boolean',
    ];

    protected $appends = [
        'has_virustotal_key',
    ];

    public function getHasVirustotalKeyAttribute(): bool
    {
        return !empty($this->virustotal_api_key);
    }
    
    public function users(): HasMany
    {
        return $this->hasMany(User::class, 'tenant_id');
    }

    public function departments(): HasMany
    {
        return $this->hasMany(Department::class, 'tenant_id');
    }

    public function documents(): HasMany
    {
        return $this->hasMany(Document::class, 'tenant_id');
    }
}