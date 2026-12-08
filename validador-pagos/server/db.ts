import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  pagos, usuarios, pagosDivisas, solicitudes, extractos,
  solicitudMensajes, telegramNotificaciones, permisosRoles,
  InsertPago, InsertUsuario, InsertPagoDivisa, InsertSolicitud, InsertExtracto,
} from "@shared/schema";
import { eq, and, or, like, sql } from "drizzle-orm";
import { extractBancoCode } from "@shared/schema";

// Database connection - exported for use in routes.ts
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
export const db = drizzle(pool);

// Helper to convert string ID to number
function toId(id: string | number): number {
  return typeof id === "string" ? parseInt(id) : id;
}

// Normaliza check Megasoft: acepta Si con o sin acento
function isMegaSi(val: string | undefined | null): boolean {
  if (!val) return false;
  return val.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() === "si";
}

// ─── PAGOS BS ───────────────────────────────────────────────────────────────────
export async function getPagos() {
  const result = await db.select().from(pagos).orderBy(pagos.creadoEn);
  return result.reverse();
}

export async function getNextId(): Promise<number> {
  const result = await db.select({ maxId: sql<number>`MAX(${pagos.id})` }).from(pagos);
  return (result[0]?.maxId ?? 0) + 1;
}

export async function addPago(pago: Omit<InsertPago, "id" | "creadoEn">) {
  const id = await getNextId();
  const [created] = await db.insert(pagos).values({
    ...pago,
    id,
    creadoEn: new Date(),
  }).returning();
  return created;
}

export async function updatePagoEstado(id: string | number, estado: string, validadoPor: string, observaciones?: string) {
  const [updated] = await db.update(pagos)
    .set({
      estado,
      validadoPor,
      observaciones: observaciones ?? undefined,
      validadoEn: new Date(),
    })
    .where(eq(pagos.id, toId(id)))
    .returning();
  return updated ?? null;
}

export async function updatePagoCajero(id: string | number, factura: string, megasoft: string, cliente?: string) {
  const [pago] = await db.select().from(pagos).where(eq(pagos.id, toId(id)));
  if (!pago) return null;
  console.log("[updatePagoCajero] id=" + id + ", factura=" + factura + ", cliente=" + cliente + ", megasoft=" + megasoft);
  const [updated] = await db.update(pagos)
    .set({
      factura: factura || pago.factura,
      megasoft,
      cliente: cliente !== undefined ? cliente : pago.cliente,
    })
    .where(eq(pagos.id, toId(id)))
    .returning();
  return updated;
}

export async function updatePagoCajeroPendiente(id: string | number, factura: string, cliente: string, megasoft: string, cajeroEmail: string) {
  const [pago] = await db.select().from(pagos).where(eq(pagos.id, toId(id)));
  if (!pago) return null;
  console.log("[updatePagoCajeroPendiente] id=" + id + ", factura=" + factura + ", cliente=" + cliente + ", megasoft=" + megasoft);
  const autoAprueba = isMegaSi(megasoft);
  const [updated] = await db.update(pagos)
    .set({
      factura: factura || pago.factura,
      cliente: cliente || pago.cliente,
      megasoft,
      estado: autoAprueba ? "Verificado" : pago.estado,
      validadoPor: autoAprueba ? cajeroEmail : pago.validadoPor,
      validadoEn: autoAprueba ? new Date() : pago.validadoEn,
    })
    .where(eq(pagos.id, toId(id)))
    .returning();
  return updated;
}

export async function updatePagoFacturaCliente(id: string | number, factura: string, cliente: string, megasoft?: string, cajeroEmail?: string, rif?: string) {
  const [pago] = await db.select().from(pagos).where(eq(pagos.id, toId(id)));
  if (!pago) return null;
  console.log("[updatePagoFacturaCliente] id=" + id + ", factura=" + factura + ", cliente=" + cliente + ", megasoft=" + megasoft + ", rif=" + rif);
  const newMegasoft = (megasoft !== undefined && megasoft !== "") ? megasoft : (pago.megasoft ?? "");
  const autoAprueba = isMegaSi(newMegasoft);
  const [updated] = await db.update(pagos)
    .set({
      factura: factura !== undefined && factura !== "" ? factura : pago.factura,
      cliente: cliente !== undefined && cliente !== "" ? cliente : pago.cliente,
      megasoft: newMegasoft,
      rif: rif !== undefined && rif !== "" ? rif : pago.rif,
      estado: autoAprueba ? "Verificado" : pago.estado,
      validadoPor: autoAprueba ? (cajeroEmail || "Cajero") + " (Megasoft)" : pago.validadoPor,
      validadoEn: autoAprueba ? new Date() : pago.validadoEn,
    })
    .where(eq(pagos.id, toId(id)))
    .returning();
  return updated;
}

