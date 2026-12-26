# Estudio de reels animados

Qué reels puede crear Claude Code con las 15 skills instaladas en `.claude/skills/`, y cuáles sirven para Maldonado Oportunidades. Salen verticales (1080x1920, 30 fps), hechos con código, sin filmar ni usar un editor.

![Muestras](muestras.jpg)

## Cómo crear uno

En Claude Code, dentro de este proyecto, escribí el estilo y la idea:

```
/map-route de casa a tu nuevo trabajo, 2,8 km, 9 minutos, en español
```

O editá un archivo de esta carpeta y volvé a generarlo:

```bash
python3 .claude/skills/map-route/build.py reels/empleo-ruta.map.json
```

La primera vez en cada computadora hay que preparar el motor (macOS o Linux, con ffmpeg, Node 18+ y Python 3.9+):

```bash
bash .claude/kit/setup.sh
```

Cada render deja el `.mp4` y una hoja `.sheet.jpg` con la zona que Instagram no tapa marcada en rojo. Los videos no se guardan en git: se regeneran desde los `.json`.

## Reels ya armados para el sitio

| Archivo | Estilo | Sección | Qué cuenta |
|---|---|---|---|
| `empleo-ruta.map.json` | `/map-route` | Empleo | La ruta hasta "Tu nuevo trabajo" |
| `empleo-cocinero.sims.json` | `/sims` | Empleo | La cocina se prende fuego: "Se busca cocinero" |
| `alquiler-hogar.minecraft.json` | `/minecraft` | Alquileres | Una casa se arma "bloque a bloque": "hogar." |
| `alquiler-mision.ps2.json` | `/ps2` | Alquileres | Persecución y "MISIÓN CUMPLIDA: consiguió alquiler" |
| `alquiler-lava.roblox.json` | `/roblox` | Alquileres | "el alquiler se VENCE" con el piso de lava |
| `alquiler-espera.lowpoly.json` | `/low-poly` | Alquileres | Un perro espera en la estación "MALDONADO" |
| `sitio-secciones.breakdown.json` | `/breakdown` | Todo el sitio | Un celular se abre en 6 capas, una por sección |
| `aviso-crece.dankoe.json` | `/dan-koe` | Anunciantes | "un aviso." se ramifica en "muchas oportunidades." |
| `busqueda-pasos.minimal.json` | `/minimalistic-graphics` | Empleo | "cada búsqueda es un paso." |

La distancia y los minutos del mapa son de ejemplo, y las calles son inventadas: poné los datos del aviso real.

## Los 15 estilos, evaluados

"Rápido" es cambiar textos en un `.json`. "Escena nueva" es pedirle a Claude que programe otra escena, con varias rondas de ajuste.

| Estilo | Sirve para | Con solo cambiar textos | Prioridad |
|---|---|---|---|
| `/map-route` | Empleos, alquileres y eventos con ubicación | Sí | Alta |
| `/breakdown` | Presentar el sitio o los planes | Sí, siempre es un celular con 6 etiquetas | Alta |
| `/minecraft` | Alquileres | Sí, siempre es la misma casa | Alta |
| `/sims` | Empleos con humor | Sí, siempre es la cocina | Alta |
| `/graph` | Visitas o avisos publicados | Sí, con tus números reales | Alta cuando tengas datos |
| `/ps2` | Humor, alcance | Sí, siempre es la persecución | Media |
| `/roblox` | Público joven, urgencia | Sí, siempre es el aula | Media |
| `/dan-koe` | Mensajes a anunciantes | Sí | Media |
| `/minimalistic-graphics` | Mensajes de ánimo a quien busca trabajo | Sí | Media |
| `/low-poly` | Historias cortas | Sí, siempre es la estación con el perro | Media |
| `/stick-figure` | Explicar cómo publicar un aviso (30 a 45 s) | No: guion, voz y escenas nuevas | Media |
| `/zach-3d-films` (o `/zach-d-films`) | Explicadores 3D de unos 30 s | No: guion, voz y escenas nuevas | Baja |
| `/vox` | Noticias explicadas con mapa | No: de fábrica cuenta por qué los aviones evitan el Tíbet | Baja |
| `/kurzgesagt` | Ciencia y espacio | No: de fábrica muestra planetas | Baja |
| `/anthropic` | Video de marca, cinematográfico | Sí, pero necesita placa gráfica | Baja |

## Límites que encontré

- **Sin sonido.** Todos los reels rápidos salen mudos. Agregá el audio en Instagram o TikTok al publicar.
- **Sin cierre de marca.** Solo `/breakdown` muestra el nombre del sitio. En los demás ponelo en el texto de la publicación o como cierre al editar.
- **La voz es en inglés.** `/stick-figure` y `/zach-3d-films` traen una voz y un sincronizador de subtítulos solo para inglés. En español hace falta grabar tu voz y otra herramienta para los tiempos de las palabras.
- **`/anthropic` es pesado.** En la nube, sin placa gráfica, no llegó a generar dos fotos en 100 segundos. Hacelo en una computadora con placa gráfica.
- **Cartel de `/low-poly`:** 9 letras como máximo en las estaciones de los costados, sin tildes.

## Plan sugerido: tres por semana

| Semana | Lunes: empleo | Miércoles: alquileres | Viernes: sitio o anunciantes |
|---|---|---|---|
| 1 | Ruta al trabajo | Casa bloque a bloque | Celular con las 6 secciones |
| 2 | Se busca cocinero | Misión cumplida | Un aviso, muchas oportunidades |
| 3 | Cada búsqueda es un paso | El alquiler se vence | Ruta a un evento real |
| 4 | Ruta con otro empleo real | Buscando alquiler desde diciembre | Gráfico con tus visitas reales |

Repetí en el mes siguiente los dos formatos con más compartidos y guardados, y cambiá los otros.
