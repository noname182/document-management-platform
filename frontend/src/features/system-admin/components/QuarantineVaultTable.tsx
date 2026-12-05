"use client";

import React, { useMemo, useState } from "react";
import { QuarantineObjectItem } from "../types/system.types";
import { ColumnDef, DataTable, DataTableTab, Modal } from "@/shared";

interface QuarantineVaultTableProps {
  items: QuarantineObjectItem[];
  isLoading?: boolean;
  purgingKey?: string | null;
  onPurge: (key: string) => Promise<void>;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

const formatBytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
};

const formatDateTime = (dateStr: string | null): string => {
  if (!dateStr) return "Sin fecha";
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(dateStr));
  } catch {
    return dateStr;
  }
};

const getScanLayerBadge = (layer: string) => {
  if (layer === "LAYER_2_VIRUSTOTAL") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-red-500/10 text-red-300 border border-red-500/20 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
        LAYER_2_VIRUSTOTAL
      </span>
    );
  }
  if (layer === "LAYER_1_LOCAL") {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-300 border border-amber-500/20 whitespace-nowrap">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
        LAYER_1_LOCAL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 border border-slate-700 whitespace-nowrap">
      {layer || "LEGACY"}
    </span>
  );
};

export const QuarantineVaultTable: React.FC<QuarantineVaultTableProps> = ({
  items,
  isLoading = false,
  purgingKey = null,
  onPurge,
  onRefresh,
  isRefreshing = false,
}) => {
  const [confirmTarget, setConfirmTarget] =
    useState<QuarantineObjectItem | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const handleConfirmPurge = async () => {
    if (!confirmTarget) return;
    setModalError(null);
    try {
      await onPurge(confirmTarget.key);
      setConfirmTarget(null);
    } catch (err: unknown) {
      setModalError(
        err instanceof Error
          ? err.message
          : "No se pudo purgar el objeto de cuarentena."
      );
    }
  };

  const columns: ColumnDef<QuarantineObjectItem>[] = useMemo(
    () => [
      {
        header: "Objeto (Key) & Tenant",
        render: (item) => (
          <div className="space-y-1 max-w-xs">
            <div
              className="font-mono text-xs text-white break-all"
              title={item.key}
            >
              {item.key}
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-500/10 border border-indigo-500/20 text-[10px] font-mono text-indigo-300">
              tenant: {item.tenant_slug}
            </span>
          </div>
        ),
      },
      {
        header: "Capa de Detección",
        render: (item) => getScanLayerBadge(item.scan_layer),
      },
      {
        header: "Motivo de Retención",
        render: (item) => (
          <p className="text-xs text-slate-200 max-w-xs leading-relaxed">
            {item.reason}
          </p>
        ),
      },
      {
        header: "SHA-256",
        render: (item) =>
          item.sha256 ? (
            <span
              className="inline-block font-mono text-[11px] text-slate-300 bg-slate-950 border border-slate-800 px-2 py-1 rounded-md max-w-[165px] truncate"
              title={item.sha256}
            >
              {item.sha256}
            </span>
          ) : (
            <span className="text-slate-500 text-xs italic">N/D</span>
          ),
      },
      {
        header: "Tamaño",
        render: (item) => (
          <span className="font-mono text-xs text-slate-300 whitespace-nowrap">
            {formatBytes(item.size_bytes)}
          </span>
        ),
      },
      {
        header: "Última Modificación",
        render: (item) => (
          <span className="text-slate-400 text-xs whitespace-nowrap">
            {formatDateTime(item.last_modified)}
          </span>
        ),
      },
      {
        header: "Acciones",
        align: "right",
        render: (item) => {
          const isPurging = purgingKey === item.key;
          return (
            <button
              type="button"
              disabled={Boolean(purgingKey)}
              onClick={() => {
                setModalError(null);
                setConfirmTarget(item);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-500/10 text-red-300 border border-red-500/25 hover:bg-red-500/20 hover:text-red-200 transition-all disabled:opacity-50"
            >
              <svg
                className="w-3.5 h-3.5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 01-2.244 2.077H8.084a2.25 2.25 0 01-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 00-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 013.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 00-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 00-7.5 0"
                />
              </svg>
              <span>{isPurging ? "Purgando..." : "Purgar"}</span>
            </button>
          );
        },
      },
    ],
    [purgingKey]
  );

  const tabs: DataTableTab<QuarantineObjectItem>[] = useMemo(
    () => [
      {
        id: "ALL",
        label: "Todos",
        count: items.length,
        filter: () => true,
      },
      {
        id: "LAYER_1_LOCAL",
        label: "Capa 1 (Local)",
        count: items.filter((i) => i.scan_layer === "LAYER_1_LOCAL").length,
        filter: (i: QuarantineObjectItem) => i.scan_layer === "LAYER_1_LOCAL",
      },
      {
        id: "LAYER_2_VIRUSTOTAL",
        label: "Capa 2 (VirusTotal)",
        count: items.filter((i) => i.scan_layer === "LAYER_2_VIRUSTOTAL")
          .length,
        filter: (i: QuarantineObjectItem) =>
          i.scan_layer === "LAYER_2_VIRUSTOTAL",
      },
    ],
    [items]
  );

  const headerActions = onRefresh ? (
    <button
      type="button"
      onClick={onRefresh}
      disabled={isRefreshing || isLoading}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 hover:border-slate-600 transition-colors disabled:opacity-50"
    >
      <svg
        className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`}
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
      <span>{isRefreshing ? "Sincronizando..." : "Recargar Bóveda"}</span>
    </button>
  ) : null;

  const isConfirmPurging = Boolean(
    confirmTarget && purgingKey === confirmTarget.key
  );

  return (
    <>
      <DataTable<QuarantineObjectItem>
        columns={columns}
        data={items}
        keyExtractor={(item) => item.key}
        searchPlaceholder="Buscar por key, tenant, SHA-256 o motivo..."
        searchPredicate={(item, query) =>
          item.key.toLowerCase().includes(query) ||
          item.tenant_slug.toLowerCase().includes(query) ||
          item.reason.toLowerCase().includes(query) ||
          item.scan_layer.toLowerCase().includes(query) ||
          Boolean(item.sha256?.toLowerCase().includes(query))
        }
        tabs={tabs}
        headerActions={headerActions}
        isLoading={isLoading}
        emptyMessage="La bóveda de cuarentena está limpia. No hay objetos retenidos."
      />

      <Modal
        isOpen={Boolean(confirmTarget)}
        onClose={() => {
          if (!isConfirmPurging) {
            setConfirmTarget(null);
            setModalError(null);
          }
        }}
        preventClose={isConfirmPurging}
        title="Purgar Objeto de Cuarentena"
        badge="Acción Irreversible"
        subtitle="Elimina físicamente el binario retenido del bucket quarantine-vault en MinIO."
        maxWidth="lg"
      >
        {confirmTarget && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-300 leading-relaxed">
              Esta operación eliminará de forma definitiva el archivo sospechoso
              del almacenamiento de cuarentena. Asegúrese de haber concluido
              cualquier análisis forense previo.
            </div>

            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
              <div>
                <span className="text-slate-400 text-[11px] block">
                  Key en MinIO
                </span>
                <span className="font-mono text-white break-all">
                  {confirmTarget.key}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                <div>
                  <span className="text-slate-400 text-[11px] block">
                    Tenant
                  </span>
                  <span className="font-mono text-indigo-300">
                    {confirmTarget.tenant_slug}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">
                    Capa / Tamaño
                  </span>
                  <span className="text-slate-200">
                    {confirmTarget.scan_layer} •{" "}
                    {formatBytes(confirmTarget.size_bytes)}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-slate-400 text-[11px] block">
                  Motivo de Retención
                </span>
                <span className="text-slate-200">{confirmTarget.reason}</span>
              </div>
              {confirmTarget.sha256 && (
                <div>
                  <span className="text-slate-400 text-[11px] block">
                    SHA-256
                  </span>
                  <span className="font-mono text-[11px] text-slate-300 break-all">
                    {confirmTarget.sha256}
                  </span>
                </div>
              )}
            </div>

            {modalError && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-300">
                {modalError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                type="button"
                disabled={isConfirmPurging}
                onClick={() => {
                  setConfirmTarget(null);
                  setModalError(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isConfirmPurging}
                onClick={handleConfirmPurge}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-500 shadow-md shadow-red-600/30 transition-all disabled:opacity-50"
              >
                {isConfirmPurging ? "Purgando..." : "Purgar Definitivamente"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
};
