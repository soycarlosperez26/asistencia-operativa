"use client";

import type { WorkerPayrollRow } from "@/lib/payroll";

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

export function PayrollPreviewModal({
  row,
  incapacidadFileUrls,
  onClose,
}: {
  row: WorkerPayrollRow;
  incapacidadFileUrls: Record<string, string>;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Vista previa</h2>
            <p className="text-xs text-neutral-500">Doc: {row.documentId}</p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Cerrar
          </button>
        </div>

        <CategoryList row={row} incapacidadFileUrls={incapacidadFileUrls} />
      </div>
    </div>
  );
}