export async function updatePagoEdicion(id: string | number, data: {
  fechaPago: string; bancoEmisor: string; bancoReceptor: string; monto: string;
  referencia: string; celular: string; cliente?: string; observaciones?: string;
  rif?: string; factura?: string; megasoft?: string; cajeroEmail?: string;
}) {
  const [pago] = await db.select().from(pagos).where(eq(pagos.id, toId(id)));
  if (!pago) return null;
  const newMegasoft = data.megasoft !== undefined ? data.megasoft : (pago.megasoft ?? "");
  const autoAprueba = isMegaSi(newMegasoft) && !isMegaSi(pago.megasoft);
  const [updated] = await db.update(pagos)
    .set({
      fechaPago: data.fechaPago,
      bancoEmisor: data.bancoEmisor,
      bancoReceptor: data.bancoReceptor,
      monto: data.monto,
      referencia: data.referencia,
      celular: data.celular,
      cliente: data.cliente !== undefined ? data.cliente : pago.cliente,
      observaciones: data.observaciones !== undefined ? data.observaciones : pago.observaciones,
      rif: data.rif !== undefined ? data.rif : pago.rif,
      factura: data.factura !== undefined ? data.factura : pago.factura,
      megasoft: newMegasoft,
      estado: autoAprueba ? "Verificado" : pago.estado,
      validadoPor: autoAprueba ? (data.cajeroEmail || "Admin") + " (Megasoft)" : pago.validadoPor,
      validadoEn: autoAprueba ? new Date() : pago.validadoEn,
    })
    .where(eq(pagos.id, toId(id)))
    .returning();
  return updated;
}

// Normaliza fecha a YYYY-MM-DD desde cualquier formato
export function normalizeDate(f: string): string {
  if (!f) return "";
  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(f)) return f.slice(0, 10);
  // DD/MM/YYYY or DD-MM-YYYY
  const m = f.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return f.slice(0, 10);
}

