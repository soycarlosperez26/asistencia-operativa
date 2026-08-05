export type UserRole = "admin" | "supervisor";
export type AttendanceType = "entrada" | "salida";
export type OrganizationStatus = "pending" | "approved" | "rejected";
export type BloodType = "O+" | "O-" | "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-";
export type WorkerShiftCategory =
  | "administrativo"
  | "operativo_dia"
  | "operativo_noche"
  | "otras_obras";
/** Cargo del trabajador — determina si se le pide un proyecto asignado (ver Trabajadores). */
export type WorkerCargo = "operario" | "administrativo";

/**
 * Un negocio registrado en LaborTime. Todo lo operativo (proyectos,
 * trabajadores, asistencia, etc.) pertenece a una organización — ver
 * migración 0016 y docs/LABORTIME-DEMO-MVP.md.
 */
export interface Organization {
  id: string;
  name: string;
  /** Ruta dentro del bucket de Storage "org-icons" — null = logo genérico. */
  icon_path: string | null;
  status: OrganizationStatus;
  owner_id: string | null;
  created_at: string;
  approved_at: string | null;
  approved_by: string | null;
}

export interface Project {
  id: string;
  name: string;
  active: boolean;
  created_at: string;
  /** No todas las queries lo seleccionan — opcional a propósito, ver lib/types.ts. */
  org_id?: string;
}

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  created_at: string;
  /**
   * `org_id`/`is_platform_admin` son opcionales a nivel de tipo porque no
   * todas las queries de `profiles` los seleccionan (ej. /usuarios solo pide
   * id/full_name/role/created_at) — el aislamiento real por negocio lo hace
   * RLS en Postgres, no este tipo. `getCurrentProfile()` sí los trae siempre.
   */
  org_id?: string;
  /** Puede entrar a /plataforma y aprobar/rechazar negocios nuevos. */
  is_platform_admin?: boolean;
}

export interface Worker {
  id: string;
  full_name: string;
  document_id: string;
  qr_token: string;
  active: boolean;
  created_at: string;
  /** Salario mensual — necesario para que Control calcule la nómina. */
  monthly_salary: number | null;
  birth_date: string | null;
  blood_type: BloodType | null;
  email: string | null;
  phone: string | null;
  /** Cargo del trabajador. */
  job_title: string | null;
  /** Nivel de riesgo ARL (1 a 5), usado para calcular el aporte de ARL en nómina. */
  arl_risk_level: number;
  /** Notas libres del admin sobre el trabajador. */
  notes: string | null;
  /** Categoría de turno oficial — null = sin asignar, usa el horario global de legal_parameters. */
  shift_category: WorkerShiftCategory | null;
  /** Proyecto asignado — obligatorio si `job_title` es "operario", null si es "administrativo". */
  project_id: string | null;
  org_id?: string;
}

export interface AttendanceRecord {
  id: string;
  worker_id: string;
  project_id: string;
  supervisor_id: string;
  type: AttendanceType;
  recorded_at: string;
  gps_lat: number | null;
  gps_lng: number | null;
  gps_accuracy: number | null;
  observations: string | null;
  org_id?: string;
}

export interface AttendanceRecordWithRelations extends AttendanceRecord {
  worker: Pick<Worker, "id" | "full_name" | "document_id">;
  project: Pick<Project, "id" | "name">;
  supervisor: Pick<Profile, "id" | "full_name">;
}

/**
 * Parámetros legales de un año: salario mínimo, auxilio de transporte, los
 * 8 factores de recargo/horas extra que usan hoy las 4 plantillas de nómina
 * de la empresa (hoja `HORAS EXTRAS`, fila 8 — idénticos en los 4 proyectos),
 * y los aportes/prestaciones agregados en la corrección de specs del
 * 2026-07-13. Cada *_factor es un multiplicador directo: valor = salario *
 * horas * factor / 240 (misma fórmula que la plantilla Excel). Cada
 * *_percent es un porcentaje directo sobre el básico del período.
 */
