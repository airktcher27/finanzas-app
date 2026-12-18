# Finanzas personales

App web instalable (PWA) que guarda tus datos en el dispositivo y los sincroniza entre PC y celular mediante **un archivo cifrado en un repositorio privado de GitHub**. No hay servidor propio ni nada encendido 24/7.

> **0.19.1** · El precio de Londres ya no se descarta cuando tu último precio escrito estaba mal.

> **0.19.0 · Precios de Londres.** Con una clave gratis de **Alpha Vantage** (Ajustes → Precios de inversiones) la app trae
> ISAC, EIMI, IJPA y CSPX de la Bolsa de Londres (en USD, `ISAC.LON`…) y los pasa a pesos con la TRM: es el valor del fondo,
> sin depender de tu último precio. Una consulta por ETF al día (el plan gratis da 25). Si falla, se acaba el cupo o el dato no
> cuadra (3 veces lejos de la estimación, por ejemplo en peniques), se usa la estimación con Twelve Data. **Revisar prima** llena el NAV solo.

> **0.18.0 · Plan en pesos (trii).** La asignación compara **todo en pesos** (lo de dólares con la TRM de hoy) y trae
> plantillas del plan (48 %, 65 % o 75 % EE. UU.). Nueva **Próxima compra**: qué ETF toca, cuántas unidades enteras alcanzan
> con la comisión de trii, lo que sobra y el ahorro que llevas en tu cajita. **Revisar prima** (precio de trii frente al NAV × TRM),
> **precios estimados** de ISAC, EIMI, IJPA y CSPX con su índice de EE. UU. y la TRM, **Exposición por región**,
> **comisiones del año** y **Para la declaración de renta**. La moneda de la última operación se recuerda y trii aparece como cuenta sugerida.

> **0.17.0 · Simulador.** Dos secciones nuevas en **Inversiones** (plegables y quitables en Ajustes → Vista):
> **Tu año frente a la historia** compara el rendimiento de tus inversiones en el año (en pesos y en dólares, con el efecto
> del dólar aparte) con lo que habría dado tu portafolio objetivo en cada año desde 2016, y **Proyección con aportes** simula
> 3.000 futuros con tus aportes por etapa. Detalles en *Simulador* más abajo.

> **0.16.0 · Tema Sobrio y movimiento.** Nuevo estilo **Sobrio** (12 tonos, en Claro, Oscuro y Negro) y la fila
> **Movimiento** en Ajustes → Vista (Según el sistema, Completo, Suave o Apagado), compartidos con tus otras apps.
> Las cifras del Resumen y de Reportes cuentan al aparecer (nunca con los montos ocultos), las barras se llenan, las
> pestañas se deslizan, la cabecera queda fija y se encoge al bajar, los días de Movimientos quedan pegados arriba, el
> ＋ se esconde al bajar y aparece un botón para volver arriba. Base común: repo `diseno-apps` 1.0.0 (`css/`, `js/`, `fuentes/`).

> **0.15.4 · Montos difíciles.** Lee montos sin signo de pesos («1.181.700,00») y con signos raros. Un aviso que claramente es
> un movimiento («Recibiste … en tu cuenta») pero cuyo monto no se puede leer ya no se descarta: entra a la bandeja como
> *Sin monto* y lo completas con *Editar*.

> **0.15.3 · Saltos de línea.** Separa los avisos con cualquier salto de línea (Android, Windows o los raros) además de
> la fecha. El error de 0.15.1 venía de los segundos de la fecha, no del Enter de la macro: el Enter está bien.

> **0.15.2 · Archivo real de la macro.** Lee la fecha con segundos («2026-12-12 15:29:44») y separa los avisos aunque
> la macro los haya escrito pegados en una sola línea. Si ya tenías en la bandeja un aviso con varios pegados, al cargar
> el archivo otra vez se cambia por los avisos separados.

> **0.15.1 · Avisos reales de Nu y Nequi.** Con los avisos de una prueba real (Nu → Nequi por Bre-B), la bandeja entiende
> «Le enviaste … en su cuenta de Nequi» como un envío **desde Nu hacia Nequi** (antes podía tomar a Nequi como el banco que avisa)
> y junta los dos avisos en una sola transferencia. Si pegas el aviso de Nequi sin decir de qué app es, toma la cuenta de la otra mitad.

> **0.15.0 · Bandeja «Por revisar».** Los avisos de tus bancos (Nequi, Nu, Rappi y otros) entran a una bandeja y tú decides:
> **Anotar** (con la cuenta y la categoría que sugiere), **Editar** o **Descartar**. Tres formas de llenarla:
> 1. **Compartir a Finanzas**: en el celular, comparte el texto de un aviso o comprobante y elige Finanzas
>    (hay que tener la app instalada; si no aparece en la lista, ábrela una vez después de actualizar).
> 2. **Pegar avisos**: Movimientos → *Avisos del banco* → *Pegar avisos*.
> 3. **Cargar archivo de la macro**: el archivo que va llenando la macro de MacroDroid (abajo), una línea por aviso.
>
> Lo que la bandeja hace por ti: marca *Parece ya registrado* si ya hay un movimiento igual (±2 días), propone una
> **transferencia** cuando ve la salida de una cuenta tuya y la entrada en otra, recuerda la categoría que eliges para cada comercio
> (como el importador) y ofrece *Anotar los listos* de una vez. **Nunca guarda avisos con códigos, claves ni tokens**, y los avisos
> revisados se borran solos a los 30 días. El ícono de la app (mantener presionado) trae dos atajos: *Nuevo gasto* y *Por revisar*.
>
> **Macro de prueba (MacroDroid, gratis).** Disparador *Notificación recibida* → apps Nequi, Nu y Rappi → *Excluye* «código», «clave».
> Acción *Archivos → Escribir en archivo*, modo **Agregar**, archivo `avisos-banco.txt`, con el texto
> `fecha hora|app|título|texto` usando el menú «…» de texto mágico (fecha como AAAA-MM-DD), **con un Enter al final** para que cada aviso quede en su línea. En HyperOS: batería *Sin restricciones*,
> *Inicio automático* activado y candado en recientes. El archivo nunca sale del celular hasta que tú lo cargas en Finanzas.