export async function checkDuplicado(
  referencia: string, monto: string, fechaPago: string, tipoPago: string, bancoReceptor?: string, celular?: string, rif?: string, excludeId?: number | string
) {
  const allPagos = await db.select().from(pagos);
  const normalizeRef = (ref: string) => ref.replace(/\D/g, "").padStart(10, "0").slice(-10);
  const bancoCode = extractBancoCode(bancoReceptor ?? "");
  const cleanRif = (rif || "").replace(/\D/g, "");
  const fechaNorm = normalizeDate(fechaPago);

  const activePagos = excludeId
    ? allPagos.filter(p => String(p.id) !== String(excludeId))
    : allPagos;

  // 1. Coincidencia por 10 dígitos normalizados en el mismo banco
  if (referencia?.trim()) {
    const refNorm = normalizeRef(referencia);
    if (refNorm !== "0000000000") {
      const dup = activePagos.find(p => {
        const pRefNorm = normalizeRef(p.referencia || "");
        if (pRefNorm !== refNorm) return false;
        if (extractBancoCode(p.bancoReceptor) !== bancoCode) return false;
        return true;
      });
      if (dup) return dup;
    }
  }

  // 2. Coincidencia por sufijo (6, 5 y 4 dígitos)
  if (referencia?.trim()) {
    const digits = referencia.replace(/\D/g, "");
    if (digits.length >= 4) {
      const montoNorm = parseFloat(monto.replace(",", ".")) || 0;
      for (const n of [6, 5, 4]) {
        if (digits.length < n) continue;
        const suffix = digits.slice(-n);
        const dupT = activePagos.find(p => {
          const pDigits = (p.referencia || "").replace(/\D/g, "");
          if (pDigits.length < n) return false;
          if (pDigits.slice(-n) !== suffix) return false;
          if (extractBancoCode(p.bancoReceptor) !== bancoCode) return false;

          const pMonto = parseFloat((p.monto || "0").replace(",", ".")) || 0;
          // Redondeo a 2 decimales para evitar el bug de punto flotante de IEEE 754
          const diffMonto = Math.round(Math.abs(pMonto - montoNorm) * 100) / 100;
          const pRif = (p.rif || "").replace(/\D/g, "");
          const mismoRif = cleanRif && pRif && cleanRif === pRif;

          const pFechaNorm = normalizeDate(p.fechaPago);
          const diffDias = (fechaNorm && pFechaNorm)
            ? Math.abs((new Date(fechaNorm + "T12:00:00Z").getTime() - new Date(pFechaNorm + "T12:00:00Z").getTime()) / 86400000)
            : 999;
          const diaCercano = diffDias <= 1;

          // REGLA CRÍTICA 1: Mismo banco receptor + mismo día (o día contiguo) + misma referencia (>= 5 dígitos terminales)
          // En un mismo banco receptor en el mismo día no existen dos depósitos distintos con la misma referencia de 5+ dígitos.
          // Bloquear SIEMPRE, incluso si los montos difieren por céntimos, redondeo o errores tipográficos.
          if (n >= 5 && diaCercano) {
            return true;
          }

          // REGLA 2: Para 6 o más dígitos terminales:
          if (n >= 6) {
            // Tolerancia de hasta 50.00 Bs para cubrir discrepancias de cálculo / redondeos / errores en vouchers
            if (diffMonto <= 50.00) return true;
            // O si coincide la cédula / RIF
            if (mismoRif) return true;
          }

          // REGLA 3: Para 5 dígitos terminales:
          if (n >= 5) {
            // Si coincide la cédula/RIF o el monto coincide con tolerancia de 1.00 Bs
            if (mismoRif || diffMonto <= 1.00) return true;
          }

          // REGLA 4: Para 4 dígitos terminales:
          if (n >= 4) {
            // Si coincide la cédula/RIF y monto cercano
            if (mismoRif && diffMonto <= 1.00) return true;
            // O coincidencia estricta de monto (hasta 0.05 Bs de tolerancia)
            return diffMonto <= 0.05;
          }

          return false;
        });
        if (dupT) return dupT;
      }
    }
  }

  if (tipoPago === "PagoMovil" && !referencia?.trim()) {
    const montoNorm = parseFloat(monto.replace(",", ".")) || 0;
    return activePagos.find(p => {
      if (p.tipoPago !== "PagoMovil" || p.referencia?.trim()) return false;
      const pMonto = parseFloat((p.monto || "0").replace(",", ".")) || 0;
      const diffMonto = Math.round(Math.abs(pMonto - montoNorm) * 100) / 100;
      return diffMonto <= 0.05 &&
        p.fechaPago === fechaPago &&
        (p.celular || "").trim() === (celular ?? "").trim() &&
        extractBancoCode(p.bancoReceptor) === bancoCode;
    }) || null;
  }
  return null;
}

export async function checkDuplicadoDivisa(
  referencia: string, monto: string, fecha: string, tipo: string
) {
  const allPagos = await db.select().from(pagosDivisas);
  const normalizeRef = (ref: string) => ref.replace(/\D/g, "").padStart(10, "0").slice(-10);

  if (referencia?.trim()) {
    const refNorm = normalizeRef(referencia);
    if (refNorm !== "0000000000") {
      const dup = allPagos.find(p => {
        const pRefNorm = normalizeRef(p.referencia || "");
        return pRefNorm === refNorm && p.tipo === tipo;
      });
      if (dup) return dup;
    }
  }

  return null;
}

export async function deletePago(id: string | number) {
  const result = await db.delete(pagos).where(eq(pagos.id, toId(id))).returning();
  return result.length > 0;
}

