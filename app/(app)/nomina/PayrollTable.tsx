"use client";

import { Fragment, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFilePdf, faPen, faFileMedical, faEye } from "@fortawesome/free-solid-svg-icons";
import type { WorkerPayrollRow } from "@/lib/payroll";
import { generatePayslipPdf } from "@/lib/payslipPdf";
import { COMPANY_NAME } from "@/lib/config";
import { CorrectionTimeModal } from "./corrections/CorrectionTimeModal";
import { IncapacidadModal } from "./incapacidades/IncapacidadModal";
import { PayrollPreviewModal } from "./PayrollPreviewModal";
import { WorkerTimeDetailModal } from "./WorkerTimeDetailModal";

function currency(value: number): string {
  return value.toLocaleString("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  });
}

function Money({ value, className = "" }: { value: number; className?: string }) {
  return <span className={className}>{currency(value)}</span>;
}

/** Monto con signo explícito — devengado en positivo, descuento en negativo y en rojo. */
function SignedMoney({
  value,
  kind,
  className = "",
}: {
  value: number;
  kind: "earning" | "discount";
  className?: string;
}) {
  const sign = kind === "discount" ? "-" : "+";
  const colorClass = kind === "discount" ? "text-red-600" : "text-neutral-900";
  return (
    <span className={`${colorClass} ${className}`}>
      {sign}
      {currency(Math.abs(value))}
    </span>
  );
}

/** Suma de todo lo que se le descuenta al trabajador (salud, pensión, FSP y descuentos manuales). */
function totalDiscounts(row: WorkerPayrollRow): number {
  return row.healthDeduction + row.pensionDeduction + row.fspDeduction + row.manualDiscountsTotal;
}

function PayslipButton({
  row,
  from,
  to,
  className = "",
}: {
  row: WorkerPayrollRow;
  from: string;
  to: string;
  className?: string;
}) {
  const [generating, setGenerating] = useState(false);
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function showTooltip() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltipPos({ top: rect.top - 8, left: rect.left + rect.width / 2 });
  }

  function hideTooltip() {
    setTooltipPos(null);
  }

  async function handleClick() {
    setGenerating(true);
    try {
      await generatePayslipPdf(row, { from, to, companyName: COMPANY_NAME });
    } finally {
      setGenerating(false);
    }
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleClick}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        disabled={generating}
        aria-label="Volante de pago"
        className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-neutral-300 text-red-600 hover:bg-neutral-50 disabled:cursor-default disabled:opacity-60 ${className}`}
      >
        <FontAwesomeIcon
          icon={faFilePdf}
          className={generating ? "h-4 w-4 animate-pulse" : "h-4 w-4"}
        />
      </button>
      {tooltipPos &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs font-medium text-white shadow-sm"
            style={{ top: tooltipPos.top, left: tooltipPos.left }}
          >
            {generating ? "Generando..." : "Volante de pago"}
          </span>,
          document.body
        )}
    </>
  );
}

function IconActionButton({
  icon,
  label,
  onClick,
  className = "",
}: {
  icon: typeof faFilePdf;
  label: string;
  onClick: () => void;
  className?: string;
}) {
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  function showTooltip() {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltipPos({ top: rect.top - 8, left: rect.left + rect.width / 2 });
  }

  function hideTooltip() {
    setTooltipPos(null);
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        aria-label={label}
        className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-neutral-300 text-neutral-600 hover:bg-neutral-50 ${className}`}
      >
        <FontAwesomeIcon icon={icon} className="h-4 w-4" />
      </button>
      {tooltipPos &&
        typeof document !== "undefined" &&
        createPortal(
          <span
            className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs font-medium text-white shadow-sm"
            style={{ top: tooltipPos.top, left: tooltipPos.left }}
          >
            {label}
          </span>,
          document.body
        )}
    </>
  );
}