> **0.14.1:** si pides sincronizar justo mientras la app limpia el historial o ya está sincronizando, ahora lo repite apenas termina (antes se ignoraba y un cambio podía quedarse sin subir hasta la siguiente vez).

> **0.14.0 · Profesión.** Pestaña nueva (se puede ocultar en Ajustes → Vista) con dos partes:
> la **ruta del egresado** (grado → tarjeta profesional de Colpsic → RUT → afiliación como independiente → ReTHUS y REPS si haces clínica
> → primera PILA → renta), cada paso con fecha sugerida a partir de tu fecha de grado, nota, casilla de hecho y sus fuentes oficiales;
> y la **calculadora de honorarios**: cuánto cobrar por sesión para que te quede lo que buscas, contando gastos del consultorio,
> salud 12,5 % y pensión 16 % sobre el 40 % del ingreso neto (mínimo 1 salario mínimo), Fondo de Solidaridad, ARL opcional,
> sesiones que se cancelan y un colchón. Se conecta con tus movimientos: registra cada cobro con la categoría nueva **Honorarios**
> y la pestaña te dice cuánta PILA te toca el mes siguiente (y la registra con la categoría **Seguridad social (PILA)**).
> Valores de 2026 consultados el 12 dic 2026 (Colpsic, UGPP, DIAN, MinSalud, Secretaría Distrital de Salud); son editables.
> Es una guía, no asesoría contable ni legal.

> **0.13.0 · Estilos Gatitos y Tinta.** En Ajustes → Vista hay dos estilos nuevos: *Gatitos* (azul tinta, durazno y blanco)
> y *Tinta* (blanco y negro, tarjetas blancas con contorno grueso). En los dos, la barra de arriba termina en gotas de tinta
> y un gato se asoma sobre la tarjeta del neto. Los gatos son de una colección de ilustraciones de uso libre (carpeta `gatos/`).

> **0.12.0 · Estilos y nuevo Resumen.** En Ajustes → Vista eliges el **estilo** del sistema de diseño común de tus apps:
> Sereno, Daylight o Panel (cada uno en modo automático, claro, oscuro o negro); reemplaza a los colores. El estilo se comparte
> con tus otras apps en este dispositivo. El Resumen arranca con el neto en una tarjeta destacada, acciones rápidas
> (gasto, ingreso, transferencia y aportar a la cajita) y cuatro cifras del mes.

> **0.11.3 · Arreglo.** Al actualizarse, la app ya no borra la copia sin conexión de tus otras apps (todas viven en el mismo sitio).

> **0.11.2 · Tema Negro.** En Ajustes → Vista, además de automático, claro y oscuro, está *Negro*: fondo negro puro para
> pantallas OLED como la del celular. Como el resto de la vista, se elige en cada dispositivo.

> **0.11.1 · Módulo común.** El motor de sincronización (`crypto.js`, `github.js`, `merge.js`, `sync.js`, `store.js`, `errors.js`)
> se movió a la carpeta **`comun/`**, que es la misma en todas tus apps (también la usa *Semestre*). No cambia nada para ti:
> mismo formato de archivo, mismos datos, misma contraseña. Detalles en `comun/LEEME.md`.
> Si subes por la web de GitHub: arrastra también la carpeta `comun/` y borra del repo los seis archivos viejos de la raíz
> (`crypto.js`, `github.js`, `merge.js`, `sync.js`, `store.js`, `errors.js`). Con git (`git add -A`) se borran solos.

## Probar en tu PC antes de publicar

**No abras `index.html` con doble clic**: el navegador bloquea los módulos y el cifrado en `file://` y no funciona nada. En su lugar, dentro de la carpeta:

```
python3 -m http.server 8000
```

(en Windows puede ser `python -m http.server 8000`) y abre `http://localhost:8000`. Para usarla en el celular necesitas publicarla en GitHub Pages (pasos abajo), porque `localhost` solo existe en tu PC.

## Cómo funciona la privacidad

- El código de la app va en un repositorio **público** (para GitHub Pages). No contiene datos.
- Tus datos van en un repositorio **privado** distinto, en un solo archivo (`datos.enc.json`) cifrado en tu dispositivo con AES-GCM. La contraseña nunca se sube.
- Si pierdes la contraseña, los datos no se pueden recuperar. Guárdala en tu gestor de contraseñas.

## Puesta en marcha

