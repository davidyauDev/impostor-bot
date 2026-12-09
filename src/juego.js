// Lógica pura del juego del Impostor (no sabe nada de Discord, así se puede probar fácil).

const PALABRAS = require('./palabras.json');

const MIN_JUGADORES = 3;
const MAX_JUGADORES = 20; // límite de botones de votación de Discord (4 filas de 5)

const PUNTOS = {
  inocentes: 1, // cada inocente cuando descubren a todos los impostores
  impostorGana: 3, // cada impostor si no lo descubren (expulsan a un inocente, empate, nadie vota)
  impostorAdivina: 2, // cada impostor si descubren a uno pero adivina la palabra
};

// Probabilidad de que empiece hablando un impostor (baja: sin pistas previas lo tiene muy difícil).
const PROB_IMPOSTOR_PRIMERO = 0.1;

class ErrorJuego extends Error {}

function categorias() {
  return Object.keys(PALABRAS);
}

function mezclar(lista, rand = Math.random) {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function maxImpostores(numJugadores) {
  return Math.max(1, Math.floor((numJugadores - 1) / 2));
}

/** Elige una palabra que no se haya usado hace poco en este servidor. */
function elegirPalabra(categoria, usadas = new Set(), rand = Math.random) {
  const cats = categoria ? [categoria] : categorias();
  const opciones = cats.flatMap((c) => PALABRAS[c].map((palabra) => ({ categoria: c, palabra })));
  let libres = opciones.filter((o) => !usadas.has(o.palabra));
  if (libres.length === 0) {
    for (const o of opciones) usadas.delete(o.palabra);
    libres = opciones;
  }
  const elegida = libres[Math.floor(rand() * libres.length)];
  usadas.add(elegida.palabra);
  return elegida;
}

/** Minúsculas, sin tildes ni signos, espacios simples. */
function normalizar(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function quitarArticulo(texto) {
  return texto.replace(/^(el|la|los|las|un|una|unos|unas) /, '');
}

function distancia(a, b) {
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const arriba = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, diagonal + (a[i - 1] === b[j - 1] ? 0 : 1));
      diagonal = arriba;
    }
  }
  return fila[b.length];
}

/** ¿El intento del impostor cuenta como acierto? Ignora tildes, mayúsculas, artículos y 1 error de tipeo en palabras largas. */
function esAcierto(intento, palabra) {
  const a = quitarArticulo(normalizar(intento));
  const b = quitarArticulo(normalizar(palabra));
  if (!a) return false;
  if (a === b) return true;
  const tolerancia = b.length >= 5 ? 1 : 0;
  return distancia(a, b) <= tolerancia;
}

let contadorIds = 0;
function crearId() {
  contadorIds = (contadorIds + 1) % 1296;
  return Date.now().toString(36) + contadorIds.toString(36);
}

class Partida {
  /**
   * @param {object} p
   * @param {{id: string, nombre: string}[]} p.jugadores
   * @param {string} p.anfitrionId
   * @param {number} [p.impostores]
   * @param {string|null} [p.categoria] null = al azar
   * @param {boolean} [p.pista] si el impostor recibe la categoría
   * @param {Set<string>} [p.usadas] palabras usadas recientemente (se comparte entre rondas)
   * @param {number} [p.probImpostorPrimero] de 0 a 1: probabilidad de que el primer turno sea de un impostor
   * @param {() => number} [p.rand]
   */
  constructor({
    jugadores,
    anfitrionId,
    impostores = 1,
    categoria = null,
    pista = false,
    usadas = new Set(),
    probImpostorPrimero = PROB_IMPOSTOR_PRIMERO,
    rand = Math.random,
  }) {
    const n = jugadores.length;
    if (n < MIN_JUGADORES) {
      throw new ErrorJuego(`Se necesitan al menos ${MIN_JUGADORES} personas en el canal de voz (ahora hay ${n}).`);
    }
    if (n > MAX_JUGADORES) {
      throw new ErrorJuego(`Como máximo pueden jugar ${MAX_JUGADORES} personas (en el canal hay ${n}).`);
    }
    const max = maxImpostores(n);
    if (!Number.isInteger(impostores) || impostores < 1 || impostores > max) {
      throw new ErrorJuego(`Con ${n} jugadores puede haber como máximo ${max} impostor${max === 1 ? '' : 'es'}.`);
    }
    if (categoria && !PALABRAS[categoria]) {
      throw new ErrorJuego(`No existe la categoría "${categoria}".`);
    }

    this.id = crearId();
    this.rand = rand;
    this.probImpostorPrimero = probImpostorPrimero;
    this.anfitrionId = anfitrionId;
    this.jugadores = new Map(jugadores.map((j) => [j.id, j.nombre]));
    this.opciones = { impostores, categoria, pista };

    const elegida = elegirPalabra(categoria, usadas, rand);
    this.palabra = elegida.palabra;
    this.categoria = elegida.categoria;

    this.impostores = new Set(mezclar([...this.jugadores.keys()], rand).slice(0, impostores));
    this.vivos = new Set(this.jugadores.keys());
    this.expulsados = [];

    this.fase = 'pistas'; // pistas → votacion → (adivinanza) → terminada
    this.candidatos = [];
    this.votos = new Map(); // votante → votado
    this.desempate = false;
    this.adivinador = null;
    this.ultimoIntento = null;
    this.resultado = null;
    this.nuevoOrden();
  }

