# Validador Pagos - Solicitudes de Productos

## Contexto
Esta aplicación gestiona solicitudes de productos para el área de compras. Los usuarios principales son:
- **Vendedores**: Crean solicitudes, confirman compras, editan observaciones, solicita anulación
- **Compras/Admin**: Gestionan estado, eliminan, responden solicitudes

## Funcionalidades implementadas

### ✅ Completado
1. **Filtro por vendedores** - Select para filtrar solicitudes por vendedor
2. **Buscador por cliente/producto** - Input de búsqueda en la tabla
3. **Botones aceptar/cancelar disponibles en "En Proceso"** - Vendedores pueden confirmar o anular
4. **Tooltip con fecha de creación** - Al pasar sobre el ID muestra fecha de creación
5. **Botón editar observaciones (vendedor)** - Comunicación con compras
6. **Categorías predefinidas para productos nuevos** - 11 categorías:
   - Alarmas, Control de Acceso, Electrónicos, Seguridad, Telefonía
   - Oficina y Hogar, Iluminación, Ferretería, CCTV, Redes, Computación

### ⏳ Pendiente (del 1 al 5, 7)
- **Múltiples items en una solicitud** - Varios productos en una sola solicitud
- **Exportar a Excel** - Descargar solicitudes filtradas
- **Historial de cambios** - Ver quién editó qué y cuándo
- **Adjuntar archivos** - Subir comprobantes o documentos
- **Notificaciones en tiempo real** - Alertas cuando hay nuevas solicitudes
- **Dashboard de estadísticas** - Métricas de solicitudes

## Detalles técnicos

### Estructura de Solicitud (schema.ts)
```
- id, vendedor, cliente, celular
- sku, producto, cantidad
- fechaTope, observaciones, estado
- creadoEn, actualizadoEn
- observacionesCompras, respondidoPor
```

### Estados posibles
- Pendiente, En Proceso, Completada, Cancelada, Agotado

### Roles
- admin, compras, vendedor

---

## 2026-05-08 — Error al actualizar estado: validación + logging

### Problem
El usuario de compras obtenía un error genérico ("Error al actualizar") al cambiar el estado de una solicitud sin saber la causa real. No se mostraba el mensaje de error del servidor.

### Changes
1. **`server/routes.ts`** (`/api/solicitudes/:id/editar`):
   - Added validation for `estado` field against allowed values: `["Pendiente", "En Proceso", "Completada", "Cancelada", "Agotado"]`
   - Improved error logging to include solicitud ID and full error stack trace
   - Server now returns specific error message in response body (`e.message`)

2. **`server/sheets.ts`** (`updateSolicitudEdicion`):
   - Added `?? ""` fallback to `nuevoSku` and `nuevoProducto` in row construction to prevent potential `undefined` values in sheet writes

3. **`client/src/pages/Solicitudes.tsx`** (all mutations):
   - Updated `mutationFn` in `editarSolicitud`, `batchCambiarEstado`, `editarObsVendedor`, and `confirmarCompra` to parse and throw the server's error response
   - Updated `onError` in these mutations to display `err.message` in the toast instead of generic "Error al actualizar"

---

## 2026-10-16 — Integración de Métricas Odoo POS (Pabilo y Megasoft) y Autocompletado de Facturas

### Problema
El dashboard web mostraba 0 aprobados por Megasoft, no reflejaba las validaciones de Pabilo, y marcaba 13 pagos como "Sin factura", lo cual alarmaba a gerencia ya que en Odoo POS sí se procesaban cobros masivos por Megasoft y Pabilo, y las ventas estaban efectivamente facturadas en Odoo pero no registradas en la web.

### Cambios
1. **`validador-pagos/server/odoo.ts`**:
   - `getOdooPosStats`: Extrae métricas en tiempo real de `pos.payment` en Odoo para Megasoft (`BANCO VENEZUELA PDV` / Transitoria Megasoft) y Pabilo (`Pabilo - VENEZUELA CTE` y `Pabilo - Onprotec Binance`).
   - `searchOdooFacturas`: Busca coincidencias en `pos.order` por cliente, monto y término de búsqueda para sugerir el número de factura fiscal (`mf_invoice_number`).
   - Retiro estricto de `cleanName` en `searchProductos` para cumplir con las reglas universales.