### 1. Crear los dos repositorios en GitHub

| Repositorio | Visibilidad | Contenido |
|---|---|---|
| `finanzas-app` | Público | Los archivos de este zip |
| `finanzas-datos` | **Privado** | Solo un README inicial (márcalo al crearlo: "Add a README file") |

### 2. Publicar la app

1. En `finanzas-app`: **Add file → Upload files** y arrastra todos los archivos del zip (sin la carpeta contenedora; `test-sync.mjs` es opcional).
2. **Settings → Pages → Build and deployment**: Source "Deploy from a branch", rama `main`, carpeta `/ (root)`.
3. Espera uno o dos minutos. La app queda en `https://TU-USUARIO.github.io/finanzas-app/`.

### 3. Crear el token de acceso

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Repository access → Only select repositories** → elige solo `finanzas-datos`.
3. **Permissions → Repository permissions → Contents: Read and write**.
4. Elige una fecha de vencimiento y copia el token (solo se muestra una vez). Anota cuándo vence: ese día habrá que crear otro.

### 4. Configurar el primer dispositivo (PC)

1. Abre la URL de la app → pestaña **Ajustes**.
2. Usuario de GitHub, repositorio `finanzas-datos`, token. Rama y archivo se pueden dejar con sus valores por defecto.
3. **Guardar y sincronizar** → te pedirá crear la contraseña de cifrado.

### 5. Configurar el celular

1. Abre la misma URL y complétala igual: mismo usuario, repositorio y token, y **la misma contraseña**.
2. Instálala:
   - **Android (Chrome):** menú ⋮ → "Instalar app" o "Añadir a pantalla de inicio".
   - **iPhone (Safari):** botón Compartir → "Añadir a pantalla de inicio".

> Importante en iPhone: la app instalada y Safari guardan los datos por separado. Configura y usa siempre la misma (la instalada).

### 6. Probar

Crea una nota en la pestaña **Pruebas** en el PC, toca **Sincronizar**, y en el celular toca **Sincronizar**: debe aparecer. Prueba también marcarla como hecha y borrarla desde el otro lado.

## Cómo se sincroniza

- Al abrir la app, unos segundos después de cada cambio, al recuperar internet, y cuando pulsas **Sincronizar**.
- Cada registro tiene id, fecha de modificación y dispositivo. Al mezclar gana la modificación más reciente de cada registro; los borrados se propagan.
- Como se usan las horas de cada dispositivo, conviene tener la hora automática activada.
- Todo funciona sin internet; los cambios se envían cuando vuelvas a conectarte.

## Respaldo manual

En Ajustes: **Exportar respaldo** descarga un archivo cifrado; **Importar respaldo** lo mezcla con lo que ya tienes. Haz uno de vez en cuando.

## Actualizar la app (con git)

En vez de subir archivos uno por uno en la web de GitHub, publica con **git**: se sube todo de una vez, no se queda ningún archivo atrás y cada versión queda en el historial (si algo falla, puedes volver a la anterior).

### Primera vez

**En Linux (CachyOS/Arch) o Windows, con la terminal:**

1. Instala git: `sudo pacman -S git` (CachyOS) o `winget install Git.Git` (Windows).
2. Dile quién eres (una sola vez):
   ```
   git config --global user.name "Tu nombre"
   git config --global user.email "tu-correo@ejemplo.com"
   ```
3. Descarga tu repositorio de la app a una carpeta:
   - Si ya tienes una llave SSH en GitHub: `git clone git@github.com:TU-USUARIO/finanzas-app.git`
   - Si no: instala la herramienta `gh` (`sudo pacman -S github-cli` o `winget install GitHub.cli`), corre `gh auth login` y luego `gh repo clone TU-USUARIO/finanzas-app`.