  esImpostor(id) {
    return this.impostores.has(id);
  }

  impostoresRestantes() {
    return [...this.impostores].filter((id) => this.vivos.has(id));
  }

  /** Orden para dar pistas entre los que siguen en juego. Casi siempre empieza un inocente; un impostor solo con probImpostorPrimero. */
  nuevoOrden() {
    const orden = mezclar([...this.vivos], this.rand);
    const empiezaImpostor = this.rand() < this.probImpostorPrimero;
    const primero = orden.findIndex((id) => this.impostores.has(id) === empiezaImpostor);
    this.orden = primero > 0 ? [...orden.slice(primero), ...orden.slice(0, primero)] : orden;
    this.turno = -1; // -1 = todavía no empezaron · orden.length = ya hablaron todos
    this.vuelta = 1;
    return this.orden;
  }

  /** Quién está hablando ahora (null si no empezaron o ya hablaron todos). */
  turnoActual() {
    return this.turno >= 0 && this.turno < this.orden.length ? this.orden[this.turno] : null;
  }

  /** Pasa al siguiente en el orden. Después del último devuelve fin; si se vuelve a pulsar, empieza otra vuelta. */
  siguienteTurno() {
    if (this.fase !== 'pistas') throw new ErrorJuego('Ahora no es momento de dar pistas.');
    if (this.turno >= this.orden.length) {
      this.turno = 0;
      this.vuelta += 1;
    } else {
      this.turno += 1;
    }
    const fin = this.turno >= this.orden.length;
    return {
      fin,
      id: fin ? null : this.orden[this.turno],
      siguienteId: this.orden[this.turno + 1] ?? null,
      numero: this.turno + 1,
      total: this.orden.length,
      vuelta: this.vuelta,
    };
  }

  /** Qué le toca a un jugador (para el mensaje privado o el botón "Ver mi palabra"). */
  rol(id) {
    if (!this.jugadores.has(id)) return null;
    return {
      impostor: this.impostores.has(id),
      palabra: this.impostores.has(id) ? null : this.palabra,
      categoria: this.categoria,
    };
  }

  iniciarVotacion(candidatos = [...this.vivos], esDesempate = false) {
    if (this.fase !== 'pistas' && !(esDesempate && this.fase === 'votacion')) {
      throw new ErrorJuego('Ahora no se puede abrir una votación.');
    }
    this.fase = 'votacion';
    this.candidatos = [...candidatos];
    this.votos = new Map();
    this.desempate = esDesempate;
  }

  votar(votanteId, votadoId) {
    if (this.fase !== 'votacion') throw new ErrorJuego('La votación no está abierta.');
    if (!this.jugadores.has(votanteId)) throw new ErrorJuego('No estás jugando en esta ronda.');
    if (!this.vivos.has(votanteId)) throw new ErrorJuego('Fuiste expulsado, ya no puedes votar.');
    if (!this.candidatos.includes(votadoId)) throw new ErrorJuego('Esa persona no está en la votación.');
    if (votanteId === votadoId) throw new ErrorJuego('No puedes votarte a ti mismo. 😅');
    const cambio = this.votos.has(votanteId);
    this.votos.set(votanteId, votadoId);
    return { cambio, todosVotaron: this.votos.size >= this.vivos.size };
  }

