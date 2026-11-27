export interface ParsedExtractInfo {
  montoNum: number;
  montoFormatted: string;
  referencias: string[];
}

/**
 * Parsea una línea o bloque de texto copiado de un extracto bancario (BNC, BDV, Banesco, etc.)
 * y extrae el monto abonado en Bolívares y las referencias numéricas asociadas.
 */
export function parseBankExtractText(text: string): ParsedExtractInfo | null {
  if (!text || typeof text !== "string") return null;

  // Buscar montos en formato venezolano (ej: 15.117,07 o 2.186.878,38 o 4.806,64)
  const montoMatches = Array.from(text.matchAll(/(?:^|[\s\t])(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})(?=[\s\t\r\n]|$)/g));
  if (!montoMatches.length) return null;

  // Filtrar montos mayores a 0, tomando el último (típicamente el saldo/crédito abonado)
  const montosValidos = montoMatches
    .map(m => {
      const raw = m[1];
      const val = parseFloat(raw.replace(/\./g, "").replace(",", "."));
      return { raw, val };
    })
    .filter(m => m.val > 0);

  if (!montosValidos.length) return null;
  const montoObj = montosValidos[montosValidos.length - 1];

  // Limpiar fechas y horas para no confundirlas con referencias bancarias
  const cleanTokens = text
    .replace(/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}/g, " ")
    .replace(/\d{1,2}:\d{2}(?::\d{2})?/g, " ")
    .replace(/(?:a\.\s*m\.|p\.\s*m\.)/gi, " ");

  const refMatches = cleanTokens.match(/\b\d{5,15}\b/g) || [];

  return {
    montoNum: montoObj.val,
    montoFormatted: montoObj.raw,
    referencias: refMatches,
  };
}
