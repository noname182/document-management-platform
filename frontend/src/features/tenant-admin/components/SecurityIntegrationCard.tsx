"use client";

import React, { useCallback, useEffect, useState } from "react";
import { TenantError, tenantService } from "../services/tenant.service";
import {
  TenantSecurityIntegrationData,
  UpdateSecurityIntegrationPayload,
  VirusTotalQuotaData,
} from "../types/tenant.types";

interface SecurityIntegrationCardProps {
  initialEnabled?: boolean;
  initialHasKey?: boolean;
  onSaved?: (data: TenantSecurityIntegrationData) => void;
  onError?: (message: string) => void;
}

export const SecurityIntegrationCard: React.FC<
  SecurityIntegrationCardProps
> = ({
  initialEnabled = false,
  initialHasKey = false,
  onSaved,
  onError,
}) => {
  const [virustotalEnabled, setVirustotalEnabled] =
    useState<boolean>(initialEnabled);
  const [hasVirustotalKey, setHasVirustotalKey] =
    useState<boolean>(initialHasKey);
  const [prevInitialEnabled, setPrevInitialEnabled] =
    useState<boolean>(initialEnabled);
  const [prevInitialHasKey, setPrevInitialHasKey] =
    useState<boolean>(initialHasKey);

  if (
    initialEnabled !== prevInitialEnabled ||
    initialHasKey !== prevInitialHasKey
  ) {
    setPrevInitialEnabled(initialEnabled);
    setPrevInitialHasKey(initialHasKey);
    setVirustotalEnabled(initialEnabled);
    setHasVirustotalKey(initialHasKey);
  }

  const [apiKey, setApiKey] = useState<string>("");
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [clearKey, setClearKey] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [localSuccess, setLocalSuccess] = useState<string | null>(null);
  const [quota, setQuota] = useState<VirusTotalQuotaData | null>(null);
  const [isLoadingQuota, setIsLoadingQuota] = useState<boolean>(false);
  const [quotaError, setQuotaError] = useState<string | null>(null);

  const loadQuota = useCallback(async (forceRefresh = false) => {
    await Promise.resolve();
    setIsLoadingQuota(true);
    setQuotaError(null);
    try {
      const data = await tenantService.getSecurityQuota(forceRefresh);
      setQuota(data);
    } catch (err: unknown) {
      setQuotaError(
        err instanceof TenantError || err instanceof Error
          ? err.message
          : "No se pudo consultar la cuota de VirusTotal."
      );
    } finally {
      setIsLoadingQuota(false);
    }
  }, []);

  useEffect(() => {
    if (!hasVirustotalKey) return;
    let isMounted = true;

    const run = async () => {
      await Promise.resolve();
      if (!isMounted) return;
      setIsLoadingQuota(true);
      setQuotaError(null);
      try {
        const data = await tenantService.getSecurityQuota(false);
        if (isMounted) {
          setQuota(data);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setQuotaError(
            err instanceof TenantError || err instanceof Error
              ? err.message
              : "No se pudo consultar la cuota de VirusTotal."
          );
        }
      } finally {
        if (isMounted) {
          setIsLoadingQuota(false);
        }
      }
    };

    void run();

    return () => {
      isMounted = false;
    };
  }, [hasVirustotalKey]);

  const handleToggleEnabled = () => {
    const next = !virustotalEnabled;
    setVirustotalEnabled(next);
    if (next) {
      setClearKey(false);
    }
    setValidationError(null);
    setLocalSuccess(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    setLocalSuccess(null);

    const trimmedKey = apiKey.trim();

    if (virustotalEnabled && !hasVirustotalKey && !trimmedKey) {
      setValidationError(
        "Debe ingresar una API Key de VirusTotal para activar la integración por primera vez."
      );
      return;
    }

    if (trimmedKey && (trimmedKey.length < 32 || trimmedKey.length > 128)) {
      setValidationError(
        "La API Key de VirusTotal debe tener entre 32 y 128 caracteres."
      );
      return;
    }

    const payload: UpdateSecurityIntegrationPayload = {
      virustotal_enabled: virustotalEnabled,
    };

    if (trimmedKey) {
      payload.virustotal_api_key = trimmedKey;
    } else if (!virustotalEnabled && hasVirustotalKey && clearKey) {
      payload.clear_key = true;
    }

    setIsSaving(true);
    try {
      const updated = await tenantService.updateSecurityIntegration(payload);
      const nextHasKey = Boolean(updated.has_virustotal_key);
      setVirustotalEnabled(Boolean(updated.virustotal_enabled));
      setHasVirustotalKey(nextHasKey);
      setApiKey("");
      setClearKey(false);
      setLocalSuccess("Configuración de escaneo VirusTotal actualizada.");
      onSaved?.(updated);

      if (!nextHasKey) {
        setQuota(null);
        setQuotaError(null);
      } else if (trimmedKey) {
        void loadQuota(true);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof TenantError || err instanceof Error
          ? err.message
          : "No se pudo actualizar la integración de VirusTotal.";
      setValidationError(msg);
      onError?.(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-800/80 bg-slate-900/60 p-6 shadow-xl backdrop-blur-md space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 flex items-center justify-center shrink-0">
            <svg
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
              />
            </svg>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-white tracking-tight">
                Integración VirusTotal (BYOK)
              </h3>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-300 border border-indigo-500/25">
                Capa 2 • SHA-256
              </span>
              {hasVirustotalKey ? (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  Clave configurada
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700">
                  Sin clave
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Consulta de reputación por hash SHA-256 en VirusTotal con tu
              propia API Key cifrada.
            </p>
          </div>
        </div>

        {/* Switch virustotal_enabled */}
        <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
          <span
            className={`text-xs font-medium ${
              virustotalEnabled ? "text-emerald-300" : "text-slate-400"
            }`}
          >
            {virustotalEnabled ? "Activado" : "Desactivado"}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={virustotalEnabled}
            aria-label="Habilitar escaneo VirusTotal"
            disabled={isSaving}
            onClick={handleToggleEnabled}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-50 ${
              virustotalEnabled ? "bg-indigo-600" : "bg-slate-700"
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ease-in-out ${
                virustotalEnabled ? "translate-x-5" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      {validationError && (
        <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-300">
          {validationError}
        </div>
      )}

      {localSuccess && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300">
          {localSuccess}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="virustotal_api_key"
              className="block text-xs font-medium text-slate-300"
            >
              API Key de VirusTotal{" "}
              {hasVirustotalKey ? (
                <span className="text-slate-400 font-normal">
                  (Opcional: dejar vacío para conservar la clave actual)
                </span>
              ) : (
                virustotalEnabled && <span className="text-red-400">*</span>
              )}
            </label>
            <span className="text-[11px] font-mono text-slate-500">
              32–128 caracteres
            </span>
          </div>

          <div className="relative">
            <input
              id="virustotal_api_key"
              name="virustotal_api_key"
              type={showApiKey ? "text" : "password"}
              autoComplete="new-password"
              disabled={isSaving}
              value={apiKey}
              onChange={(e) => {
                setApiKey(e.target.value);
                if (validationError) setValidationError(null);
                if (localSuccess) setLocalSuccess(null);
              }}
              placeholder={
                hasVirustotalKey
                  ? "•••••••••••••••••••••••••••••••• (Clave configurada)"
                  : "Ingrese su API Key de VirusTotal v3"
              }
              className="w-full rounded-xl bg-slate-950 border border-slate-800 px-3.5 py-2.5 pr-10 text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500/30 disabled:opacity-50"
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowApiKey((prev) => !prev)}
              aria-label={
                showApiKey ? "Ocultar API Key" : "Mostrar API Key"
              }
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-white"
            >
              {showApiKey ? (
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l18 18"
                  />
                </svg>
              ) : (
                <svg
                  className="w-4 h-4"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                  />
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>

        {!virustotalEnabled && hasVirustotalKey && (
          <label className="flex items-center gap-2.5 text-xs text-slate-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={clearKey}
              disabled={isSaving}
              onChange={(e) => setClearKey(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-indigo-600 focus:ring-indigo-500/30"
            />
            <span>Eliminar la API Key almacenada al desactivar</span>
          </label>
        )}

        <div className="flex items-center justify-end pt-2 border-t border-slate-800/80">
          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-md shadow-indigo-600/30 transition-all disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <svg
                  className="w-3.5 h-3.5 animate-spin text-white"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                  />
                </svg>
                <span>Guardando...</span>
              </>
            ) : (
              <span>Guardar Configuración</span>
            )}
          </button>
        </div>
      </form>

      {hasVirustotalKey && (() => {
        const dailyUsed = quota?.daily.used ?? 0;
        const dailyAllowed = quota?.daily.allowed ?? 0;
        const monthlyUsed = quota?.monthly.used ?? 0;
        const monthlyAllowed = quota?.monthly.allowed ?? 0;
        const dailyPercent =
          dailyAllowed > 0
            ? Math.min(100, Math.round((dailyUsed / dailyAllowed) * 100))
            : 0;

        const isInvalid = quota?.status === "INVALID_KEY";
        const isExceeded =
          quota?.status === "QUOTA_EXCEEDED" ||
          (dailyAllowed > 0 && dailyUsed >= dailyAllowed);
        const isHigh = !isInvalid && !isExceeded && dailyPercent >= 80;

        const badgeClass = isInvalid || isExceeded
          ? "bg-red-500/10 text-red-300 border-red-500/25"
          : isHigh
          ? "bg-amber-500/10 text-amber-300 border-amber-500/25"
          : "bg-emerald-500/10 text-emerald-300 border-emerald-500/25";

        const dotClass = isInvalid || isExceeded
          ? "bg-red-400"
          : isHigh
          ? "bg-amber-400"
          : "bg-emerald-400";

        const statusLabel = isInvalid
          ? "API Key Inválida"
          : isExceeded
          ? "Cuota Agotada"
          : isHigh
          ? `Consumo Alto (${dailyPercent}%)`
          : "Cuota Activa";

        const barClass = isInvalid || isExceeded
          ? "bg-red-500"
          : isHigh
          ? "bg-amber-500"
          : "bg-emerald-500";

        return (
          <div className="rounded-xl bg-slate-950/80 border border-slate-800/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-200">
                  Consumo de Cuota API (VirusTotal)
                </span>
                {quota && (
                  <span
                    className={`inline-flex items-center gap-1.5 text-[10px] font-semibold px-2.5 py-0.5 rounded-full border ${badgeClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
                    {statusLabel}
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={isLoadingQuota}
                onClick={() => void loadQuota(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white text-[11px] font-medium border border-slate-700/80 transition-colors disabled:opacity-50"
              >
                <svg
                  className={`w-3.5 h-3.5 ${isLoadingQuota ? "animate-spin" : ""}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182m0-4.991v4.99"
                  />
                </svg>
                <span>{isLoadingQuota ? "Consultando..." : "Refrescar"}</span>
              </button>
            </div>

            {quotaError ? (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/20 text-[11px] text-red-300">
                {quotaError}
              </div>
            ) : isLoadingQuota && !quota ? (
              <div className="text-xs text-slate-400">
                Consultando consumo de cuota en VirusTotal...
              </div>
            ) : quota ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">Consumo diario</span>
                  <span className="font-mono text-slate-200">
                    {dailyUsed} / {dailyAllowed}{" "}
                    <span className="text-slate-400">({dailyPercent}%)</span>
                  </span>
                </div>

                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                    style={{
                      width: `${isInvalid ? 100 : dailyPercent}%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>
                    Consumo mensual:{" "}
                    <span className="font-mono text-slate-300">
                      {monthlyUsed} / {monthlyAllowed}
                    </span>
                  </span>
                  <span className="text-slate-500">Caché: 5 min</span>
                </div>
              </div>
            ) : null}
          </div>
        );
      })()}
    </section>
  );
};