  /** Votos por candidato, de mayor a menor. */
  conteo() {
    const cuenta = new Map(this.candidatos.map((id) => [id, 0]));
    for (const votado of this.votos.values()) cuenta.set(votado, (cuenta.get(votado) ?? 0) + 1);
    return [...cuenta.entries()].map(([id, votos]) => ({ id, votos })).sort((a, b) => b.votos - a.votos);
  }

  /**
   * Cierra la votación y aplica el resultado.
   * Devuelve { tipo: 'empate' | 'impostor' | 'fin', conteo, empatados?, id? }
   *  - empate: se abrió un desempate entre los empatados
   *  - impostor: expulsaron a un impostor, ahora tiene que adivinar
   *  - fin: la ronda terminó (mira this.resultado)
   */
  cerrarVotacion() {
    if (this.fase !== 'votacion') throw new ErrorJuego('No hay una votación abierta.');
    const conteo = this.conteo();
    const max = conteo[0]?.votos ?? 0;

    if (max === 0) {
      this._finalizar('impostores', 'sin_votos');
      return { tipo: 'fin', conteo };
    }

    const empatados = conteo.filter((c) => c.votos === max).map((c) => c.id);
    if (empatados.length > 1) {
      if (!this.desempate) {
        this.iniciarVotacion(empatados, true);
        return { tipo: 'empate', conteo, empatados };
      }
      this._finalizar('impostores', 'empate', { empatados });
      return { tipo: 'fin', conteo, empatados };
    }

    const id = empatados[0];
    this.vivos.delete(id);
    this.expulsados.push(id);
    this.candidatos = [];
    this.desempate = false;

    if (this.impostores.has(id)) {
      this.fase = 'adivinanza';
      this.adivinador = id;
      return { tipo: 'impostor', conteo, id };
    }
    this._finalizar('impostores', 'inocente_expulsado', { expulsadoId: id });
    return { tipo: 'fin', conteo, id };
  }

  /** El impostor descubierto intenta adivinar. intento = null si se le acabó el tiempo. */
  adivinar(id, intento) {
    if (this.fase !== 'adivinanza') throw new ErrorJuego('Ya no es momento de adivinar.');
    if (id !== this.adivinador) throw new ErrorJuego('Solo el impostor descubierto puede adivinar la palabra.');
    const acierto = intento != null && esAcierto(intento, this.palabra);
    this.ultimoIntento = { id, intento, acierto };
    this.adivinador = null;

    if (acierto) {
      this._finalizar('impostores', 'adivino', { adivinoId: id });
      return { acierto, fin: true };
    }
    const quedan = this.impostoresRestantes().length;
    if (quedan === 0) {
      this._finalizar('inocentes', 'descubiertos');
      return { acierto, fin: true };
    }
    this.fase = 'pistas';
    this.nuevoOrden();
    return { acierto, fin: false, quedan };
  }

  /** El anfitrión revela sin votar (nadie suma puntos). */
  revelar() {
    if (this.fase === 'terminada') throw new ErrorJuego('Esta ronda ya terminó.');
    this._finalizar(null, 'revelada');
  }

  cancelar() {
    if (this.fase === 'terminada') return;
    this._finalizar(null, 'cancelada');
  }

  _finalizar(ganador, motivo, extra = {}) {
    const puntos = new Map();
    if (ganador === 'inocentes') {
      for (const id of this.jugadores.keys()) if (!this.impostores.has(id)) puntos.set(id, PUNTOS.inocentes);
    } else if (ganador === 'impostores') {
      const p = motivo === 'adivino' ? PUNTOS.impostorAdivina : PUNTOS.impostorGana;
      for (const id of this.impostores) puntos.set(id, p);
    }
    this.fase = 'terminada';
    this.candidatos = [];
    this.votos = new Map();
    this.adivinador = null;
    this.resultado = { ganador, motivo, puntos, ...extra };
  }
}

module.exports = {
  Partida,
  ErrorJuego,
  PALABRAS,
  PUNTOS,
  PROB_IMPOSTOR_PRIMERO,
  MIN_JUGADORES,
  MAX_JUGADORES,
  categorias,
  elegirPalabra,
  esAcierto,
  maxImpostores,
  mezclar,
  normalizar,
};