export interface LegalParameters {
  id: string;
  year: number;
  minimum_wage: number;
  transport_allowance: number;
  /** HED — hora extra diurna. */
  overtime_day_factor: number;
  /** HEN — hora extra nocturna. */
  overtime_night_factor: number;
  /** RN — recargo nocturno (hora ordinaria en franja nocturna). */
  night_surcharge_factor: number;
  /** HFD — hora festiva/dominical diurna (ordinaria). */
  holiday_day_factor: number;
  /** RN dominical — recargo nocturno en día festivo (manual, no auto-calculado aún). */
  holiday_night_surcharge_factor: number;
  /** HFN — hora festiva/dominical nocturna (ordinaria). */
  holiday_night_factor: number;
  /** HEFD — hora extra festiva/dominical diurna. */
  holiday_overtime_day_factor: number;
  /** HEFN — hora extra festiva/dominical nocturna. */
  holiday_overtime_night_factor: number;
  /** Subsidio de almuerzo por día trabajado. */
  lunch_subsidy_per_day: number;
  /** Hora de inicio del almuerzo ("HH:MM:SS") — se descuenta de las horas trabajadas en Reportes. */
  lunch_break_start: string;
  /** Hora de fin del almuerzo ("HH:MM:SS"). */
  lunch_break_end: string;
  /** Hora de entrada de la jornada ("HH:MM:SS"). */
  shift_start: string;
  /** Hora de salida de la jornada ("HH:MM:SS"). */
  shift_end: string;
  /**
   * Tiempo de espera en minutos: una marcación de entrada temprana, o hasta
   * este margen tardía respecto a shift_start, se registra como shift_start
   * en punto en el cálculo de horas trabajadas (ver applyShiftGracePeriod
   * en lib/reports.ts). No modifica la marca cruda de asistencia.
   */
  grace_minutes: number;
  /**
   * Jornada semanal legal (horas) — dato de referencia (Ley 2101 de 2021 /
   * Ley 2466 de 2025: baja a 42h desde el 15 jul 2026). No se usa todavía en
   * el motor de cálculo de horas extra, que sigue una jornada diaria fija
   * (ver STANDARD_WORKDAY_HOURS en lib/reports.ts).
   */
  weekly_legal_hours: number;
  /** Salud — aporte del empleador (% del básico). */
  health_employer_percent: number;
  /** Salud — aporte del trabajador (% del básico, se descuenta del neto). */
  health_employee_percent: number;
  /** Pensión — aporte del empleador (% del básico). */
  pension_employer_percent: number;
  /** Pensión — aporte del trabajador (% del básico, se descuenta del neto). */
  pension_employee_percent: number;
  /** FSP — fondo de solidaridad pensional (% del básico, se descuenta del neto). */
  fsp_employee_percent: number;
  /** Parafiscal — caja de compensación (% del básico, costo empleador). */
  caja_compensacion_percent: number;
  /** Parafiscal — ICBF (% del básico, costo empleador). */
  icbf_percent: number;
  /** Parafiscal — SENA (% del básico, costo empleador). */
  sena_percent: number;
  /** Prestación social — cesantías (% del básico, costo empleador). */
  cesantias_percent: number;
  /** Prestación social — intereses de cesantías (% del básico, costo empleador). */
  cesantias_interes_percent: number;
  /** Prestación social — vacaciones (% del básico, costo empleador). */
  vacaciones_percent: number;
  /** Prestación social — primas de servicios (% del básico, se paga al trabajador). */
  primas_percent: number;
  /** ARL — riesgo nivel 1 (% del básico, costo empleador). */
  arl_level_1_percent: number;
  /** ARL — riesgo nivel 2 (% del básico, costo empleador). */
  arl_level_2_percent: number;
  /** ARL — riesgo nivel 3 (% del básico, costo empleador). */
  arl_level_3_percent: number;
  /** ARL — riesgo nivel 4 (% del básico, costo empleador). */
  arl_level_4_percent: number;
  /** ARL — riesgo nivel 5 (% del básico, costo empleador). */
  arl_level_5_percent: number;
  /** Incapacidades — porcentaje del básico que se paga al trabajador. */
  incapacidad_percent: number;
  created_at: string;
  updated_at: string;
}

/**
 * Horario oficial de una categoría de turno para un año, vigente desde
 * `effective_from` (ver lib/shiftCategories.ts). `saturday_start`/`saturday_end`
 * null = esta categoría no tiene jornada oficial de sábado.
 */
export interface ShiftCategorySchedule {
  id: string;
  year: number;
  category: WorkerShiftCategory;
  /** Fecha (yyyy-mm-dd) desde la que rige este horario. */
  effective_from: string;
  weekday_start: string;
  weekday_end: string;
  weekday_lunch_start: string | null;
  weekday_lunch_end: string | null;
  saturday_start: string | null;
  saturday_end: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Horario propio de un proyecto — opcional, sin fila = el proyecto no
 * tiene horario propio y el motor sigue resolviendo por categoría de turno
 * del trabajador → horario global (ver lib/shiftCategories.ts). Con fila,
 * este horario gana siempre sobre cualquiera de los otros dos, sin importar
 * la categoría del trabajador que marque asistencia ahí.
 */
export interface ProjectSchedule {
  id: string;
  project_id: string;
  weekday_start: string;
  weekday_end: string;
  weekday_lunch_start: string | null;
  weekday_lunch_end: string | null;
  /** null = este proyecto no tiene jornada propia de sábado. */
  saturday_start: string | null;
  saturday_end: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Incapacidad real reportada de un trabajador (fechas + evidencia opcional)
 * — ver lib/payroll.ts para cómo reemplaza el cálculo global de
 * `incapacidad_percent` por uno basado en días reales.
 */
export interface WorkerIncapacidad {
  id: string;
  worker_id: string;
  start_date: string;
  end_date: string;
  note: string | null;
  /** Ruta dentro del bucket "incapacidades" de Supabase Storage — null = sin evidencia adjunta todavía. */
  file_path: string | null;
  file_name: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type PayrollCorrectionPaymentMode = "auto" | "flat_rate" | "sin_extras";

/**
 * Corrección manual de nómina para un trabajador en una fecha puntual —
 * acuerdos especiales que no siguen las 8 categorías/factores estándar
 * (ver lib/payroll.ts, buildPayrollReport options.corrections).
 */
export interface PayrollCorrection {
  id: string;
  worker_id: string;
  /** Fecha (yyyy-mm-dd) a la que aplica la corrección. */
  correction_date: string;
  /** Reemplaza las horas trabajadas calculadas desde el QR para ese día. */
  hours_override: number | null;
  payment_mode: PayrollCorrectionPaymentMode;
  /** Valor fijo por hora (pesos) cuando payment_mode = "flat_rate". */
  flat_rate_per_hour: number | null;
  /** null = automático; true/false fuerza festivo/no-festivo para este día. */
  festivo_override: boolean | null;
  /** Descuento fijo en pesos, independiente de payment_mode. */
  discount_amount: number;
  /**
   * Si `true`, este día no entra a la bolsa de compensación de horas del
   * período (ni como falta ni como excedente) — se paga tal cual se
   * clasifique, sin que otros días lo compensen ni lo absorban (ver
   * lib/payroll.ts, computeHoursCompensation).
   */
  exclude_from_compensation: boolean;
  note: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}
