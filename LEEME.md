# Doña Sol · Cargas QR (a prueba)

Programa nuevo de cargas de reparto: arma la carga del día siguiente con la predicción de siempre y controla la **salida** y la **llegada** de cada bidón con su **QR**.

Link: https://juanlagorio.github.io/Cargas-QR/

## Convive con el programa actual

El programa actual ([Cargas](https://juanlagorio.github.io/Cargas-predictivas/)) **sigue siendo el oficial** y este no lo toca:

- Es otro repositorio, con otro link, otro ícono y otro diseño (arriba dice "A prueba").
- Usa el mismo proyecto de Firebase, pero **solo escribe en colecciones que empiezan con `qr_`**. Las del programa actual se leen desde un único archivo, `js/viejo.js`, que no tiene ninguna forma de escribir.
- Tiene su propia sesión y sus propios datos sin conexión: entrar o salir de uno no afecta al otro.

Las pruebas de `tests/aislamiento.test.js` controlan esas reglas.

## Etapas

| | Qué | Estado |
|---|---|---|
| 1 | Programar la carga con la predicción, hoja de carga con QR y traer los datos del programa actual | **Lista** |
| 2 | Productos y lotes, impresión de stickers | **Lista** |
| 3 | Salida con lector, también sin señal | **Lista** (falta probarla con el lector y la tablet de verdad) |
| 4 | Llegada con lector y hoja de control (Mobility a mano) | **Lista** (falta probarla con el lector y la tablet de verdad) |
| 5 | Robot de Mobility | **Lista** (falta instalarlo en la PC de administración) |
| 6 | Panel y búsqueda por código y por lote | **Lista** |
| 7 | Ver lo que volvió y lo que hay en planta al programar | **Lista** |

Lo vendido sin factura se trae solo de Registro de Ventas, con la misma cuenta y contraseña con que se entra acá (tiene que estar creada también en ese proyecto de Firebase). Lo facturado en Mobility lo trae el robot; mientras no esté instalado, se pega desde Excel o se anota a mano.

## Puesta en marcha

1. **Reglas de Firebase:** agregar el bloque de [`reglas-firestore.txt`](reglas-firestore.txt), sin tocar las que ya están.
2. **Entrar** con la misma cuenta que en el programa actual.
3. **Traer los datos:** Ajustes → *Datos* → *Datos del programa actual* → *Ver qué hay para traer* → *Traer los datos*. Copia productos, repartos y planillas cerradas. Se puede repetir: solo agrega lo que falta, salvo que se marque la opción de reemplazar.

Sin hacer nada de esto también se puede probar: en la pantalla de ingreso, **Probar con datos de ejemplo** (quedan solo en ese equipo).

## Uso

- **Repartos** es la pantalla de inicio. Arriba se elige el día: hoy, el próximo día de reparto u otra fecha. Cada camión muestra por dónde va (armado, salida, vuelta, control) y el botón amarillo es siempre lo que toca hacer.
- **Armar la carga**: se abre con la carga sugerida. Se ajusta, se completan camión, vendedor y acompañante (en *Datos del reparto*), y se toca **Confirmar la carga**: queda armada, pero el camión todavía no salió. Tocando el número sugerido se ve por qué es ese.
- **Volvió** y **En planta**, al lado de lo sugerido: cuánto volvió en los camiones la última vez que salieron y cuántos bidones con sticker hay en planta. Lo que volvió es lo que salió en un camión y no se vendió: abajo del nombre dice que se cargue primero, para que no quede producto viejo. También sale en la hoja impresa y al cargar con QR. La cantidad sugerida no cambia por esto.
- **Imprimir**: la hoja de carga en A4, con un QR arriba. El QR dice, por ejemplo, `CARGA20261229R1`: la fecha y el reparto.
- **Abrir una hoja**: abre esa carga leyendo el QR con el lector o escribiendo el código. En Repartos también se puede leer la hoja directamente, sin tocar nada.
- **Pantalla oscura y letra más grande:** Ajustes → *Este equipo*. Vale solo para ese equipo.

## Cargar con QR

En Repartos, **Cargar con QR** en el camión (o leer el QR de la hoja). Se leen **todos** los bidones del camión, también los que quedaron de ayer.

- **Con qué se lee:** el lector (como un teclado: no hay que tocar ningún campo), **Usar la cámara** o **Escribir código** (se pueden saltear los ceros: *hi 123*).
- **Verde:** se contó. **Amarillo:** ya estaba leído, no se cuenta dos veces. **Rojo:** no se cargó (no existe, anulado, figura vendido, está en otro camión). Los dos últimos se pueden cargar igual y queda anotado.
- **A mano:** todos los productos se pueden leer o contar a mano (botón *A mano*), tengan o no stickers impresos, y se pueden mezclar: leer 1 y contar 4. De lo contado a mano se sabe cuánto salió, pero no qué bidón.
- **Cerrar carga:** guarda la hora y lo que salió de verdad, al lado de lo que decía la carga armada. Las diferencias se muestran pero no frenan. Lo que se lee después se suma como **recarga**. **Corregir la salida** la vuelve a abrir.
- **Salió sin leer QR** (en la planilla): para el día que no se pueda usar el lector.

**Sin señal** funciona igual: cada lectura queda en el equipo y abajo dice cuántas faltan enviar. Un código que el equipo no conoce queda *a confirmar* y se revisa solo cuando vuelve internet; si la carga ya se había cerrado, se corrige el número. La tablet tiene que haber abierto esta pantalla una vez con internet.

## Cuando vuelve el camión

En Repartos, **Volvió un camión**, y se elige el camión en la lista de los que están en la calle (o se lee el QR de la hoja). Se lee igual que en la carga: lector, cámara o escribiendo el código, también sin señal.

- **Se leen todos los bidones que volvieron.** Lo que no tenga sticker se cuenta con el botón *A mano*.
- **Lo que salió y no se leyó queda como vendido** al tocar **Cerrar vuelta**. Lo que se leyó queda en planta.
- **Rojo, "No salió en este camión":** no se cuenta, salvo que se toque **Agregar igual**. Queda anotado y sale en la hoja de control.
- **Al cerrar** se anota quién controló y una nota (regalos, bidones rotos…).
- **Corregir la vuelta** la vuelve a abrir para leer o sacar bidones. Al cerrarla de nuevo se corrige todo.
- **Dos tablets a la vez:** si una estaba sin señal cuando la otra cerró la vuelta, la planilla y los bidones se corrigen solos cuando vuelve internet.

Si la vuelta se anota a mano en la planilla en vez de leer, los números quedan bien, pero no se sabe **qué** bidón volvió: esos códigos siguen figurando en el camión hasta que se vuelvan a leer.

## El control

Después de la vuelta se abre el paso **Control**. Compara lo que **se fue** (salió menos volvió) con lo **vendido** (facturado en Mobility más sin factura):

- **Con el robot**, lo facturado aparece solo, más o menos medio minuto después de cerrar la vuelta. Si no pudo, dice por qué y hay un botón **Reintentar** (también en el Panel). **Traer de nuevo** sirve si después se hizo otra factura o una nota de crédito.
- **Pegar de Mobility:** para cuando el robot no está. Se copian en Excel el código y la cantidad y se pegan, o se escribe producto por producto. Lo cargado a mano no lo pisa el robot.
- Hasta que estén, dice *Ventas pendientes*. La vuelta se cierra igual.
- **Diferencia:** 0, *Falta N* (se fueron más de los que se vendieron) o *Sobra N* (se vendieron más de los que se fueron).
- Los regalos no se calculan: los explica en la nota quien controla.
- **Hoja de control:** una A4 con todo eso, la nota y las dos firmas. Entre paréntesis va lo vendido sin factura. Si faltan las ventas, sale con esas columnas en blanco.

## Panel y búsqueda

El Panel tiene tres partes: **El día**, **Imprimir** (todas las hojas juntas) y **Números** (lo vendido, lo que volvió, las diferencias y lo que más sale).

**El día:** a qué hora salió y volvió cada camión, cuánto cargó y cuánto volvió, la diferencia con las ventas y las alertas. Las alertas son bidones que figuraban vendidos o en otro camión y se cargaron igual, los que volvieron sin haber salido, códigos sin confirmar, camiones que nunca volvieron y problemas con Mobility. Abajo de la tabla dice cuál es cada una.

**Buscar un bidón o un lote:** en *El día* se escribe el código (HI000123) o el lote (HI12), o se toca **Leer un sticker** para usar el lector o la cámara.

- **Un bidón:** dónde está ahora y su historia completa, desde que se imprimió el sticker.
- **Un lote:** cuántos hay en planta, en qué camión, vendidos (qué día y en qué reparto) y anulados, con los códigos de cada grupo.

Si la vuelta de un camión se contó sin leer los QR, sus bidones siguen figurando en el camión, y la búsqueda lo aclara.

## Robot de Mobility

Es un programa chico que queda andando, sin ventana, en la **PC de administración** (Windows). Cada 15 segundos se fija si se cerró una vuelta; si se cerró, entra a Mobility, baja *Productos por items* de ese día y ese reparto y anota lo facturado en la planilla. En Mobility solo lee.

Se eligió la PC y no Firebase Cloud Functions porque Functions pide el plan pago (Blaze). Si la PC está apagada no se pierde nada: al prenderla trae lo que quedó pendiente.

**Instalarlo** (una sola vez, en la PC de administración):

1. Bajar el programa: en GitHub, *Code → Download ZIP*, y descomprimirlo.
2. Abrir la carpeta `robot` y hacer doble clic en **Instalar robot**. Si falta Node.js, lo baja; después hay que abrirlo de nuevo.
3. Escribir la cuenta de Cargas QR y el usuario de Mobility. Prueba las dos antes de guardar.

En Ajustes → *Repartos*, abajo, *Robot de Mobility* tiene que decir **Andando**. Se prende solo al iniciar sesión en Windows. Si cambia una clave, o para actualizarlo, se vuelve a hacer lo mismo.

**Claves:** quedan solo en esa PC, cifradas por Windows, en `%LOCALAPPDATA%\CargasQR-robot`. Nunca van al código ni a GitHub. En esa carpeta está también `robot.log`, con lo que fue haciendo. Conviene que Mobility tenga un usuario aparte para el robot, solo de consulta.

**Qué cuenta:**

| Documento | |
|---|---|
| E-Factura, E-Ticket (y contingencia) | suman |
| Notas de crédito | restan |
| Notas de débito, E-Remito | no cuentan |
| Líneas REDONDEO (código N/A) | no cuentan |

- El código `4_4` de Mobility es el producto 4. Lo facturado que no está en la lista de productos se avisa aparte.
- El reparto es la columna *Vendedor*: `reparto1`, `reparto2`, `reparto3`, `puntadeleste/piriapolis` (Reparto 4) y `costadeoro` (Reparto 5). Se corrige en Ajustes → Repartos.
- **Bolsas:** se cobran por kilo pero salen por paquete, así que los kilos se pasan a paquetes (11,65 kg de las grandes es 1). Un paquete grande pesa unos 11,5 kg y uno chico unos 4,7. Si cambia el peso, se corrige en `KILOS_POR_PAQUETE`, en `js/bolsas.js`. El control muestra los kilos y los paquetes. Lo mismo con las planillas del programa actual, donde se anotan en gramos (11500): acá se ven en paquetes. En la planilla se puede escribir la cantidad de paquetes o el peso.

**Para sacarlo:** en el Programador de tareas de Windows, borrar *Cargas QR - robot de Mobility*, y después la carpeta.

## Probar sin impresora de stickers ni lector

Stickers → *En hoja común (A4)*, imprimir, y leer con la cámara, o escribir los códigos. En modo prueba, PR000001 a PR000035 tienen productos de ejemplo, y en el control hay un botón que llena lo de Mobility con un ejemplo.

## Stickers

Menú **Stickers**:

- **Imprimir**: se elige producto, lote, fecha de elaboración y cantidad. Crear un sticker ya lo asigna a ese producto y lote, en estado *En planta*. Sale un PDF con un sticker por página, del tamaño exacto. Hasta 200 por vez. Necesita internet.
- **Impresos**: buscar por código o lote, imprimir de nuevo (mismos códigos) y anular.
- **Lotes**: letras, último número y nombre corto de cada producto. No hace falta llenarlo antes: se completa solo al imprimir.
- **Medida**: diámetro (35 mm), corrimiento y un sticker de prueba que no gasta códigos.

Todos los productos llevan sticker menos los envases vacíos. Se cambia en Ajustes → Productos.

Cada sticker lleva dos cosas distintas:

- **Lote** (grande, abajo): la tanda. Son las dos letras del producto, que se eligen la primera vez que se imprime, y un número que sube solo: HI1, HI2… Todos los bidones de la tanda dicen el mismo.
- **Código** (chico, al costado, y adentro del QR): distinto en cada bidón: las mismas dos letras y seis números que suben de a uno, HI000001, HI000002… Es lo que permite saber dónde está cada uno y no contar dos veces el mismo.

En modo prueba los números de los códigos arrancan en 900001, para que nunca se confundan con los de verdad, y quedan solo en ese equipo. Los PR000001 a PR000035, que ya están impresos en papel, también son de prueba. DS y PR no se pueden usar como letras de un producto.

| Colección | Qué guarda |
|---|---|
| `qr_codigos` | un documento por sticker: producto, lote, elaboración y estado |
| `qr_movimientos` | el historial: impresión, reimpresión, anulación, carga, vuelta, venta y sacado. Carga, vuelta y venta tienen id fijo, código + carga, para no contar dos veces |
| `qr_cargas` | la planilla de cada día y reparto |
| `qr_config` | productos, repartos y ajustes |
| `qr_robot` | la última vez que se vio andando al robot de Mobility |
| `qr_impresiones` | cada tanda impresa |
| `qr_lotes` | letras y último número de cada producto |
| `qr_contadores` | el último número usado con cada par de letras. **No tocar a mano** |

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
| `js/carga.js` | qué pasa con cada lectura y cómo se cuenta (sin guardar nada) |
| `js/vuelta.js` | lo mismo para la vuelta: qué volvió, qué quedó vendido y cómo se corrige lo que llega tarde |
| `js/planta.js` | qué volvió la última vez, qué hay en planta y qué usar primero |
| `css/app.css` y `css/hojas.css` | las pantallas y las hojas impresas, separadas: cambiar las pantallas no toca lo que se imprime |
| `fuentes/` | letras [Atkinson Hyperlegible Next y Mono](https://www.brailleinstitute.org/freefont/) (pantallas), Archivo y Figtree (hojas). Licencia OFL |
| `js/views/salida.js` y `js/views/vuelta.js` | pantallas de carga y de vuelta con QR |
| `js/views/lectura.js` | lo que comparten esas dos pantallas |
| `js/mobility.js` | qué suma y qué resta de Mobility (lo usan la página y el robot) |
| `robot/trabajo.mjs` | qué hace el robot con cada vuelta cerrada |
| `robot/mobility.mjs` y `robot/xlsx.mjs` | entrar a Mobility, bajar el reporte y leer el Excel. Si Mobility cambia la página, se arregla acá |
| `robot/firestore.mjs` y `robot/claves.mjs` | Firebase y las claves cifradas |
| `robot/robot.mjs` y `robot/instalar.mjs` | el programa que queda andando y su instalador. `node robot.mjs --ver 2026-12-30 reparto1` muestra lo facturado sin guardar nada |
| `js/lector.js` y `js/camara.js` | lector, sonidos y cámara |
| `js/jsqr.mjs` | lector de QR por cámara, [jsQR](https://github.com/cozmo/jsQR) 1.4.0, licencia Apache-2.0. Solo se usa si el navegador no trae uno |
| `js/predict.js` | la predicción |
| `js/store.js` | guardado en Firebase o en el navegador (modo prueba) |
| `js/hojas.js` | hojas para imprimir |
| `sw.js` | abrir sin internet. La copia va en IndexedDB y no en `caches`, porque las otras apps del mismo dominio borran `caches` al actualizarse |

Al cambiar archivos del programa, subir `VERSION` en `sw.js`. Si se agrega un archivo, sumarlo a la lista `APP`.
