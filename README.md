# 🕵️ Bot Impostor para Discord

Todos los que estén en tu canal de voz reciben por mensaje privado la **misma palabra secreta**… menos el **impostor**.
Dan pistas, votan con botones y, si atrapan al impostor, este tiene una última oportunidad de adivinar la palabra.

---

## 1. Crear el bot en Discord (solo la primera vez, ~3 minutos)

1. Entra a **https://discord.com/developers/applications** e inicia sesión con tu cuenta de Discord.
2. Pulsa **New Application**, ponle de nombre `Impostor`, acepta los términos y pulsa **Create**.
3. En el menú de la izquierda entra a **Bot**:
   - Pulsa **Reset Token** → **Yes, do it!** → **Copy**. (Ese token es la contraseña del bot: no lo compartas con nadie).
   - No hace falta activar ningún "Privileged Gateway Intent".
4. Abre el archivo **`.env`** de esta carpeta y pega el token después del `=`:
   ```
   DISCORD_TOKEN=pega_aqui_tu_token
   ```
   Guarda el archivo.

## 2. Encender el bot

En una terminal dentro de `C:\Impostor`:

```powershell
npm start
```

La primera vez verás un **enlace para invitar el bot**: ábrelo, elige tu servidor y pulsa **Autorizar**.
Cuando en la consola aparezca `/impostor listo en "Tu servidor"`, ya se puede jugar.

> El bot solo está en línea mientras esa terminal esté abierta. Para apagarlo: `Ctrl + C`.

## 3. Jugar

1. Entren todos al **canal de voz**.
2. Alguien escribe en un canal de texto **`/impostor iniciar`** (esa persona será el anfitrión).
3. Cada uno revisa su **mensaje privado** del bot.
4. El anfitrión pulsa **🎤 Empezar turnos**: el bot anuncia a quién le toca (casi siempre empieza un inocente; el impostor solo a veces).
   Cada uno dice **una palabra** relacionada con la secreta y pulsa **🎤 Siguiente turno**.
5. El anfitrión pulsa **🗳️ Abrir votación** y todos votan con los botones (voto secreto, 90 s).
6. Si expulsan al impostor, este pulsa **🎯 Adivinar la palabra** (45 s).
7. Al final: **🔁 Otra ronda**, **🏆 Marcador** o **🏁 Terminar**.

### Comandos

| Comando | Qué hace |
|---|---|
| `/impostor iniciar [impostores] [categoria] [pista]` | Empieza una partida con la gente de tu canal de voz |
| `/impostor terminar` | Cancela la partida y revela la palabra |
| `/impostor puntos` | Marcador del servidor |
| `/impostor reglas` | Explica cómo se juega |
| `/impostor categorias` | Lista las categorías |
| `/impostor reiniciar-puntos` | Pone el marcador en cero (solo administradores) |

### Reglas de victoria y puntos

| Qué pasa | Gana | Puntos |
|---|---|---|
| Expulsan al impostor y **no** adivina la palabra | Inocentes | +1 a cada inocente |
| Expulsan al impostor pero **adivina** la palabra | Impostor | +2 al impostor |
| Expulsan a un inocente, empate dos veces o nadie vota | Impostor | +3 al impostor |

- Empate en la votación → se vota de nuevo solo entre los empatados.
- Con varios impostores, hay que atraparlos a todos (cada uno puede intentar adivinar).
- Si alguien tiene los mensajes privados cerrados, puede pulsar **📩 Ver mi palabra** (solo la ve esa persona).

## Personalizar

- **Palabras:** edita `src/palabras.json` (puedes agregar categorías nuevas; máximo 25).
- **Tiempos:** en `.env` puedes agregar `SEGUNDOS_VOTACION=120` o `SEGUNDOS_ADIVINANZA=60`.
- **Quién empieza:** `PORCENTAJE_IMPOSTOR_PRIMERO=10` es la probabilidad de que el primer turno sea de un impostor (por defecto 10; `0` = nunca).
- El marcador se guarda en `data/puntos.json`.

## Pruebas

```powershell
npm test
```

## Colaborar

1. Clona el repo y ejecuta `npm install`.
2. Crea **tu propio bot de prueba** (paso 1) y pega su token en tu `.env`. El `.env` nunca se sube al repo: cada persona usa el suyo.
3. Haz tus cambios en una rama, corre `npm test` y abre un Pull Request.

Dónde está cada cosa:

- `src/juego.js`: reglas del juego, sin nada de Discord.
- `src/controlador.js`: comandos y botones.
- `src/ui.js`: los mensajes que muestra el bot.
- `src/palabras.json`: las palabras.
