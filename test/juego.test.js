const test = require('node:test');
const assert = require('node:assert/strict');
const { Partida, ErrorJuego, esAcierto, elegirPalabra, maxImpostores, PALABRAS, PUNTOS, PROB_IMPOSTOR_PRIMERO } = require('../src/juego');

const jugadores = (n) => Array.from({ length: n }, (_, k) => ({ id: `u${k + 1}`, nombre: `Jugador ${k + 1}` }));
const nueva = (n = 4, extra = {}) => new Partida({ jugadores: jugadores(n), anfitrionId: 'u1', ...extra });
const inocentes = (p) => [...p.jugadores.keys()].filter((id) => !p.esImpostor(id));

test('pide mínimo 3 jugadores y limita los impostores', () => {
  assert.throws(() => nueva(2), ErrorJuego);
  assert.throws(() => nueva(4, { impostores: 2 }), /máximo 1 impostor/);
  assert.doesNotThrow(() => nueva(5, { impostores: 2 }));
  assert.throws(() => nueva(21), ErrorJuego);
  assert.equal(maxImpostores(3), 1);
  assert.equal(maxImpostores(7), 3);
});

test('reparte la cantidad correcta de impostores y el orden incluye a todos', () => {
  for (let k = 0; k < 200; k++) {
    const p = nueva(6, { impostores: 2 });
    assert.equal(p.impostores.size, 2);
    assert.deepEqual([...p.orden].sort(), [...p.jugadores.keys()].sort());
    assert.ok(PALABRAS[p.categoria].includes(p.palabra));
  }
});

test('el impostor empieza hablando solo de vez en cuando (~10 %)', () => {
  assert.equal(PROB_IMPOSTOR_PRIMERO, 0.1);
  const veces = 3000;
  let empiezaImpostor = 0;
  for (let k = 0; k < veces; k++) {
    const p = nueva(5);
    if (p.esImpostor(p.orden[0])) empiezaImpostor++;
  }
  const porcentaje = (empiezaImpostor / veces) * 100;
  assert.ok(porcentaje > 6 && porcentaje < 14, `empezó el impostor un ${porcentaje.toFixed(1)} % de las veces`);

  // Configurable: 0 = nunca empieza un impostor, 1 = siempre
  for (let k = 0; k < 100; k++) {
    const nunca = nueva(6, { impostores: 2, probImpostorPrimero: 0 });
    assert.equal(nunca.esImpostor(nunca.orden[0]), false);
    const siempre = nueva(6, { impostores: 2, probImpostorPrimero: 1 });
    assert.equal(siempre.esImpostor(siempre.orden[0]), true);
  }
});

test('el rol del impostor no incluye la palabra', () => {
  const p = nueva();
  const imp = [...p.impostores][0];
  assert.equal(p.rol(imp).palabra, null);
  assert.equal(p.rol(inocentes(p)[0]).palabra, p.palabra);
  assert.equal(p.rol('desconocido'), null);
});

test('respeta la categoría elegida y no repite palabras hasta agotarlas', () => {
  const usadas = new Set();
  const vistas = new Set();
  const total = PALABRAS.Animales.length;
  for (let k = 0; k < total; k++) vistas.add(elegirPalabra('Animales', usadas).palabra);
  assert.equal(vistas.size, total);
  const otra = elegirPalabra('Animales', usadas); // se reinicia sin romperse
  assert.ok(PALABRAS.Animales.includes(otra.palabra));
});

test('esAcierto ignora mayúsculas, tildes, artículos y un error de tipeo', () => {
  assert.ok(esAcierto('playa', 'Playa'));
  assert.ok(esAcierto('  LA PLAYA ', 'Playa'));
  assert.ok(esAcierto('playas', 'Playa'));
  assert.ok(esAcierto('plaia', 'Playa'));
  assert.ok(esAcierto('arbol', 'Árbol'));
  assert.ok(esAcierto('aguila', 'Águila'));
  assert.ok(esAcierto('cepillo de dientes', 'Cepillo de dientes'));
  assert.ok(!esAcierto('mar', 'Playa'));
  assert.ok(!esAcierto('', 'Playa'));
  assert.ok(!esAcierto('pon', 'Pan')); // palabras cortas: sin tolerancia
});

test('expulsar al impostor y que falle → ganan los inocentes (+1 c/u)', () => {
  const p = nueva(4);
  const imp = [...p.impostores][0];
  const [a, b, c] = inocentes(p);
  p.iniciarVotacion();
  p.votar(a, imp);
  p.votar(b, imp);
  const { todosVotaron: aun } = p.votar(c, imp);
  assert.equal(aun, false);
  assert.equal(p.votar(imp, a).todosVotaron, true);

  const res = p.cerrarVotacion();
  assert.equal(res.tipo, 'impostor');
  assert.equal(res.id, imp);
  assert.equal(p.fase, 'adivinanza');
  assert.throws(() => p.adivinar(a, 'x'), /Solo el impostor/);

  const r = p.adivinar(imp, 'palabra-que-no-es');
  assert.deepEqual(r, { acierto: false, fin: true });
  assert.equal(p.resultado.ganador, 'inocentes');
  assert.deepEqual([...p.resultado.puntos.entries()].sort(), [a, b, c].map((id) => [id, PUNTOS.inocentes]).sort());
});