// ─── USUARIOS ───────────────────────────────────────────────────────────────────
let totpColumnsEnsured = false;
export async function ensureTotpColumns() {
  if (totpColumnsEnsured) return;
  try {
    await pool.query(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_secret text;`);
    await pool.query(`ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS totp_enabled text NOT NULL DEFAULT 'false';`);
    totpColumnsEnsured = true;
  } catch (err: any) {
    console.warn("[db] Aviso asegurando columnas TOTP en usuarios:", err?.message);
  }
}

export async function getUsuarios() {
  await ensureTotpColumns();
  return await db.select().from(usuarios);
}

export async function addUsuario(usuario: Omit<InsertUsuario, "id" | "creadoEn">) {
  const result = await db.select({ maxId: sql<number>`MAX(${usuarios.id})` }).from(usuarios);
  const id = (result[0]?.maxId ?? 0) + 1;
  const [created] = await db.insert(usuarios).values({ ...usuario, id, creadoEn: new Date() }).returning();
  return created;
}

export async function updateUsuario(id: string | number, data: Partial<InsertUsuario>) {
  const [updated] = await db.update(usuarios).set(data).where(eq(usuarios.id, toId(id))).returning();
  return updated;
}

export async function updateUsuarioTelegramChatId(email: string, chatId: string) {
  const [updated] = await db.update(usuarios).set({ telegramChatId: chatId }).where(eq(usuarios.email, email)).returning();
  return updated || null;
}

export async function deleteUsuario(id: string | number) {
  const result = await db.delete(usuarios).where(eq(usuarios.id, toId(id))).returning();
  return result.length > 0;
}

// ─── PAGOS DIVISAS ──────────────────────────────────────────────────────────────
export async function getPagosDivisas() {
  const result = await db.select().from(pagosDivisas).orderBy(pagosDivisas.creadoEn);
  return result.reverse();
}

export async function addPagoDivisa(pago: Omit<InsertPagoDivisa, "id" | "creadoEn" | "validadoEn">) {
  const result = await db.select({ maxId: sql<number>`MAX(${pagosDivisas.id})` }).from(pagosDivisas);
  const id = (result[0]?.maxId ?? 0) + 1;
  console.log("[addPagoDivisa] insertando id=" + id + " vendedor=" + pago.vendedor + " monto=" + pago.monto + " tipo=" + pago.tipo);
  const [created] = await db.insert(pagosDivisas).values({ ...pago, id, creadoEn: new Date() }).returning();
  console.log("[addPagoDivisa] insertado id=" + created?.id);
  return created;
}

export async function updatePagoDivisaEstado(id: string | number, estado: string, validadoPor: string, observaciones: string) {
  const [updated] = await db.update(pagosDivisas).set({
    estado, validadoPor, observaciones, validadoEn: new Date()
  }).where(eq(pagosDivisas.id, toId(id))).returning();
  return updated ?? null;
}

export async function updatePagoDivisaEdicion(id: string | number, data: { fecha: string; nombrePagador: string; monto: string; tipo: string; referencia: string; observaciones?: string }) {
  const [pago] = await db.select().from(pagosDivisas).where(eq(pagosDivisas.id, toId(id)));
  if (!pago) return null;
  const [updated] = await db.update(pagosDivisas).set({
    fecha: data.fecha,
    nombrePagador: data.nombrePagador,
    monto: data.monto,
    tipo: data.tipo,
    referencia: data.referencia,
    observaciones: data.observaciones !== undefined ? data.observaciones : pago.observaciones,
  }).where(eq(pagosDivisas.id, toId(id))).returning();
  return updated;
}

export async function deletePagoDivisa(id: string | number) {
  const result = await db.delete(pagosDivisas).where(eq(pagosDivisas.id, toId(id))).returning();
  return result.length > 0;
}

// ─── SOLICITUDES ───────────────────────────────────────────────────────────────
export async function getSolicitudes() {
  const result = await db.select().from(solicitudes).orderBy(solicitudes.creadoEn);
  return result.reverse();
}

export async function addSolicitud(s: Omit<InsertSolicitud, "id" | "creadoEn">) {
  const result = await db.select({ maxId: sql<number>`MAX(${solicitudes.id})` }).from(solicitudes);
  const id = (result[0]?.maxId ?? 0) + 1;
  const [created] = await db.insert(solicitudes).values({ ...s, id, creadoEn: new Date() }).returning();
  return created;
}

export async function updateSolicitudEstado(id: string | number, estado: string) {
  const [updated] = await db.update(solicitudes).set({ estado }).where(eq(solicitudes.id, toId(id))).returning();
  return updated ?? null;
}

export async function updateSolicitudEdicion(
  id: string | number,
  data: {
    estado?: string; observacionesCompras?: string; fechaTope?: string; cantidad?: string;
    observaciones?: string; categoria?: string; sku?: string; producto?: string;
    cliente?: string; celular?: string;
  },
  usuario?: string,
) {
  const [s] = await db.select().from(solicitudes).where(eq(solicitudes.id, toId(id)));
  if (!s) return null;
  const [updated] = await db.update(solicitudes).set({
    estado: data.estado ?? s.estado,
    observacionesCompras: data.observacionesCompras !== undefined ? data.observacionesCompras : s.observacionesCompras,
    fechaTope: data.fechaTope ?? s.fechaTope,
    cantidad: data.cantidad ?? s.cantidad,
    observaciones: data.observaciones !== undefined ? data.observaciones : s.observaciones,
    categoria: data.categoria ?? s.categoria,
    sku: data.sku !== undefined ? data.sku : s.sku,
    producto: data.producto !== undefined ? data.producto : s.producto,
    cliente: data.cliente !== undefined ? data.cliente : s.cliente,
    celular: data.celular !== undefined ? data.celular : s.celular,
    actualizadoEn: new Date(),
    respondidoPor: usuario || s.respondidoPor,
  }).where(eq(solicitudes.id, toId(id))).returning();
  return updated;
}

export async function deleteSolicitud(id: string | number) {
  const result = await db.delete(solicitudes).where(eq(solicitudes.id, toId(id))).returning();
  return result.length > 0;
}
export async function getSolicitudById(id: string | number) {
  const [found] = await db.select().from(solicitudes).where(eq(solicitudes.id, toId(id)));
  return found ?? null;
}

// ─── SOLICITUD MENSAJES ──────────────────────────────────────────────────────────
export async function getMensajesBySolicitud(solicitudId: string | number) {
  return await db.select().from(solicitudMensajes)
    .where(eq(solicitudMensajes.solicitudId, toId(solicitudId)));
  // Note: results arrive in insertion order (serial id is monotonic)
}

export async function addSolicitudMensaje(data: {
  solicitudId: number;
  autor: string;
  autorNombre?: string | null;
  mensaje?: string | null;
  adjuntoUrl?: string | null;
  adjuntoNombre?: string | null;
  adjuntoTipo?: string | null;
  source?: string;
}) {
  const [created] = await db.insert(solicitudMensajes).values({
    ...data,
    creadoEn: new Date(),
  }).returning();
  return created;
}

// ─── TELEGRAM NOTIFICACIONES ──────────────────────────────────────────────────
export async function addTelegramNotificacion(data: {
  telegramMessageId: string;
  solicitudId: number;
  destinatarioEmail?: string;
}) {
  const [created] = await db.insert(telegramNotificaciones).values({
    ...data,
    creadoEn: new Date(),
  }).returning();
  return created;
}

export async function getTelegramNotificacion(telegramMessageId: string) {
  const [found] = await db.select().from(telegramNotificaciones)
    .where(eq(telegramNotificaciones.telegramMessageId, telegramMessageId));
  return found ?? null;
}


// ─── EXTRACTOS ──────────────────────────────────────────────────────────────────
export async function getMovimientos(banco?: string) {
  if (banco) {
    return await db.select().from(extractos).where(eq(extractos.banco, banco));
  }
  return await db.select().from(extractos);
}

export async function addMovimientos(items: InsertExtracto[]) {
  if (items.length === 0) return;
  const BATCH = 200;
  for (let i = 0; i < items.length; i += BATCH) {
    await db.insert(extractos).values(items.slice(i, i + BATCH));
  }
}

export async function deleteMovimientosBanco(banco: string) {
  const result = await db.delete(extractos).where(eq(extractos.banco, banco)).returning();
  return result.length;
}

export async function marcarUsado(movId: string) {
  await db.update(extractos).set({ usado: "true" }).where(eq(extractos.id, movId));
}

export async function tryMatch(
  tipoPago: string, bancoReceptor: string, fechaPago: string, monto: string, referencia: string, celular: string
) {
  const bancoCodigo = extractBancoCode(bancoReceptor);
  const movs = await db.select().from(extractos).where(
    and(eq(extractos.banco, bancoCodigo), eq(extractos.usado, "false"))
  );
  const montoNum = parseFloat((monto || "0").replace(",", "."));
  const fechaNorm = normalizeDate(fechaPago);
  if (!fechaNorm) {
    console.log("[tryMatch] fechaPago invalida:", fechaPago);
    return null;
  }
  const fechaTarget = new Date(fechaNorm + "T12:00:00Z");
  // Tolerancia estricta de hasta 0.05 Bs (sólo para mitigar precisión de coma flotante en céntimos)
  const TOLERANCIA_MONTO = 0.05;

  console.log("[tryMatch] tipo=" + tipoPago + " banco=" + bancoCodigo + " fecha=" + fechaNorm + " monto=" + montoNum + " ref=" + referencia + " cel=" + celular + " | extractos disponibles: " + movs.length);

  for (const m of movs) {
    const mFechaNorm = normalizeDate(m.fecha);
    if (!mFechaNorm) continue;
    const diffDias = Math.abs((fechaTarget.getTime() - new Date(mFechaNorm + "T12:00:00Z").getTime()) / 86400000);
    if (diffDias > 1) continue;
    const mMonto = parseFloat((m.monto || "0").replace(",", "."));
    const diffMonto = Math.round(Math.abs(mMonto - montoNum) * 100) / 100;
    if (diffMonto > TOLERANCIA_MONTO) continue;

    const refPago = (referencia || "").replace(/\D/g, "");
    const refMov = (m.referencia || "").replace(/\D/g, "");

    // 1. Si ambos tienen al menos 5 dígitos de referencia y coinciden los últimos 5 dígitos:
    if (refPago.length >= 5 && refMov.length >= 5) {
      if (refPago.slice(-5) === refMov.slice(-5)) {
        console.log("[tryMatch] MATCH por referencia (5+ dígitos): pago ref=" + refPago + " mov ref=" + refMov + " movId=" + m.id);
        return m;
      }
    }

    // 2. Si es Transferencia y coinciden en 4 dígitos:
    if (tipoPago === "Transferencia") {
      if (refPago.length >= 4 && refMov.length >= 4 && refPago.slice(-4) === refMov.slice(-4)) {
        console.log("[tryMatch] MATCH Transferencia por referencia (4 dígitos): pago ref=" + refPago + " mov ref=" + refMov + " movId=" + m.id);
        return m;
      }
    }

    // 3. Si es Pago Móvil:
    if (tipoPago === "PagoMovil") {
      const celPago = celular ? celular.replace(/\D/g, "").slice(-9) : "";
      const celMov = m.celular ? m.celular.replace(/\D/g, "").slice(-9) : "";
      // Solo hacer match por celular si el celular coincide Y el monto coincide exactamente
      if (celPago && celMov && celPago === celMov) {
        console.log("[tryMatch] MATCH PagoMovil por celular y monto exacto: pago cel=" + celPago + " mov cel=" + celMov + " movId=" + m.id);
        return m;
      }
    }
  }

  console.log("[tryMatch] NO MATCH encontrado");
  return null;
}

export async function conciliarPago(pagoId: number, conciliadoPor: string) {
  // Leer el pago actual para respetar su estado
  const [pago] = await db.select().from(pagos).where(eq(pagos.id, pagoId));
  if (!pago) return;

  const updateData: Partial<typeof pagos.$inferInsert> = {
    conciliadoEn: new Date(),
    conciliadoPor,
  };

  // Si ya está verificado: mantener "Verificado", no cambiar validadoPor/validadoEn
  // Si está pendiente: marcar como verificado y conciliado
  if (pago.estado === "Pendiente") {
    updateData.estado = "Verificado";
    updateData.validadoPor = conciliadoPor;
    updateData.validadoEn = new Date();
  }

  await db.update(pagos).set(updateData).where(eq(pagos.id, pagoId));
}

// Crea un pago desde la app de conciliaciones (cuando no existe en la BD de pagos)
export async function crearPagoDesdeConciliador(
  data: {
    fechaPago: string; bancoEmisor: string; monto: string; celular: string;
    bancoReceptor: string; referencia: string; tipoPago: string;
    vendedor: string; // usuario que subió el extracto
  }
) {
  const id = await getNextId();
  const [created] = await db.insert(pagos).values({
    id,
    fechaPago: data.fechaPago,
    tipoPago: data.tipoPago,
    bancoEmisor: data.bancoEmisor,
    monto: data.monto,
    celular: data.celular || null,
    bancoReceptor: data.bancoReceptor,
    referencia: data.referencia || null,
    rif: null,
    factura: "",
    estado: "Verificado",
    validadoPor: data.vendedor,
    vendedor: data.vendedor,
    observaciones: "Creado automáticamente por conciliación",
    creadoEn: new Date(),
    cliente: null,
    megasoft: null,
    validadoEn: new Date(),
    conciliadoEn: new Date(),
    conciliadoPor: data.vendedor,
  }).returning();
  return created;
}

export async function getStats(fechaDesde?: string, fechaHasta?: string) {
  let allPagos = await db.select().from(pagos);
  let allDivisas = await db.select().from(pagosDivisas);

  // Normaliza a YYYY-MM-DD para comparación segura independiente del formato
  const toISO = (f: string) => {
    if (!f) return "";
    // Soporta DD/MM/YYYY y YYYY-MM-DD
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(f)) {
      const [d, m, y] = f.split("/");
      return `${y}-${m}-${d}`;
    }
    return f.slice(0, 10);
  };
  if (fechaDesde) {
    const desde = fechaDesde.slice(0, 10);
    allPagos   = allPagos.filter(p  => toISO(p.fechaPago ?? "") >= desde);
    allDivisas = allDivisas.filter(p => toISO(p.fecha ?? "")    >= desde);
  }
  if (fechaHasta) {
    const hasta = fechaHasta.slice(0, 10);
    allPagos   = allPagos.filter(p  => toISO(p.fechaPago ?? "") <= hasta);
    allDivisas = allDivisas.filter(p => toISO(p.fecha ?? "")    <= hasta);
  }

  const total        = allPagos.length;
  const pendientes   = allPagos.filter(p => p.estado === "Pendiente").length;
  const verificados  = allPagos.filter(p => p.estado === "Verificado").length;
  const rechazados   = allPagos.filter(p => p.estado?.startsWith("Rechazado")).length;
  const pagoMovil    = allPagos.filter(p => p.tipoPago === "PagoMovil").length;
  const transferencias = allPagos.filter(p => p.tipoPago === "Transferencia").length;
  const montoTotal   = allPagos.reduce((s, p) => s + (parseFloat(p.monto?.replace(",", ".") ?? "0") || 0), 0);
  const megasoftSi   = allPagos.filter(p => isMegaSi(p.megasoft)).length;
  const megasoftNo   = allPagos.filter(p => p.megasoft === "No").length;
  const megasoftPendiente = allPagos.filter(p => !p.megasoft || p.megasoft === "").length;
  const montoMegasoftSi = allPagos.filter(p => isMegaSi(p.megasoft)).reduce((s, p) => s + (parseFloat(p.monto?.replace(",", ".") ?? "0") || 0), 0);
  const rechazadosMegasoft = allPagos.filter(p => p.estado === "Rechazado Megasoft").length;
  const sinFactura   = allPagos.filter(p => !p.factura || p.factura.trim() === "").length;
  const montoPendientesBs = allPagos.filter(p => p.estado === "Pendiente").reduce((s, p) => s + (parseFloat(p.monto?.replace(",", ".") ?? "0") || 0), 0);
  const validadosManual = allPagos.filter(p => p.estado === "Verificado" && !isMegaSi(p.megasoft)).length;
  const montoValidadosManual = allPagos.filter(p => p.estado === "Verificado" && !isMegaSi(p.megasoft)).reduce((s, p) => s + (parseFloat(p.monto?.replace(",", ".") ?? "0") || 0), 0);

  const totalDivisas    = allDivisas.length;
  const pendientesDivisas = allDivisas.filter(p => p.estado === "Pendiente").length;
  const montoDivisas    = allDivisas.reduce((s, p) => s + (parseFloat(p.monto?.replace(",", ".") ?? "0") || 0), 0);
  const montoPendientesDivisas = allDivisas.filter(p => p.estado === "Pendiente").reduce((s, p) => s + (parseFloat(p.monto?.replace(",", ".") ?? "0") || 0), 0);

  return {
    total, pendientes, verificados, rechazados, pagoMovil, transferencias, montoTotal,
    megasoftSi, megasoftNo, megasoftPendiente, montoMegasoftSi, rechazadosMegasoft,
    sinFactura, montoPendientesBs,
    validadosManual, montoValidadosManual,
    totalDivisas, pendientesDivisas, montoDivisas, montoPendientesDivisas,
  };
}

export async function getExtractosStats() {
  const todos = await db.select().from(extractos);
  const byBanco: Record<string, { total: number; usados: number; disponibles: number; ultimaSubida: string }> = {};
  for (const m of todos) {
    if (!byBanco[m.banco]) byBanco[m.banco] = { total: 0, usados: 0, disponibles: 0, ultimaSubida: "" };
    byBanco[m.banco].total++;
    if (m.usado === "true") byBanco[m.banco].usados++;
    else byBanco[m.banco].disponibles++;
    if (!byBanco[m.banco].ultimaSubida || m.subidoEn > byBanco[m.banco].ultimaSubida) {
      byBanco[m.banco].ultimaSubida = m.subidoEn;
    }
  }
  return { byBanco };
}

export async function importPagosBatch(items: (InsertPago & { creadoEn?: string | Date | null })[]) {
  if (items.length === 0) return 0;
  let imported = 0;
  for (const item of items) {
    try {
      const { creadoEn, ...rest } = item as any;
      await db.insert(pagos).values({
        ...rest,
        creadoEn: creadoEn ? new Date(creadoEn) : new Date(),
      }).onConflictDoNothing();
      imported++;
    } catch { /* skip duplicates */ }
  }
  return imported;
}

export async function importPagosDivisasBatch(items: (InsertPagoDivisa & { creadoEn?: string | Date | null; validadoEn?: string | Date | null })[]) {
  if (items.length === 0) return 0;
  let imported = 0;
  for (const item of items) {
    try {
      const { creadoEn, validadoEn, ...rest } = item as any;
      await db.insert(pagosDivisas).values({
        ...rest,
        creadoEn: creadoEn ? new Date(creadoEn) : new Date(),
        validadoEn: validadoEn ? new Date(validadoEn) : undefined,
      }).onConflictDoNothing();
      imported++;
    } catch { /* skip duplicates */ }
  }
  return imported;
}

export async function importSolicitudesBatch(items: (InsertSolicitud & { creadoEn?: string | Date | null; actualizadoEn?: string | Date | null })[]) {
  if (items.length === 0) return 0;
  let imported = 0;
  let firstError = "";
  let firstFailingItem: any = null;
  for (const item of items) {
    try {
      const { creadoEn, actualizadoEn, ...rest } = item as any;
      await db.insert(solicitudes).values({
        ...rest,
        creadoEn: creadoEn ? new Date(creadoEn) : new Date(),
        actualizadoEn: actualizadoEn ? new Date(actualizadoEn) : undefined,
      }).onConflictDoNothing();
      imported++;
    } catch (e: any) {
      if (!firstError) {
        firstError = e.message;
        firstFailingItem = item;
      }
    }
  }
  if (firstError) console.error(`importSolicitudesBatch: ${firstError} | First failing item:`, JSON.stringify(firstFailingItem));
  return imported;
}

export async function importExtractosBatch(items: InsertExtracto[]) {
  if (items.length === 0) return 0;
  let imported = 0;
  let firstError = "";
  let firstFailingItem: any = null;
  for (const item of items) {
    try {
      await db.insert(extractos).values(item).onConflictDoNothing();
      imported++;
    } catch (e: any) {
      if (!firstError) {
        firstError = e.message;
        firstFailingItem = item;
      }
    }
  }
  if (firstError) console.error(`importExtractosBatch: ${firstError} | First failing item:`, JSON.stringify(firstFailingItem));
  return imported;
}

export async function importUsuariosBatch(items: Omit<InsertUsuario, "creadoEn">[]) {
  if (items.length === 0) return 0;
  let imported = 0;
  for (const item of items) {
    try {
      await db.insert(usuarios).values({ ...item, creadoEn: new Date() }).onConflictDoNothing();
      imported++;
    } catch { /* skip duplicates */ }
  }
  return imported;
}

// Re-export parseExtractoExcel from extractos.ts
export { parseExtractoExcel } from "./extractos";

// ─── PERMISOS DE ROLES (RBAC dinámico) ──────────────────────────────────────
export async function getPermisosRoles() {
  return await db.select().from(permisosRoles).orderBy(permisosRoles.rol, permisosRoles.pagina);
}

export async function getPermisosRolesByRol(rol: string) {
  return await db.select().from(permisosRoles).where(eq(permisosRoles.rol, rol));
}

export async function updatePermisoRol(rol: string, pagina: string, permitido: boolean) {
  const [result] = await db
    .insert(permisosRoles)
    .values({ rol, pagina, permitido: permitido ? "true" : "false" })
    .onConflictDoUpdate({
      target: [permisosRoles.rol, permisosRoles.pagina],
      set: { permitido: permitido ? "true" : "false" },
    })
    .returning();
  return result;
}