export function PayrollTable({
  rows,
  from,
  to,
  incapacidadFileUrls,
}: {
  rows: WorkerPayrollRow[];
  from: string;
  to: string;
  incapacidadFileUrls: Record<string, string>;
}) {
  const router = useRouter();
  const [previewWorker, setPreviewWorker] = useState<WorkerPayrollRow | null>(null);
  const [detailWorker, setDetailWorker] = useState<WorkerPayrollRow | null>(null);
  const [correctionWorker, setCorrectionWorker] = useState<WorkerPayrollRow | null>(null);
  const [incapacidadWorker, setIncapacidadWorker] = useState<WorkerPayrollRow | null>(null);

  function closeCorrectionModal() {
    setCorrectionWorker(null);
    router.refresh();
  }

  function closeIncapacidadModal() {
    setIncapacidadWorker(null);
    router.refresh();
  }

  if (rows.length === 0) {
    return (
      <p className="text-sm text-neutral-500">
        No hay marcaciones completas (entrada y salida) en el período
        seleccionado.
      </p>
    );
  }

  return (
    <div>
      {/* Mobile: stacked cards (avoids horizontal scroll on narrow screens) */}
      <ul className="divide-y divide-neutral-100 sm:hidden">
        {rows.map((row) => (
          <li key={row.workerId} className="py-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-neutral-900">
                  {row.workerName}
                </p>
                <p className="text-xs text-neutral-500">Doc: {row.documentId}</p>
                {row.missingSalary && (
                  <span className="mt-1 inline-block rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                    Sin salario cargado
                  </span>
                )}
                <p className="mt-0.5 text-xs text-neutral-500">
                  {row.daysWorked} días trabajados
                  {row.projectNames.length > 0 &&
                    ` · ${row.projectNames.join(", ")}`}
                </p>
              </div>
              <Money
                value={row.netPay}
                className="shrink-0 font-semibold text-brand-dark"
              />
            </div>

            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-neutral-600">
              <div>
                <dt className="text-neutral-400">Extras</dt>
                <dd className="text-orange-600">
                  <Money value={row.extrasTotal} />
                </dd>
              </div>
              <div>
                <dt className="text-neutral-400">Descuentos totales</dt>
                <dd>
                  <SignedMoney value={totalDiscounts(row)} kind="discount" />
                </dd>
              </div>
            </dl>

            <div className="mt-3 flex items-center gap-2">
              <button
                onClick={() => setDetailWorker(row)}
                className="flex-1 cursor-pointer rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                Ver detalle
              </button>
              <IconActionButton
                icon={faEye}
                label="Vista previa"
                onClick={() => setPreviewWorker(row)}
              />
              <IconActionButton
                icon={faPen}
                label="Corregir tiempo"
                onClick={() => setCorrectionWorker(row)}
              />
              <IconActionButton
                icon={faFileMedical}
                label="Incapacidad"
                onClick={() => setIncapacidadWorker(row)}
              />
              <PayslipButton row={row} from={from} to={to} />
            </div>
          </li>
        ))}
      </ul>

      {/* Tablet/desktop: full table */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full min-w-[900px] text-left text-sm">
          <thead>
            <tr className="bg-brand-dark text-xs uppercase text-white">
              <th className="rounded-l-lg px-3 py-2">Documento</th>
              <th className="px-3 py-2">Trabajador</th>
              <th className="px-3 py-2">Proyecto</th>
              <th className="px-3 py-2">Días</th>
              <th className="px-3 py-2">Extras</th>
              <th className="px-3 py-2">Descuentos totales</th>
              <th className="px-3 py-2">Neto a pagar</th>
              <th className="rounded-r-lg px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rows.map((row) => (
              <Fragment key={row.workerId}>
                <tr>
                  <td className="px-3 py-2 text-neutral-600">{row.documentId}</td>
                  <td className="px-3 py-2 font-medium text-neutral-900">
                    {row.workerName}
                    {row.missingSalary && (
                      <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
                        Sin salario cargado
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-neutral-600">
                    {row.projectNames.length > 0
                      ? row.projectNames.join(", ")
                      : "-"}
                  </td>
                  <td className="px-3 py-2 text-neutral-600">{row.daysWorked}</td>
                  <td className="px-3 py-2 text-orange-600">
                    <Money value={row.extrasTotal} />
                  </td>
                  <td className="px-3 py-2">
                    <SignedMoney value={totalDiscounts(row)} kind="discount" />
                  </td>
                  <td className="px-3 py-2 font-semibold text-brand-dark">
                    <Money value={row.netPay} />
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setDetailWorker(row)}
                        className="rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                      >
                        Detalle
                      </button>
                      <IconActionButton
                        icon={faEye}
                        label="Vista previa"
                        onClick={() => setPreviewWorker(row)}
                      />
                      <IconActionButton
                        icon={faPen}
                        label="Corregir tiempo"
                        onClick={() => setCorrectionWorker(row)}
                      />
                      <IconActionButton
                        icon={faFileMedical}
                        label="Incapacidad"
                        onClick={() => setIncapacidadWorker(row)}
                      />
                      <PayslipButton row={row} from={from} to={to} />
                    </div>
                  </td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {previewWorker && (
        <PayrollPreviewModal
          row={previewWorker}
          incapacidadFileUrls={incapacidadFileUrls}
          onClose={() => setPreviewWorker(null)}
        />
      )}

      {detailWorker && (
        <WorkerTimeDetailModal
          workerId={detailWorker.workerId}
          workerName={detailWorker.workerName}
          documentId={detailWorker.documentId}
          from={from}
          to={to}
          onClose={() => setDetailWorker(null)}
        />
      )}

      {correctionWorker && (
        <CorrectionTimeModal
          workerId={correctionWorker.workerId}
          workerName={correctionWorker.workerName}
          from={from}
          to={to}
          onClose={closeCorrectionModal}
        />
      )}

      {incapacidadWorker && (
        <IncapacidadModal
          workerId={incapacidadWorker.workerId}
          workerName={incapacidadWorker.workerName}
          documentId={incapacidadWorker.documentId}
          from={from}
          to={to}
          onClose={closeIncapacidadModal}
        />
      )}
    </div>
  );
}