test('el impostor descubierto que adivina gana +2', () => {
  const p = nueva(3);
  const imp = [...p.impostores][0];
  const [a, b] = inocentes(p);
  p.iniciarVotacion();
  p.votar(a, imp);
  p.votar(b, imp);
  p.cerrarVotacion();
  p.adivinar(imp, p.palabra.toLowerCase());
  assert.equal(p.resultado.ganador, 'impostores');
  assert.equal(p.resultado.motivo, 'adivino');
  assert.deepEqual([...p.resultado.puntos.entries()], [[imp, PUNTOS.impostorAdivina]]);
});

test('expulsar a un inocente → gana el impostor (+3)', () => {
  const p = nueva(4);
  const imp = [...p.impostores][0];
  const [a, b, c] = inocentes(p);
  p.iniciarVotacion();
  p.votar(imp, a);
  p.votar(b, a);
  p.votar(c, a);
  const res = p.cerrarVotacion();
  assert.equal(res.tipo, 'fin');
  assert.equal(p.resultado.ganador, 'impostores');
  assert.equal(p.resultado.motivo, 'inocente_expulsado');
  assert.deepEqual([...p.resultado.puntos.entries()], [[imp, PUNTOS.impostorGana]]);
});

test('empate → desempate entre los empatados → empate otra vez gana el impostor', () => {
  const p = nueva(4);
  const imp = [...p.impostores][0];
  const [a, b, c] = inocentes(p);
  p.iniciarVotacion();
  p.votar(a, b);
  p.votar(b, a);
  const r1 = p.cerrarVotacion();
  assert.equal(r1.tipo, 'empate');
  assert.deepEqual(new Set(r1.empatados), new Set([a, b]));
  assert.equal(p.fase, 'votacion');
  assert.equal(p.desempate, true);
  assert.throws(() => p.votar(c, imp), /no está en la votación/);
  p.votar(c, a);
  p.votar(imp, b);
  const r2 = p.cerrarVotacion();
  assert.equal(r2.tipo, 'fin');
  assert.equal(p.resultado.motivo, 'empate');
  assert.equal(p.resultado.ganador, 'impostores');
});

test('nadie vota → gana el impostor', () => {
  const p = nueva(3);
  p.iniciarVotacion();
  p.cerrarVotacion();
  assert.equal(p.resultado.motivo, 'sin_votos');
});

test('validaciones de voto', () => {
  const p = nueva(3);
  assert.throws(() => p.votar('u1', 'u2'), /no está abierta/);
  p.iniciarVotacion();
  assert.throws(() => p.votar('u1', 'u1'), /a ti mismo/);
  assert.throws(() => p.votar('intruso', 'u1'), /No estás jugando/);
  assert.equal(p.votar('u1', 'u2').cambio, false);
  assert.equal(p.votar('u1', 'u3').cambio, true);
  assert.throws(() => p.iniciarVotacion(), ErrorJuego);
});

test('con 2 impostores: atrapan a uno que falla → sigue el juego; atrapan al otro → ganan inocentes', () => {
  const p = nueva(6, { impostores: 2 });
  const [i1, i2] = [...p.impostores];
  const inos = inocentes(p);

  p.iniciarVotacion();
  for (const id of [...inos, i2]) p.votar(id, i1);
  p.votar(i1, inos[0]);
  assert.equal(p.cerrarVotacion().tipo, 'impostor');
  const r = p.adivinar(i1, null); // se le acabó el tiempo
  assert.deepEqual(r, { acierto: false, fin: false, quedan: 1 });
  assert.equal(p.fase, 'pistas');
  assert.ok(!p.orden.includes(i1));
  assert.equal(p.orden.length, 5);

  p.iniciarVotacion();
  assert.ok(!p.candidatos.includes(i1));
  assert.throws(() => p.votar(i1, i2), /Fuiste expulsado/);
  for (const id of inos) p.votar(id, i2);
  p.votar(i2, inos[0]);
  assert.equal(p.cerrarVotacion().tipo, 'impostor');
  p.adivinar(i2, 'nada');
  assert.equal(p.resultado.ganador, 'inocentes');
  assert.equal(p.resultado.puntos.size, 4);
});

test('turnos: recorren el orden, avisan el fin y permiten otra vuelta', () => {
  const p = nueva(3);
  assert.equal(p.turnoActual(), null);
  const t1 = p.siguienteTurno();
  assert.deepEqual([t1.numero, t1.total, t1.vuelta, t1.fin], [1, 3, 1, false]);
  assert.equal(t1.id, p.orden[0]);
  assert.equal(t1.siguienteId, p.orden[1]);
  assert.equal(p.esImpostor(t1.id), false);
  p.siguienteTurno();
  const t3 = p.siguienteTurno();
  assert.equal(t3.siguienteId, null);
  assert.equal(p.turnoActual(), p.orden[2]);
  assert.equal(p.siguienteTurno().fin, true);
  assert.equal(p.turnoActual(), null);
  const otraVuelta = p.siguienteTurno();
  assert.deepEqual([otraVuelta.numero, otraVuelta.vuelta], [1, 2]);
  p.iniciarVotacion();
  assert.throws(() => p.siguienteTurno(), /no es momento/);
});

test('revelar no da puntos', () => {
  const p = nueva(3);
  p.revelar();
  assert.equal(p.resultado.ganador, null);
  assert.equal(p.resultado.puntos.size, 0);
  assert.throws(() => p.revelar(), ErrorJuego);
});