**En Windows o Mac, sin terminal:** instala [GitHub Desktop](https://desktop.github.com), inicia sesión y usa **File → Clone repository → finanzas-app**.

### Cada vez que te mande una versión nueva

1. Descomprime el zip **encima** de la carpeta `finanzas-app` (reemplaza los archivos; no borres la carpeta oculta `.git`).
2. Terminal:
   ```
   cd finanzas-app
   git add -A
   git commit -m "Fase 5"
   git push
   ```
   GitHub Desktop: escribe un resumen abajo a la izquierda → **Commit to main** → **Push origin**.
3. En uno o dos minutos GitHub Pages publica la versión nueva. Ábrela con internet en cada dispositivo.

Para volver a una versión anterior de la app: `git revert HEAD` y `git push` (o, en GitHub Desktop, clic derecho sobre el último commit → *Revert changes in commit*).

> **No clones el repositorio de datos (`finanzas-datos`)**: lo maneja la app y su historial se limpia solo; una copia local quedaría desfasada.

## Qué incluye la Fase 1

- **Resumen:** neto, disponible y deuda de tarjetas por moneda (COP y USD por separado), ingresos y gastos del mes, y la lista de cuentas.
- **Cuentas:** débito/ahorros, billetera virtual, efectivo, tarjeta de crédito e inversión, cada una en COP o USD. En las tarjetas pones la *deuda actual* y, si quieres, el *cupo*, y la app te muestra cuánto debes y cuánto te queda disponible.
- **Movimientos:** botón **＋** para registrar gasto, ingreso o transferencia. Las transferencias entre monedas piden también el monto que recibe la cuenta destino (por ejemplo, pesos que pasas a Hapi y los dólares que llegan). Pagar una tarjeta es una transferencia hacia ella.
- **Saldos calculados:** el saldo de cada cuenta es saldo inicial + movimientos; nunca se guarda un saldo, así que dos dispositivos no se pisan.
- **Totales del mes** sin contar transferencias (pagar la tarjeta no es un gasto nuevo: el gasto ya se registró al comprar).
- **Categorías** editables en Ajustes; las archivadas dejan de ofrecerse pero conservan sus movimientos viejos.
- Las "notas de prueba" de la Fase 0 ya no se muestran.

La primera vez, en **Resumen**, el botón *Crear cuentas sugeridas* crea Nequi, Nubank (débito y crédito), Rappi (débito y crédito) y Hapi con saldo en cero; toca cada una para poner su saldo.

## Qué incluye la Fase 2: deudas

Pestaña **Deudas** para lo que te deben (*Me deben*) y lo que debes a personas o entidades (*Debo*). Las tarjetas de crédito siguen en Cuentas.

- **Cada deuda** tiene persona o entidad, moneda, monto, fecha, vencimiento opcional y nota.
- **Abonos parciales:** tocas la deuda y registras abonos (o pagos, si es una deuda tuya) hasta saldarla. No deja abonar más de lo que falta.
- **Cuenta opcional:** si al crear la deuda o al abonar eliges una cuenta, el saldo de esa cuenta se mueve (te prestan: entra; prestas: sale; te pagan: entra; pagas: sale). Si no eliges cuenta, solo se lleva el registro de la deuda.
- **Marcar saldada** cierra una deuda a mano (por ejemplo si te la perdonan); queda en "Saldadas" y se puede reabrir.
- **Resumen:** el neto de cada moneda incluye lo que te deben y lo que debes, y aparece una sección **Vencimientos** con las deudas vencidas o que vencen en los próximos 7 días.
- **Movimientos** también lista los préstamos y abonos que tocan una cuenta, para que cada cambio de saldo tenga explicación. No cuentan como ingreso ni gasto del mes.
- Al **eliminar una deuda** se borran sus abonos y se revierte su efecto en las cuentas.

### Deudas por persona

Arriba de las listas, la sección **Por persona** muestra una tarjeta por cada persona con lo que queda pendiente: *Te debe* o *Le debes* (el neto, por moneda). Si con la misma persona hay deudas en los dos sentidos, también ves el detalle. Los nombres iguales se agrupan sin importar mayúsculas, tildes o espacios ("Juan", " juan "). Las deudas saldadas no cuentan. Toca una tarjeta para ver solo las deudas de esa persona y vuelve a tocarla (o *Quitar filtro*) para ver todas.

### Corte y pago de tarjetas

En una tarjeta de crédito (editar cuenta) puedes poner el **día de corte** y el **día límite de pago**. Con eso:

- La fila de la tarjeta muestra el próximo pago y cuánto toca pagar, y la fecha del próximo corte.
- Si el corte de ese pago ya ocurrió, el monto es la deuda que había al corte menos lo que has abonado desde entonces. Las compras posteriores al corte van al siguiente extracto.
- Si el corte aún no ocurre, el monto es un estimado ("aprox."): lo que debes hasta hoy, que puede crecer hasta el corte.
- Si el pago vence en los próximos 7 días, aparece en **Vencimientos** del Resumen. Al tocarlo se abre una transferencia hacia la tarjeta con el monto ya puesto; eliges desde qué cuenta pagas.

## Qué incluye la Fase 3: reportes y presupuesto

Pestaña **Reportes**. Arriba, una sola fila de filtros (mes y moneda) que controla todo lo de abajo:

- **Ingresos, gastos y balance** del mes, con la variación contra el mes anterior (▲/▼ en verde o rojo según si subir es bueno o malo).
- **Gastos por categoría:** barras ordenadas de mayor a menor, con el monto en la punta y el porcentaje. Si hay más de 8 categorías, las más pequeñas se agrupan en "Otras".
- **Presupuesto del mes:** defines un tope mensual por categoría (y por moneda) y ves cuánto llevas. Estados: ✓ holgado, ⚠ cerca del límite (desde el 80%) y ✕ excedido. El monto del presupuesto es el mismo cada mes.
- **Ingresos y gastos** de los últimos 6 meses en columnas.
- **Patrimonio neto** al cierre de cada mes: cuentas + lo que te deben − tarjetas y deudas. Se va llenando con el tiempo: al principio solo verás desde tu primer dato hasta hoy.

Pasa el dedo o el cursor por un gráfico para ver el detalle, y cada gráfico tiene "Ver como tabla" con los mismos datos. Las transferencias, los pagos de tarjeta y los préstamos no cuentan como ingreso ni gasto. Los presupuestos se sincronizan como el resto de tus datos.

## Meta de ahorro (cajita)

Para seguir cuánto ahorras cada mes en tu cajita de Nu:

1. Crea una cuenta de tipo **Ahorro / cajita** (por ejemplo "Nubank cajita"). En **Resumen**, el botón *Definir meta de ahorro* te lleva a crearla si aún no existe.
2. Define la **meta mensual** y, si quieres, la **anual** (si la dejas vacía, será 12 veces la mensual; si solo pones la anual, la mensual es la anual entre 12).
3. Cuando metas plata a la cajita, usa **＋ Aportar** en la tarjeta de ahorro (abre una transferencia hacia la cajita) o registra una transferencia normal.

Cómo se cuenta:
- **Aporte del mes** = lo que entra a la cajita por transferencia, menos lo que sacas de ella (retiros y gastos pagados desde ella).
- Los **rendimientos** (intereses) los registras como *ingreso* en la cajita; se muestran aparte y no cuentan como aporte tuyo, pero sí suben el saldo.
- La tarjeta del Resumen muestra el avance del mes y del año. Para la meta anual te dice cuánto necesitas ahorrar **al mes, de aquí a diciembre**, para llegar (⚠ si es más que tu meta mensual, ✓ si vas bien).
- En **Reportes** hay un gráfico con los aportes de cada mes del año y la línea de la meta.

Si empiezas a ahorrar a mitad de año, pon una meta anual acorde a los meses que quedan; si no, la app te avisará con ⚠ que no alcanzas con tu meta mensual.

## Fase 4: inversiones

Pestaña **Inversiones** para acciones y ETF (VOO, VXUS, NVDA, META, NU…). **Ajustes** pasó al botón ⚙ del encabezado.

- **Operaciones:** compra, venta y dividendo (＋). La cantidad admite fracciones (`0,0153`). El total se calcula con cantidad × precio (+/− comisión); si tu bróker te da otro total exacto, escríbelo y se usa ese.
- **Lo que ya tienes:** regístralo como una compra con fecha aproximada y deja la cuenta en *No afecta ninguna cuenta*. Si eliges una cuenta (por ejemplo Hapi), la compra resta de su saldo y la venta o el dividendo suman.
- **Costo promedio:** al vender se retira del costo la parte proporcional; la diferencia es la *ganancia realizada*. La *ganancia sin vender* es valor actual − costo. Dividendos aparte.
- **Ojo con no contar doble:** el saldo de una cuenta de inversión (Hapi) debe ser solo el efectivo; las acciones se cuentan aquí. En el **Resumen** el neto en USD suma las inversiones a su valor actual. En el gráfico de patrimonio de Reportes se suman **a costo** (no hay precios históricos).
- **Precios:** a mano (toca la posición → *Precio actual*) o automáticos con una clave gratis de [Twelve Data](https://twelvedata.com) (Ajustes → Precios de inversiones). La clave se guarda solo en el dispositivo. El plan gratis permite 8 consultas por minuto; la app pide todos los símbolos en una sola y consulta al entrar a la pestaña (máx. cada 10 min) o con *Actualizar precios*. Si falla (sin clave, límite, sin conexión o el navegador bloquea la consulta) se avisa y queda el último precio. Sin precio, la posición se valora a costo.
- Los precios y operaciones se sincronizan cifrados como lo demás.

### Dólar, ganancia en pesos e inflación

Para saber si de verdad ganas, la app también calcula en pesos (solo posiciones en USD):

- **Dólar de cada compra:** al registrar una compra en USD, el campo *Dólar ese día (TRM)* se llena solo con la TRM oficial de esa fecha (datos abiertos de la Superfinanciera, sin clave). Puedes corregirla a mano. Si no se pudo traer, usa **Buscar TRM faltantes** en la pestaña para completar las compras que no la tienen.
- **Dólar de hoy:** se trae al entrar a Inversiones (o con *Actualizar precios*); toca la tarjeta *Dólar e inflación* para escribirlo a mano.
- **Ganancia en pesos** = valor de hoy en pesos − lo que pagaste en pesos (cada compra al dólar de su día). Así ves el efecto del dólar: puedes ganar en dólares y perder en pesos, o al revés.
- **Ganancia real:** descuenta la inflación. Defines **una tasa anual** (la del IPC que publica el DANE) y la app la aplica a cada compra por los días que lleva. Es una aproximación: no usa el IPC mes a mes. Si pones la inflación en 0, real = nominal.
- La *ganancia realizada* (ventas) sigue en dólares.
- Los lotes se reducen en proporción al vender, igual que el costo promedio.

## Metas de ahorro con nombre

Al crear o editar una meta puedes ponerle un nombre (ej. "Fondo de emergencia"); si lo dejas vacío se usa el de la cuenta.

## Eliminar cuentas y personalizar la vista

- **Eliminar cuenta:** toca la cuenta → **Eliminar cuenta**. Si tiene movimientos, la app te dice cuántos y los elimina junto con la cuenta (incluidas las transferencias que la tocan); no se puede deshacer. Las deudas, abonos y operaciones de inversión que usaban esa cuenta se conservan, pero sin cuenta asociada. Si solo quieres ocultarla, usa *Archivada*.
- **Ajustes → Vista** (se guarda en cada dispositivo, no se sincroniza): quitar las pestañas Movimientos, Inversiones, Deudas o Reportes; ocultar *Meta de ahorro* y *Vencimientos* del Resumen; y mostrar u ocultar el total de cada moneda. En el Resumen cada total tiene un botón *Ocultar* y, si hay uno oculto, aparece *Mostrar total en…*.
- Ocultar solo cambia lo que ves: los datos siguen ahí. Un total oculto sigue contando dentro de tus cuentas e inversiones.

## Fase 5: datos más livianos, papelera, versiones, temas y privacidad

### Datos comprimidos y limpieza del historial
- Cada sincronización guarda una versión del archivo cifrado en el repositorio de datos. Como lo cifrado no se puede comprimir, ahora la app **comprime antes de cifrar**: el archivo queda unas 6 veces más pequeño.
- El formato comprimido solo se usa cuando **todos los dispositivos que han escrito en los últimos 60 días** ya tienen esta versión (cada uno se registra al abrir la app). Abre la app con internet en el PC y en el celular y, desde ese momento, el archivo sube comprimido. Las versiones viejas del archivo se siguen leyendo.
- **Limpieza automática cada 30 días:** se conservan todas las versiones de los últimos 2 días y una por día hasta 90 días; las más viejas se borran del historial. GitHub tarda un tiempo en reflejar el espacio liberado. También puedes usar **Limpiar ahora** en Ajustes → *Papelera y versiones*, donde además ves el tamaño del repositorio.
- Si otro dispositivo sube cambios justo durante la limpieza, la limpieza se cancela sin tocar nada y se intenta después.
- Si tu token no tuviera permiso para reescribir el historial, la app sigue funcionando normal; solo no se limpia.

### Papelera
- Lo que eliminas (movimientos, cuentas, deudas, operaciones de inversión, metas) queda **30 días** en Ajustes → *Papelera*, de donde lo puedes **Recuperar**. Después se borra del todo.
- Lo que se eliminó junto se recupera junto: una cuenta vuelve con sus movimientos, y las deudas u operaciones que la usaban vuelven a quedar asociadas a ella. Una deuda vuelve con sus abonos.
- **Vaciar papelera** la borra de inmediato en todos tus dispositivos.

### Versiones anteriores
- Ajustes → *Versiones anteriores*: la lista de versiones guardadas, con fecha y hora. Al tocar una, la app la descarga, la descifra y te muestra cuántos movimientos, cuentas, deudas, operaciones y metas tenía, comparado con hoy.
- **Restaurar esta versión** deja tus datos exactamente como estaban, en todos tus dispositivos. Antes guarda lo de hoy como otra versión, así que puedes deshacerlo restaurando esa.
- No cambia la configuración de cada dispositivo (tema, vista, clave de precios).

### Tema, color y privacidad (Ajustes → Vista, por dispositivo)
- **Tema:** automático (según el sistema), claro, oscuro o **negro** (fondo negro puro, para pantallas OLED como la del celular).
- **Color:** verde, azul, morado, frambuesa, naranja o grafito. Todos tienen buen contraste en claro y en oscuro. Los gráficos mantienen sus colores.
- **Modo privacidad:** el botón del ojo, junto a Ajustes, cambia todos los montos por `•••••` (tampoco se ven en verde o rojo) hasta que lo vuelvas a tocar. Los porcentajes y las cantidades de acciones siguen visibles, y al abrir un formulario para editar sí ves el monto real. Puedes elegir que la app **abra siempre con los montos ocultos**.
- En celulares angostos el botón de sincronizar queda solo con el ícono ⟳.

## Fase 6: cuotas, búsqueda e importar extractos

### Compras a cuotas
- Al registrar un **gasto con una tarjeta de crédito** aparece **Cuotas** (1 a 48) y, si eliges más de una, el **interés mensual (%)** (vacío o 0 = sin interés). Debajo ves la cuota, la fecha de la primera y el total con intereses.
- La **deuda** de la tarjeta sube por el total el día de la compra (así funciona el cupo). Lo que cambia es **el pago de cada extracto**: cada cuota llega en un corte, empezando por el primer corte desde la compra (si compras el mismo día del corte, entra en ese).
- Con interés se usa **cuota fija** (sistema francés): el interés de cada mes es el saldo pendiente por la tasa. Cuando pasa cada corte, su interés aparece en Movimientos como gasto en **Intereses y comisiones** (categoría nueva), sube la deuda y cuenta en los reportes. Tocarlo abre la compra.
- En el **Resumen**, la sección **Compras a cuotas** muestra cada compra con su próxima cuota y lo que falta, y el total pendiente. Se puede plegar u ocultar en Ajustes → Vista.
- Es un cálculo aproximado: el banco puede redondear distinto o cobrar el primer interés por días. Si tu extracto no coincide, ajusta la tasa.

### Búsqueda y filtros (Movimientos)
- **Buscar** por nota, categoría, cuenta o monto (`12.500` o `12500`), sin importar tildes ni mayúsculas.
- **Filtros:** tipo, categoría (o *Sin categoría*), cuenta y periodo: un mes, todo, o entre dos fechas. Arriba ves cuántos resultados hay y sus totales.
- **Seleccionar varios:** marca movimientos y cámbiales la categoría de una vez, o elimínalos (quedan en la Papelera).

### Importar extractos (CSV o Excel)
1. Movimientos → **Importar extracto**. Elige la cuenta y el archivo (`.csv`, `.xlsx`, `.xls`) que descargaste de tu banco. Se lee solo en tu dispositivo.
2. **Columnas:** la app adivina cuál es la fecha, la descripción y el monto (una columna con signo, o columnas de cargos y abonos) y te muestra cómo va a leer las primeras filas. Corrige lo que haga falta. La próxima vez, con un archivo del mismo formato, usa lo mismo.
3. **Revisión:** cada fila con tipo y categoría. Lo que ya estaba registrado (mismo monto y tipo a ±2 días) y lo que parece un **pago o transferencia** entre tus cuentas quedan sin marcar, para no contarlo dos veces.
4. La categoría que eliges para un comercio se aplica a sus otras filas y se guarda como **regla** («uber trip» → Transporte) para las próximas importaciones. Las reglas se ven y se quitan en Ajustes.
5. Al terminar puedes **Deshacer la importación** (lo importado va a la Papelera) o verlo filtrado en Movimientos.

Los extractos en **PDF** no se pueden leer todavía. Excel se lee con [SheetJS](https://sheetjs.com) 0.18.5 (carpeta `vendor/`, licencia Apache 2.0), que se descarga solo la primera vez que importas un Excel. Importa solo archivos descargados de tu banco.

## Fase 7: comparar con un índice y rebalanceo

Dos secciones nuevas en **Inversiones**, plegables y que se pueden quitar en Ajustes → Vista → *Inversiones*. Solo usan tus posiciones en dólares.

### Comparar con un índice
- Responde: *¿me habría ido mejor poniendo cada compra en un índice?* Cada compra que hiciste se "repite" ese mismo día y por el mismo monto en el ETF del índice; cada venta saca el mismo monto. Así las dos opciones tienen exactamente la misma plata entrando y saliendo.
- Índices (por su ETF, porque el plan gratis trae ETF y no índices): **VOO** (S&P 500), **QQQ** (Nasdaq-100), **DIA** (Dow Jones), **VTI** (mercado total de EE. UU.), **VXUS** (fuera de EE. UU.), **IWM** (Russell 2000), o **＋ Otro** símbolo. Hasta 3 a la vez; por defecto VOO y QQQ. La elección se sincroniza.
- Ves una tabla (valor hoy, ganancia y %), una frase con la diferencia frente al primero ("Vas US$ X por encima de VOO") y la gráfica del valor semana a semana, con *Ver como tabla*.
- Tus dividendos cuentan como ganancia tuya; los del índice no se incluyen (precios de cierre sin dividendos), así que el índice queda un poco por debajo de lo real.
- Necesita la clave de Twelve Data. El historial se pide **una vez al día** y se guarda en el dispositivo: 1 crédito por símbolo (tus acciones + los índices), máximo 8 por consulta. Al agregar un índice solo se pide ese.

### Asignación objetivo y rebalanceo
- **Definir objetivos:** qué % quieres de cada ETF o acción (por ejemplo VOO 60 %, VXUS 20 %). Lo que no tenga objetivo va a **Otras** con el % que sobra. No puede sumar más de 100.
- Cada fila muestra una barra con lo que tienes hoy y una línea con el objetivo, y cuántos puntos (y dólares) te faltan o te sobran. ⚠ si te desvías 5 puntos o más.
- **¿Cuánto vas a invertir ahora?** Escribe el monto y la app sugiere en qué comprar **sin vender nada**: primero lo que más se aleja del objetivo. Tocar una sugerencia abre la compra con el símbolo puesto.

## Plan en pesos (trii y MGC)

Todo en **Inversiones**; cada sección se pliega y se puede quitar en Ajustes → Vista → *Inversiones*.

### Asignación y próxima compra
- Los objetivos se comparan con **todo tu portafolio en pesos**: lo de pesos (trii) más lo de dólares (Hapi) con la TRM de hoy. Al definirlos hay plantillas: *Principal* (ISAC 75 %, EIMI 15 %, IJPA 10 %), *65 % EE. UU.* (ISAC 100 %) y *75 % EE. UU.* (ISAC 70 %, CSPX 30 %).
- **Próxima compra:** escribes cuánto tienes (o se toma lo ahorrado en la cuenta que elijas) y la app dice qué ETF toca (el que más pesos le faltan para su objetivo), cuántas **unidades enteras** alcanzan pagando la comisión, el total y lo que sobra para la siguiente. Avisa si la compra es pequeña (por defecto, menos de $1.200.000). Tocar la sugerencia abre la compra ya llena.
- **Ahorro y comisión:** la cuenta donde ahorras para comprar (con barra de cuánto llevas y en cuántas semanas llegas, según tu meta de ahorro de esa cuenta o el aporte de la proyección) y la tarifa de tu plataforma. Por defecto la de trii a dic. 2026: $14.875 por operación hasta $5.000.000 y 0,2975 % encima.
- **Revisar prima:** precio en trii frente al valor del fondo (NAV en USD de ishares.com × TRM). Avisa si estás pagando más de 1 % de más.
- **Comisiones del año:** cuánto pagaste en comisiones y qué % fue de lo comprado.
- Si un ETF que toca comprar todavía no tiene precio, puedes escribirlo ahí mismo.

### Precios estimados de los ETF del MGC
- El plan gratis de Twelve Data no trae la bolsa de Londres, así que el precio en pesos se **estima**: tu último precio conocido (el que escribiste o el de tu última compra) movido como su ETF de EE. UU. del mismo índice (ISAC → ACWI, EIMI → IEMG, IJPA → EWJ, CSPX → IVV) y como el dólar (TRM de ese día y de hoy).
- Se actualiza con *Actualizar precios* (1 crédito por índice, una vez al día) y se marca con ≈. Es una aproximación: escribe el precio real de trii cuando quieras y desde ahí sigue estimando.

### Exposición por región
- Cuánto de todo lo que tienes está en EE. UU., otros desarrollados y emergentes, y si estás dentro de tu rango (por defecto 40–60 % en EE. UU.).
- Repartos aproximados: ISAC 64,5 / 24,5 / 11 (iShares, 16 dic 2026), EIMI emergentes, IJPA desarrollados, CSPX y VOO EE. UU., VXUS 73 / 27, NU emergentes y las acciones de EE. UU. en EE. UU. Lo demás queda *sin clasificar*; todo se edita en *Editar regiones y rango*.

### Para la declaración de renta
- Por año gravable y por símbolo: lo que tenías al 31 de diciembre, el **costo fiscal en pesos** (lo de dólares con la TRM de cada compra), compras, ventas, ganancia realizada, dividendos y el trato: en pesos se toma como MGC (venta en principio exenta, art. 36-1, según EY) y en dólares como exterior (ganancia ocasional o renta).
- Total del costo fiscal, valor al 31 de diciembre (el cierre que guardas en *Tu año frente a la historia*), comisiones del año y aviso de **activos en el exterior** frente a 2.000 UVT (UVT 2026 $52.374; 2027 $55.673 del proyecto de la DIAN).
- Es una guía para llevarle a tu contador, no asesoría tributaria.

## Simulador

Dos secciones en **Inversiones**, plegables y que se pueden quitar en Ajustes → Vista → *Inversiones*.

### Tu año frente a la historia
- Eliges el **año** y el **portafolio objetivo**: Principal (ISAC 75 %, EIMI 15 %, IJPA 10 %; 48 % EE. UU.), 65 % EE. UU. (solo ISAC), 75 % EE. UU. (ISAC 70 %, CSPX 30 %) o 100 % S&P 500 (CSPX).
- **Datos del año:** valor de todas tus inversiones en pesos al 1 de enero y en la fecha de corte, con la TRM de cada fecha. En el año en curso, si no escribes el valor de corte se usa el de hoy (posiciones en pesos + las de dólares con la TRM de hoy). El cierre que guardas pasa a ser el 1 de enero del año siguiente.
- Las **compras y ventas** salen solas de tus operaciones del año. Las de dólares usan su TRM; las de pesos, una TRM estimada entre la de enero y la de corte.
- Calcula tu rendimiento del periodo (Dietz modificado: cada aporte cuenta solo por el tiempo que estuvo invertido) en pesos y en dólares, y el **efecto del dólar** como la diferencia.
- Lo compara con cada año histórico en el mismo periodo: «le ganaste a 6 de 10 años», una barra con los años y tu punto, y la tabla **Si este año hubiera sido como…** (lo que tendrías con tus mismas compras en las mismas fechas).
- **Rendimientos históricos:** rendimiento total anual en dólares (NAV) de ISAC, EIMI, IJPA y CSPX que publica iShares, 2016–2025, consultados el 17 dic 2026. 2026 aparece como parcial y no entra en las cuentas. Cada enero agregas el año que terminó (o corriges uno); se sincroniza.

### Proyección con aportes
- **Supuestos:** valor inicial (vacío = lo que tienes hoy), año de inicio, años a proyectar (hasta 50) y hasta tres etapas de aporte mensual (por defecto $300.000 desde 2027, $600.000 desde 2028 y $1.250.000 desde 2029).
- Simula 3.000 futuros: cada año toma al azar el rendimiento de uno de los años históricos del portafolio elegido; los aportes del año entran a mitad de año. Muestra el escenario pesimista (10 % peor), medio y optimista (10 % mejor) y lo aportado, con gráfica y tabla.
- En pesos de hoy, sin inflación, sin cambios del dólar ni comisiones. Con diez años de historia es una guía, no una predicción.

## Pruebas

- `node test-sync.mjs` (Node 18+): dos dispositivos y un GitHub falso (cifrado, contraseña incorrecta, ediciones, borrados, conflictos, respaldo, compresión y limpieza del historial).
- `node test-invest.mjs`: posiciones, costo promedio, fracciones, ventas sin respaldo, patrimonio y lectura de respuestas de precios.
- `node test-import.mjs`: CSV y Excel (separadores, codificación), fechas, montos con signo, columnas, reglas y duplicados.
- `node test-portfolio.mjs`: comparación con índices (mismas compras y ventas), historial, asignación, sugerencia de compra e historial de precios.
- `node test-lse.mjs`: respuesta de Alpha Vantage (cotización, símbolo vacío, límite, clave mala), consulta solo de ETF de Londres y precio en pesos con control de datos raros.
- `node test-plan.mjs`: comisión y unidades enteras, valoración en pesos, próxima compra, exposición, comisiones por año, precio estimado, prima y datos para la renta.
- `node test-simulador.mjs`: históricos y variantes, rendimiento del periodo, compras del año en pesos y dólares, comparación con cada año y proyección.
- `node test-ledger.mjs`: lectura de montos (`12.500`, `1,234.56`…), saldos, totales del mes, filtros, resumen, papelera, restaurar versiones, cuotas y búsqueda.
