"use client";

import { Fragment, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFilePdf, faPen, faFileMedical } from "@fortawesome/free-solid-svg-icons";
import type { WorkerPayrollRow } from "@/lib/payroll";
import { generatePayslipPdf } from "@/lib/payslipPdf";
import { COMPANY_NAME } from "@/lib/config";
import { CorrectionTimeModal } from "./corrections/CorrectionTimeModal";
import { IncapacidadModal } from "./incapacidades/IncapacidadModal";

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

/** Solo se muestra cuando hubo alguna falta o compensación real en el período — nada que ver para un trabajador sin novedad. */
function HoursCompensationBlock({ row }: { row: WorkerPayrollRow }) {
  const c = row.hoursCompensation;
  if (c.deficitHours <= 0 && c.compensatedHours <= 0) return null;

  return (
    <div className="mt-4 border-t border-neutral-200 pt-3">
      <p className="mb-2 text-xs font-semibold uppercase text-neutral-500">
        Compensación de horas (jornada legal)
      </p>
      <ul className="space-y-1 text-xs text-neutral-700">
        <li className="flex justify-between">
          <span>Horas faltantes en el período</span>
          <span>{c.deficitHours.toFixed(2)} h</span>
        </li>
        <li className="flex justify-between">
          <span>Horas extra antes de compensar</span>
          <span>{c.extraHoursBeforeCompensation.toFixed(2)} h</span>
        </li>
        <li className="flex justify-between font-medium text-neutral-900">
          <span>Horas compensadas</span>
          <span>{c.compensatedHours.toFixed(2)} h</span>
        </li>
        <li className="flex justify-between font-medium text-neutral-900">
          <span>Horas extra netas pagadas</span>
          <span>{c.extraHoursAfterCompensation.toFixed(2)} h</span>
        </li>
      </ul>
    </div>
  );
}

function CategoryList({
  row,
  incapacidadFileUrls,
}: {
  row: WorkerPayrollRow;
  incapacidadFileUrls: Record<string, string>;
}) {
  const totalDiscountsValue = totalDiscounts(row);
  return (
    <>
      <p className="mb-2 text-xs font-semibold uppercase text-neutral-500">
        Devengado — {row.workerName}
      </p>
      <ul className="divide-y divide-neutral-200 text-xs">
        <li className="flex items-center justify-between gap-2 py-1.5">
          <span className="font-medium text-neutral-800">Básico</span>
          <SignedMoney value={row.basico} kind="earning" className="font-medium" />
        </li>
        {row.categories
          .filter((cat) => cat.hours > 0)
          .map((cat) => (
            <li key={cat.key} className="flex items-center justify-between gap-2 py-1.5">
              <div>
                <p className="font-medium text-neutral-800">
                  {cat.code} — {cat.label}
                </p>
                <p className="text-neutral-500">
                  {cat.hours.toFixed(2)} h · {cat.factor}x
                </p>
              </div>
              <SignedMoney value={cat.value} kind="earning" className="font-medium" />
            </li>
          ))}
        <li className="flex items-center justify-between gap-2 py-1.5">
          <span className="font-medium text-neutral-800">Auxilio de transporte</span>
          <SignedMoney value={row.transportAllowance} kind="earning" className="font-medium" />
        </li>
        {row.lunchSubsidy > 0 && (
          <li className="flex items-center justify-between gap-2 py-1.5">
            <span className="font-medium text-neutral-800">Subsidio de almuerzo</span>
            <SignedMoney value={row.lunchSubsidy} kind="earning" className="font-medium" />
          </li>
        )}
        {row.includePrimas && (
          <li className="flex items-center justify-between gap-2 py-1.5">
            <span className="font-medium text-neutral-800">Primas</span>
            <SignedMoney value={row.primas} kind="earning" className="font-medium" />
          </li>
        )}
        {row.incapacidadDays > 0 && (
          <li className="flex items-center justify-between gap-2 py-1.5">
            <span className="font-medium text-neutral-800">
              Incapacidad ({row.incapacidadDays} {row.incapacidadDays === 1 ? "día" : "días"})
            </span>
            <SignedMoney value={row.incapacidad} kind="earning" className="font-medium" />
          </li>
        )}
        {row.manualAdjustmentsTotal !== 0 && (
          <li className="flex items-center justify-between gap-2 py-1.5">
            <span className="font-medium text-neutral-800">Ajustes manuales</span>
            <SignedMoney value={row.manualAdjustmentsTotal} kind="earning" className="font-medium" />
          </li>
        )}
        <li className="flex items-center justify-between gap-2 py-1.5 font-semibold text-neutral-900">
          <span>Total devengado</span>
          <SignedMoney value={row.totalEarned} kind="earning" className="font-semibold" />
        </li>
      </ul>

      <HoursCompensationBlock row={row} />

      <p className="mt-4 mb-2 text-xs font-semibold uppercase text-neutral-500">Descuentos</p>
      <ul className="divide-y divide-neutral-200 text-xs">
        <li className="flex items-center justify-between gap-2 py-1.5">
          <span className="text-neutral-800">Salud</span>
          <SignedMoney value={row.healthDeduction} kind="discount" />
        </li>
        <li className="flex items-center justify-between gap-2 py-1.5">
          <span className="text-neutral-800">Pensión</span>
          <SignedMoney value={row.pensionDeduction} kind="discount" />
        </li>
        {row.fspDeduction > 0 && (
          <li className="flex items-center justify-between gap-2 py-1.5">
            <span className="text-neutral-800">FSP</span>
            <SignedMoney value={row.fspDeduction} kind="discount" />
          </li>
        )}
        {row.manualDiscountsTotal !== 0 && (
          <li className="flex items-center justify-between gap-2 py-1.5">
            <span className="text-neutral-800">Descuentos manuales</span>
            <SignedMoney value={row.manualDiscountsTotal} kind="discount" />
          </li>
        )}
        <li className="flex items-center justify-between gap-2 py-1.5 font-semibold">
          <span className="text-neutral-900">Total descuentos</span>
          <SignedMoney value={totalDiscountsValue} kind="discount" className="font-semibold" />
        </li>
      </ul>

      <p className="mt-3 flex items-center justify-between border-t border-neutral-200 pt-3 text-sm font-bold text-neutral-900">
        <span>Neto a pagar</span>
        <Money value={row.netPay} />
      </p>

      <ContributionsBreakdown row={row} incapacidadFileUrls={incapacidadFileUrls} />
    </>
  );
}