2. **`validador-pagos/server/db.ts`**:
   - Agregados contadores de `validadosManual` y `montoValidadosManual` en `getStats`.
3. **`validador-pagos/server/routes.ts`**:
   - `/api/stats`: Incluye bloque `odooPos` con las métricas de Megasoft y Pabilo de Odoo.
   - `/api/odoo/buscar-factura`: Nuevo endpoint para consulta y autocompletado de facturas.
4. **`validador-pagos/client/src/pages/Dashboard.tsx`**:
   - Tarjetas dedicadas para **Pabilo (Odoo POS)** con desglose Venezuela / Binance y monto en USD.
   - Tarjetas para **Megasoft (Odoo POS + Web)** con montos en USD y Bs.
   - Tarjeta para **Verificaciones Manuales en Banco**.
5. **`validador-pagos/client/src/pages/Conciliacion.tsx`**:
   - Detección y sugerencia automática de facturas de Odoo con botón "Usar" y "Consultar en Odoo" en los modales de cajero.

---

## 2026-11-03 — Corrección de Distorsión de Clientes en Sugerencias de Facturas Odoo (Cashea / POS)

### Problema
En pagos reportados de Cashea (como la orden #240310190 de Anthony Stevens Labrador Escalona, CI 20978603), el nombre del cliente se distorsionó a "LEONEL JAVIER GOMEZ SOTO". Esto ocurrió porque el 2 de noviembre Leonel realizó una compra en Odoo POS por un monto similar en Bs (23.129,08 Bs vs 23.128,96 Bs). Al abrir el modal de cajero en Conciliación, `searchOdooFacturas` sugirió la factura de Leonel basada únicamente en monto (ignorando la cédula), y al pulsar el botón "Usar factura", se sobreescribía ciegamente el campo `cliente` del pago.

### Cambios
1. **`validador-pagos/server/odoo.ts` & `server/odoo.ts`** (`searchOdooFacturas`):
   - Integrada validación de `cleanRif`: si se provee RIF/Cédula, busca los partners en Odoo por `vat` y prioriza con +80/+90 puntos la coincidencia exacta de identidad.
   - Si un pedido coincide únicamente en monto pero tiene un RIF o cliente diferente, se reduce el score a 10 y se clasifica explícitamente como "Monto Bs similar de OTRO cliente" para evitar falsos positivos.
2. **`validador-pagos/client/src/pages/Conciliacion.tsx`**:
   - El botón "Usar" sugerencia en los 3 modales de cajero (`cajPend`, `cajero`, `cajFC`) ahora solo asigna el nombre del cliente si el campo `cliente` actual está vacío (`!cliente`), preservando siempre el nombre original del comprador importado desde Cashea.
3. **Auditoría & Corrección de Datos**:
   - Se auditó el 100% del historial de Cashea (1.202 pagos): este era el único caso real con cliente cruzado en toda la base de datos.
   - Se corrigió el pago ID 12712 a `cliente: "ANTHONY STEVENS LABRADOR ESCALONA"`.

---

## 2026-11-17 — Corrección de Detección de Pagos Duplicados (Precisión Flotante y Prefijos Bancarios)

### Problema
Un pago reportado dos veces (Pago Móvil vs Transferencia interbancaria hacia BNC) no fue bloqueado por el validador a pesar de tener la misma referencia terminal (`334693`) y el mismo cliente (CI 31270269):
1. **Prefijos y rellenos bancarios:** El Pago Móvil BNC llegó como `000966334693` (12 dígitos con código de terminal `000966`), mientras que la transferencia BDV llegó como `00000334693` (11 dígitos con ceros a la izquierda). La comparación por 10 dígitos extraía `0966334693` vs `0000334693`, sin coincidencia directa.
2. **Bug de coma flotante en IEEE 754:** La comparación de montos `14.624,00` vs `14.623,98` (`Math.abs(14624.00 - 14623.98)`) produjo `0.020000000000436557`, lo que superó estrictamente la cota previa `<= 0.02`.
3. **Ausencia de cruce por RIF y longitud variable:** No se evaluaba la cédula/RIF en la función de duplicados ni se permitía flexibilidad en diferencias de centavos cuando la coincidencia en los dígitos finales era fuerte (>= 6 dígitos).

### Cambios
1. **`validador-pagos/server/db.ts` (`checkDuplicado`)**:
   - Corrección matemática con redondeo explícito de dos decimales: `Math.round(Math.abs(pMonto - montoNorm) * 100) / 100`.
   - Para coincidencias de 6 o más dígitos terminales de referencia:
     - Se amplió la tolerancia a `<= 1.00 Bs` para admitir redondeos de centavos en vouchers y cuotas.
     - Se activó cruce por Cédula/RIF idéntico (`cleanRif === pRif`).
   - Para 4 y 5 dígitos terminales: tolerancia estricta de hasta `0.05 Bs`.
   - Soporte del parámetro `excludeId` para excluir el propio ID al editar un pago existente.
2. **`validador-pagos/server/routes.ts`**:
   - Actualizadas las llamadas a `checkDuplicado` en creación (`POST /api/pagos`), importación de Cashea (`POST /api/pagos/upload-cashea`) y edición (`PATCH /api/pagos/:id/editar`) pasando el campo `rif` y `id` correspondiente.

---

## 2026-11-27 — Bloqueo de Duplicados Mismo Día/Banco y Validación Estricta con Extracto Bancario

### Problema
1. **Colisión de pagos con montos discrepantes o errores tipográficos**: Se registró un pago por Transferencia con referencia `0000013803` y monto `15.117,10`, y posteriormente la importación de Cashea procesó la misma transacción con referencia `063286013803` y monto `15.177,07` (o viceversa). Como los montos diferían por transposición/redondeo, el validador no detectó el duplicado a pesar de tener la misma fecha (`2026-11-24`), el mismo banco receptor (`0191 BNC`) y los mismos últimos 5 dígitos (`13803`).
2. **Validación errónea contra el extracto bancario**:
   - `tryMatch` tenía una tolerancia desmedida de 5.00 Bs (`TOLERANCIA_MONTO = 5`), permitiendo autoconciliar pagos que no coincidían con el extracto bancario.
   - En la validación manual (`Validar pago en Bs.`), el usuario pegó la línea del extracto bancario (`Abono Pago Movil BNC 63286013803 15.117,07`) en `observaciones` y el sistema permitió marcar como "Verificado" el pago a pesar de que el monto registrado (`15.117,10`) difería del extracto real.

### Cambios
1. **`validador-pagos/server/db.ts` (`checkDuplicado`)**:
   - **Regla Estricta Mismo Día + Mismo Banco**: Si dos pagos coinciden en banco receptor, fecha de pago (mismo día o día contiguo) y al menos 5 dígitos terminales de referencia (`n >= 5`), se bloquean inmediatamente como duplicado sin importar diferencias de montos, céntimos o tipo de pago.
   - Tolerancia para 6+ dígitos ampliada a 50 Bs para atrapar discrepancias numéricas en vouchers.
2. **`validador-pagos/server/db.ts` (`tryMatch`)**:
   - Tolerancia de monto reducida a `0.05 Bs` (estrictamente centavos por redondeo de coma flotante).
   - Coincidencia cruzada de referencias en 5+ dígitos para transferencias y pagos móviles.
3. **`validador-pagos/shared/extractUtils.ts` (`parseBankExtractText`)**:
   - Parser universal de líneas de extractos bancarios (BNC, BDV, Banesco) para extraer monto real y referencias.
4. **`validador-pagos/server/routes.ts` (`PATCH /api/pagos/:id/estado`)**:
   - Si se pega un extracto bancario en observaciones al verificar:
     - Si la diferencia de monto es > 1.00 Bs: **bloquea la verificación con error 400**.
     - Si la diferencia es <= 1.00 Bs (centavos): **sincroniza automáticamente el monto exacto del pago** y la referencia completa al valor real del extracto.
5. **`validador-pagos/client/src/pages/Conciliacion.tsx`**:
   - Al pegar el extracto en el modal de validación, detecta en tiempo real monto y referencia, advierte discrepancias y deshabilita el botón de confirmación si el monto difiere del extracto bancario.

---

## Reglas Universales de Negocio

### Nombres de Productos (Odoo)
- **NO alterar ni limpiar nombres de Odoo**: Está estrictamente prohibido usar funciones como `cleanName` o expresiones regulares para modificar los nombres de los productos. 
- Siempre se debe utilizar y mostrar el valor original devuelto por el campo `display_name` (que típicamente incluye el `[SKU]` al inicio).
- El nombre del producto que viene de Odoo es el que se debe mostrar al usuario, sin excepciones.