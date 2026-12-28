# Doña Sol · Cargas QR (a prueba)

Programa nuevo de cargas de reparto: arma la carga del día siguiente con la predicción de siempre y va a controlar la **salida** y la **llegada** de cada bidón con su **QR**.

Link: https://juanlagorio.github.io/Cargas-QR/

## Convive con el programa actual

El programa actual ([Cargas](https://juanlagorio.github.io/Cargas-predictivas/)) **sigue siendo el oficial** y este no lo toca:

- Es otro repositorio, con otro link y otro ícono (barra oscura con la etiqueta "A prueba").
- Usa el mismo proyecto de Firebase, pero **solo escribe en colecciones que empiezan con `qr_`**. Las del programa actual se leen desde un único archivo, `js/viejo.js`, que no tiene ninguna forma de escribir.
- Tiene su propia sesión y sus propios datos sin conexión: entrar o salir de uno no afecta al otro.

Las pruebas de `tests/aislamiento.test.js` controlan esas reglas.

## Etapas

| | Qué | Estado |
|---|---|---|
| 1 | Programar la carga con la predicción, hoja de carga con QR y traer los datos del programa actual | **Lista** |
| 2 | Productos y lotes, impresión de stickers | **Lista** (falta cargar las letras de lote) |
| 3 | Salida con lector, también sin señal | Falta |
| 4 | Llegada con lector y hoja de control (Mobility a mano) | Falta |
| 5 | Robot de Mobility | Falta |
| 6 | Panel y búsqueda por código y por lote | Falta |
| 7 | Ver lo que volvió y lo que hay en planta al programar | Falta |

Hasta que estén las etapas 3 y 4, la recarga, la vuelta y el control se anotan a mano, igual que en el programa actual.

## Puesta en marcha

1. **Reglas de Firebase:** agregar el bloque de [`reglas-firestore.txt`](reglas-firestore.txt), sin tocar las que ya están.
2. **Entrar** con la misma cuenta que en el programa actual.
3. **Traer los datos:** Ajustes → *Datos del programa actual* → *Ver qué hay para traer* → *Traer los datos*. Copia productos, repartos y planillas cerradas. Se puede repetir: solo agrega lo que falta, salvo que se marque la opción de reemplazar.

Sin hacer nada de esto también se puede probar: en la pantalla de ingreso, **Probar con datos de ejemplo** (quedan solo en ese equipo).

## Uso

- **Programar** (arriba, en Hoy): abre el próximo día de reparto con la carga sugerida. Se ajusta, se completan camión, vendedor y acompañante, y se confirma.
- **Imprimir**: la hoja de carga en A4, con un QR arriba. El QR dice, por ejemplo, `CARGA20261229R1`: la fecha y el reparto.
- **Abrir una hoja con su QR**: abre esa carga leyendo el QR con el lector o escribiendo el código.

## Stickers

Menú **Stickers**:

- **Imprimir**: se elige producto, lote (el que sigue, o seguir con el último), fecha de elaboración y cantidad. Crear un sticker ya lo asigna a ese producto y lote, en estado *En planta*. Sale un PDF con un sticker por página, del tamaño exacto. Hasta 200 por vez. Necesita internet.
- **Impresos**: buscar por código o lote, imprimir de nuevo (mismos códigos) y anular.
- **Lotes**: letra, último número y nombre corto de cada producto.
- **Medida**: diámetro (35 mm), corrimiento y un sticker de prueba que no gasta códigos.

Todos los productos llevan sticker menos los envases vacíos. Se cambia en Ajustes → Productos.

Los códigos de verdad son **DS** + 6 dígitos y nunca se repiten. En modo prueba son **PR** y siguen desde el PR000036, porque los primeros 35 ya están impresos en papel. Quedan solo en ese equipo.

| Colección | Qué guarda |
|---|---|
| `qr_codigos` | un documento por sticker: producto, lote, elaboración y estado |
| `qr_movimientos` | el historial: impresión, reimpresión, anulación (y después carga, vuelta y venta) |
| `qr_impresiones` | cada tanda impresa |
| `qr_lotes` | letra y último número de cada producto |
| `qr_contadores` | el último código usado. **No tocar a mano** |

## Para programar

App estática (HTML, CSS y JavaScript sin compilar). Firebase compat 9.23 por CDN.

```
npm test        # pruebas
npm start       # servidor local en http://127.0.0.1:8766
```

| Archivo | Qué tiene |
|---|---|
| `js/viejo.js` | lectura de los datos del programa actual (solo lee) |
| `js/qr.js` | códigos de las hojas y dibujo del QR |
| `js/qrcode.mjs` | generador de QR de Kazuhiko Arase, [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4, licencia MIT |
| `js/codigos.js` | códigos, lotes y estados de los stickers |
| `js/store-stickers.js` | guardado de los stickers (reserva de números con transacción) |
| `js/sticker.js` y `js/pdf.js` | dibujo del sticker y PDF |
| `js/predict.js` | la predicción |
| `js/store.js` | guardado en Firebase o en el navegador (modo prueba) |
| `js/hojas.js` | hojas para imprimir |
| `sw.js` | abrir sin internet. La copia va en IndexedDB y no en `caches`, porque las otras apps del mismo dominio borran `caches` al actualizarse |

Al cambiar archivos del programa, subir `VERSION` en `sw.js`. Si se agrega un archivo, sumarlo a la lista `APP`.