function ContributionsBreakdown({
  row,
  incapacidadFileUrls,
}: {
  row: WorkerPayrollRow;
  incapacidadFileUrls: Record<string, string>;
}) {
  const cost = row.employerCost;
  return (
    <div className="mt-4 border-t border-neutral-200 pt-3">
      <p className="mb-2 text-xs font-semibold uppercase text-neutral-500">
        Aportes y prestaciones del empleador (no afecta el neto)
      </p>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-neutral-700">
        <li className="flex justify-between">
          <span>Salud empleador</span>
          <Money value={cost.healthEmployer} />
        </li>
        <li className="flex justify-between">
          <span>Pensión empleador</span>
          <Money value={cost.pensionEmployer} />
        </li>
        <li className="flex justify-between">
          <span>Caja de compensación</span>
          <Money value={cost.cajaCompensacion} />
        </li>
        <li className="flex justify-between">
          <span>ICBF</span>
          <Money value={cost.icbf} />
        </li>
        <li className="flex justify-between">
          <span>SENA</span>
          <Money value={cost.sena} />
        </li>
        <li className="flex justify-between">
          <span>Cesantías</span>
          <Money value={cost.cesantias} />
        </li>
        <li className="flex justify-between">
          <span>Intereses cesantías</span>
          <Money value={cost.cesantiasInteres} />
        </li>
        <li className="flex justify-between">
          <span>Vacaciones</span>
          <Money value={cost.vacaciones} />
        </li>
        <li className="flex justify-between">
          <span>ARL (nivel {row.arlRiskLevel})</span>
          <Money value={cost.arl} />
        </li>
      </ul>
      <p className="mt-2 flex justify-between text-xs font-semibold text-neutral-900">
        <span>Costo empleador total</span>
        <Money value={cost.total} />
      </p>
      {row.correctionsApplied.length > 0 && (
        <div className="mt-3 border-t border-neutral-200 pt-3">
          <p className="mb-1 text-xs font-semibold uppercase text-neutral-500">
            Correcciones manuales aplicadas
          </p>
          <ul className="space-y-0.5 text-xs text-neutral-600">
            {row.correctionsApplied.map((c) => (
              <li key={c.date}>
                {c.date}
                {c.note ? ` — ${c.note}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      {row.incapacidadRecords.length > 0 && (
        <div className="mt-3 border-t border-neutral-200 pt-3">
          <p className="mb-1 text-xs font-semibold uppercase text-neutral-500">
            Incapacidades reportadas
          </p>
          <ul className="space-y-0.5 text-xs text-neutral-600">
            {row.incapacidadRecords.map((rec) => (
              <li key={rec.id} className="flex items-center justify-between gap-2">
                <span>
                  {rec.startDate} a {rec.endDate}
                  {rec.note ? ` — ${rec.note}` : ""}
                </span>
                {incapacidadFileUrls[rec.id] && (
                  <a
                    href={incapacidadFileUrls[rec.id]}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 font-medium text-brand-dark hover:underline"
                  >
                    Ver evidencia
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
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
  const [expanded, setExpanded] = useState<string | null>(null);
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
                onClick={() =>
                  setExpanded(expanded === row.workerId ? null : row.workerId)
                }
                className="flex-1 cursor-pointer rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
              >
                {expanded === row.workerId ? "Ocultar detalle" : "Ver detalle"}
              </button>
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

            {expanded === row.workerId && (
              <div className="mt-3 rounded-lg bg-neutral-50 p-3">
                <CategoryList row={row} incapacidadFileUrls={incapacidadFileUrls} />
              </div>
            )}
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
                        onClick={() =>
                          setExpanded(expanded === row.workerId ? null : row.workerId)
                        }
                        className="rounded-lg border border-neutral-300 px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50 cursor-pointer"
                      >
                        {expanded === row.workerId ? "Ocultar" : "Detalle"}
                      </button>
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
                {expanded === row.workerId && (
                  <tr>
                    <td colSpan={8} className="bg-neutral-50 px-3 py-3">
                      <CategoryList row={row} incapacidadFileUrls={incapacidadFileUrls} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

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
