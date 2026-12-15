// =====================================================================
// Modelo de reemplazo de horas liberadas por cercanía - Traumatología HSP
// Simulación de eventos discretos (Monte Carlo), sin dependencias.
// Unidad de tiempo: horas desde el día 0, 00:00. Días hábiles consecutivos.
// Etiquetas: [REAL] dato del hospital jun-ago 2026 / [SUP] supuesto del equipo.
// =====================================================================

// Sectores de residencia de la lista de espera. [SUP] pesos, coordenadas aprox. y tiempos de viaje
// (transporte público/colectivo) a reemplazar con datos reales por comuna/sector e isócronas OSM.
const SECTORES = [
  // nombre, comuna, peso, lat, lon, viaje_min, viaje_max
  // Centroides verificados con OpenStreetMap/Nominatim (aprox.). Hospital San Pablo: -29.9680, -71.3373.
  // Pesos por comuna = [REAL] distribución de 4.699 citas jun–ago 2026 (Reporte NSP): Coquimbo 48,8 %, La Serena 32,0 %,
  // Andacollo 2,4 %, Vicuña/Paiguano/La Higuera 5,3 %, Limarí 3,4 %, Choapa y otras 8,0 %. El reparto por sector dentro
  // de Coquimbo y los tiempos de viaje siguen siendo [SUP].
  ["Coquimbo Centro / Baquedano", "Coquimbo", 0.095, -29.9590, -71.3370, 8, 18],
  ["Guayacán / La Herradura", "Coquimbo", 0.050, -29.9800, -71.3560, 12, 25],
  ["Parte Alta / San Juan", "Coquimbo", 0.105, -29.9733, -71.3258, 12, 28],
  ["Sindempart / El Llano", "Coquimbo", 0.070, -29.9850, -71.3410, 15, 30],
  ["Tierras Blancas", "Coquimbo", 0.090, -29.9670, -71.2580, 20, 40],
  ["Peñuelas / La Cantera", "Coquimbo", 0.045, -29.9700, -71.2930, 20, 35],
  ["Pan de Azúcar / El Peñón", "Coquimbo", 0.018, -30.0600, -71.2400, 35, 60],
  ["Tongoy / Guanaqueros", "Coquimbo", 0.015, -30.2500, -71.4850, 55, 90],
  ["La Serena", "La Serena", 0.320, -29.9100, -71.2450, 30, 60],
  ["Andacollo", "Andacollo", 0.024, -30.2322, -71.0848, 60, 95],
  ["Valle de Elqui y La Higuera (Vicuña, Paiguano)", "Elqui rural", 0.053, -30.0319, -70.7081, 90, 150],
  ["Limarí (Ovalle, Monte Patria, Punitaqui)", "Limarí", 0.034, -30.6015, -71.2003, 100, 160],
  ["Choapa (Illapel, Salamanca, Los Vilos, Canela)", "Choapa", 0.080, -31.6327, -71.1655, 180, 300],
];

const PARAMS_BASE = {
  // ---- [REAL] Reporte NSP / Contact Center jun-ago 2026 ----
  dias: 64,                    // días hábiles jun-ago 2026 (aprox.)
  citasTrimestre: 4699,
  nsp: 815,
  liberacionesPaciente: 201,   // rechazos + otros motivos del paciente
  contactoTelefonico: 0.311,   // 1 - 68,9% "no contactado"
  listaEspera: 3407,           // REAL (CNE Traumatología adulto)
  // ---- [SUP] población ----
  // [REAL, cota] Contact Center jun-ago: 125 de 817 gestiones (15,3 %) con número inexistente o equivocado;
  // parte de las 320 llamadas fallidas también serían números muertos → se usa 80 % válido.
  // [SUP] La solicitud de ubicación al CESFAM corrige el 60 % de los inválidos → 92 %.
  telValido: 0.80, telValidoConAPS: 0.92,
  pMayor60: 0.35, wspMenor60: 0.90, wspMayor60: 0.65,
  optIn: { Z1: 0.30, Z2: 0.20, Z3: 0.08, Z4: 0.02 }, optInMult: 1,
  // ---- [SUP] anticipación de liberaciones del paciente (mezcla del Dossier 2: 9% / 68% / 23%) ----
  leadMix: [[0.09, 2, 24], [0.68, 24, 72], [0.23, 72, 240]],
  conversionNSP: 0.20,         // fracción de NSP que el recordatorio convierte en aviso
  bufferMin: 45,               // minutos de holgura (admisión, preparación)
  // ---- [SUP] proceso actual (teléfono) ----
  revisionHora: 8.5, finJornada: 17, minLlamada: 4, gapLlamada: 10, maxIntentos: 8,
  minRegistro: 2, capGestorMin: 60, pAceptaTel: 0.6,
  // Aceptación = base × exp(−viaje/escalaViaje) × (aviso < 24 h y no inscrito ? factorCorto : 1)
  escalaViaje: 60, factorCorto: 0.6,
  // Compatibilidad: la hora liberada es de una subespecialidad/agenda; solo sirve a pacientes de esa línea
  subesp: [["Columna", 0.3], ["Rodilla / cadera", 0.3], ["Hombro / mano", 0.2], ["General / otros", 0.2]],
  // ---- [SUP] proceso con sistema ----
  ventanaMsg: [8, 20], minDeteccionBot: 5, maxOlas: 3, olaHoras: 0.5,
  pResp: 0.45, pRespOpt: 0.75, pRespMult: 1, pAcc: 0.35, pAccOpt: 0.7, pAccMult: 1,
  respMediaMin: 40, respMediaPrealertaMin: 20, NfijoS1: 5, Nmax: 10, objetivoLlenado: 0.9,
  minGestorBot: 1.5, pAmbigua: 0.05, minAmbigua: 3, cooldownH: 48,
  replicas: 30, semilla: 2026,
  // ---- [REAL] bloqueos de agenda del profesional (hoja "Agendas Bloqueadas" + Informe.Estadistico) ----
  // 115 bloqueos, 807 citas afectadas; 764 citas canceladas con motivo "Profesional no disponible".
  // Anticipación = inicio del bloqueo − fecha de registro, ponderada por citas (en horas).
  desplazados: 764,
  leadDesp: [[0.074, 2, 20], [0.144, 24, 72], [0.141, 72, 168], [0.300, 168, 336], [0.257, 336, 720], [0.084, 720, 1440]],
  // ---- [SUP] aviso a desplazados ----
  intentosDespTel: 3,          // llamadas (una por día hábil) para avisar a cada desplazado
  margenAvisoH: 2,             // el aviso debe llegar al menos 2 h antes de la cita original
  recordatorioDespH: 24,       // el sistema repite el mensaje a las 24 h si no hay respuesta
  apsMinH: 72,                 // el CESFAM necesita ~3 días para ubicar al paciente
};

const ESCENARIOS = [
  { id: "S0", nombre: "S0 Actual (teléfono)", bot: false },
  { id: "S1", nombre: "S1 Avisos + oferta simultánea", bot: true, zonas: false },
  { id: "S2", nombre: "S2 + zonas y disponibles", bot: true, zonas: true },
  { id: "S3", nombre: "S3 + riesgo, APS y reconfirmación", bot: true, zonas: true, conversion: true, aps: true, prealerta: true },
];

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function elegirSub(P, u) { let acc = 0; for (const [n, w] of P.subesp) { acc += w; if (u <= acc) return n; } return P.subesp[P.subesp.length - 1][0]; }

const zonaDe = (min) => (min < 20 ? "Z1" : min < 40 ? "Z2" : min < 90 ? "Z3" : "Z4");

function genPoblacion(P, seed) {
  const r = mulberry32(seed);
  const cum = []; let s = 0;
  for (const x of SECTORES) { s += x[2]; cum.push(s); }
  const out = [];
  for (let i = 0; i < P.listaEspera; i++) {
    const u = r() * s; let k = 0; while (cum[k] < u) k++;
    const sec = SECTORES[k];
    const travel = Math.round(sec[5] + r() * (sec[6] - sec[5]));
    const mayor60 = r() < P.pMayor60;
    const wsp = r() < (mayor60 ? P.wspMayor60 : P.wspMenor60);
    const tel = r() < P.telValido;
    const uAps = r(), uOpt = r();
    const dias = Math.floor(r() * 720);
    const up = r(); const prioridad = up < 0.1 ? 1 : up < 0.4 ? 2 : 3;
    const lat = +(sec[3] + (r() - 0.5) * 0.011).toFixed(5);
    const lon = +(sec[4] + (r() - 0.5) * 0.011).toFixed(5);
    const sub = elegirSub(P, r());
    out.push({ id: i + 1, sector: sec[0], comuna: sec[1], lat, lon, travel, zona: zonaDe(travel), mayor60, wsp, tel, uAps, uOpt, dias, prioridad, sub });
  }
  // Orden de la lista: criterio del hospital (prioridad clínica, luego antigüedad)
  out.sort((a, b) => a.prioridad - b.prioridad || b.dias - a.dias);
  return out;
}

function genCupos(P, seedBase, seedConv) {
  const r = mulberry32(seedBase), r2 = mulberry32(seedConv);
  const base = [], conv = [];
  const mk = (arr, rr, origen, lead) => {
    const d = Math.floor(rr() * P.dias); const h = 8 + rr() * 9.5;
    const appt = d * 24 + h;
    const sub = elegirSub(P, rr());
    arr.push({ id: 0, origen, lead, appt, rel: appt - lead, sub, bucket: lead < 24 ? "<24h" : lead < 72 ? "24-72h" : ">72h" });
  };
  for (let i = 0; i < P.liberacionesPaciente; i++) {
    const u = r(); let acc = 0, b = P.leadMix[P.leadMix.length - 1];
    for (const m of P.leadMix) { acc += m[0]; if (u <= acc) { b = m; break; } }
    mk(base, r, "paciente", b[1] + r() * (b[2] - b[1]));
  }
  // Inasistencias convertidas en aviso por recordatorio 72 h (60%) y 24 h (40%)
  const nConv = Math.round(P.nsp * P.conversionNSP);
  for (let i = 0; i < nConv; i++) {
    const lead = r2() < 0.6 ? 48 + r2() * 24 : 12 + r2() * 12;
    mk(conv, r2, "nsp_convertida", lead);
  }
  base.forEach((c, i) => (c.id = i + 1));
  conv.forEach((c, i) => (c.id = base.length + i + 1));
  return { base, conv };
}

function simular(P, pob, cupos, esc, seed) {
  const r = mulberry32(seed);
  const fracAps = (P.telValidoConAPS - P.telValido) / (1 - P.telValido);
  for (const p of pob) {
    p._asig = false; p._cd = -1e9;
    p._tel = p.tel || (esc.aps && p.uAps < fracAps);
    p._opt = p.uOpt < Math.min(1, P.optIn[p.zona] * P.optInMult);
  }
  const lista = esc.conversion ? cupos.base.concat(cupos.conv) : cupos.base;
  const factible = (p, t, appt) => (appt - t) * 60 >= p.travel + P.bufferMin;
  const pAcepta = (p, base, remMin, opt) => Math.min(1, base * P.pAccMult * Math.exp(-p.travel / P.escalaViaje) * (remMin < 24 * 60 && !opt ? P.factorCorto : 1));
  const pResponde = (opt) => Math.min(1, (opt ? P.pRespOpt : P.pResp) * P.pRespMult);
  const siguiente = (t, filtro) => { for (const p of pob) if (!p._asig && p._cd <= t && filtro(p)) return p; return null; };
  const tomar = (t, filtro, n) => { const o = []; for (const p of pob) { if (o.length >= n) break; if (!p._asig && p._cd <= t && filtro(p)) o.push(p); } return o; };
  const res = []; let gestorMin = 0, contactos = 0;

  if (!esc.bot) {
    // Proceso actual: se detecta en la revisión diaria de agenda; llamadas secuenciales con tope diario de minutos
    const revisar = (t) => { const d = Math.floor(t / 24), h = t - d * 24; return h < P.revisionHora ? d * 24 + P.revisionHora : (d + 1) * 24 + P.revisionHora; };
    const enJornada = (t) => { const d = Math.floor(t / 24), h = t - d * 24; if (h < P.revisionHora) return d * 24 + P.revisionHora; if (h >= P.finJornada) return (d + 1) * 24 + P.revisionHora; return t; };
    const budget = {};
    const items = lista.map((c) => ({ c, det: revisar(c.rel) })).sort((a, b) => a.det - b.det);
    for (const { c, det } of items) {
      let t = det, intentos = 0, winner = null, tw = null, hubo = false;
      gestorMin += P.minRegistro;
      while (intentos < P.maxIntentos) {
        t = enJornada(t);
        if ((c.appt - t) * 60 < 10 + P.bufferMin) break;
        const d = Math.floor(t / 24);
        if ((budget[d] || 0) + P.minLlamada > P.capGestorMin) { t = (d + 1) * 24 + P.revisionHora; continue; }
        const p = siguiente(t, (x) => x.sub === c.sub);
        if (!p) break;
        budget[d] = (budget[d] || 0) + P.minLlamada; gestorMin += P.minLlamada; intentos++; contactos++;
        p._cd = t + P.cooldownH;
        const contacto = p._tel && r() < P.contactoTelefonico / P.telValido;
        if (contacto) hubo = true;
        if (contacto &&factible(p, t, c.appt) && r() < pAcepta(p, P.pAceptaTel, (c.appt - t) * 60, false)) { winner = p; tw = t; break; }
        t += (P.minLlamada + P.gapLlamada) / 60;
      }
      if (winner) winner._asig = true;
      res.push({ id: c.id, origen: c.origen, bucket: c.bucket, lead: c.lead, ok: !!winner, ttf: winner ? tw - c.rel : null, zona: winner ? winner.zona : "", contactos: intentos, ofrecida: intentos > 0, resp: hubo });
    }
  } else {
    const ventana = (t) => { const d = Math.floor(t / 24), h = t - d * 24; if (h < P.ventanaMsg[0]) return d * 24 + P.ventanaMsg[0]; if (h >= P.ventanaMsg[1]) return (d + 1) * 24 + P.ventanaMsg[0]; return t; };
    const items = lista.map((c) => ({ c, det: c.rel + P.minDeteccionBot / 60 })).sort((a, b) => a.det - b.det);
    for (const { c, det } of items) {
      gestorMin += P.minGestorBot;
      const t0 = ventana(det);
      let best = Infinity, winner = null, msgs = 0, hubo = false;
      for (let w = 0; w < P.maxOlas; w++) {
        const ts = t0 + w * P.olaHoras;
        if (best <= ts) break;
        const rem = (c.appt - ts) * 60;
        if (rem < 10 + P.bufferMin) break;
        const corto = rem < 24 * 60;
        let cands;
        if (esc.zonas) {
          // Solo quienes alcanzan a llegar; si el aviso es < 24 h, solo inscritos "disponible con poco aviso".
          // Se agregan candidatos (en orden de prioridad del hospital) hasta acumular 90% de probabilidad de llenado.
          const filtro = (p) => p.sub === c.sub && p.wsp && p._tel && rem >= p.travel + P.bufferMin && (!corto || p._opt);
          cands = []; let q = 1;
          for (const p of pob) {
            if (cands.length >= P.Nmax || 1 - q >= P.objetivoLlenado) break;
            if (p._asig || p._cd > ts || !filtro(p)) continue;
            const opt = p._opt && corto;
            cands.push(p); q *= 1 - pResponde(opt) * pAcepta(p, opt ? P.pAccOpt : P.pAcc, rem, opt);
          }
        } else {
          cands = tomar(ts, (p) => p.sub === c.sub && p.wsp && p._tel, P.NfijoS1);
        }
        if (!cands.length) break;
        for (const p of cands) {
          msgs++; p._cd = ts + P.cooldownH;
          const opt = p._opt && corto;
          if (r() < pResponde(opt)) {
            hubo = true;
            if (r() < P.pAmbigua) gestorMin += P.minAmbigua;
            const media = esc.prealerta && p._opt ? P.respMediaPrealertaMin : P.respMediaMin;
            const tr = ts + (-Math.log(1 - r()) * media) / 60;
            const acepta = factible(p, tr, c.appt) && r() < pAcepta(p, opt ? P.pAccOpt : P.pAcc, (c.appt - tr) * 60, opt);
            if (acepta && tr < best) { best = tr; winner = p; }
          }
        }
      }
      if (winner) winner._asig = true;
      contactos += msgs;
      res.push({ id: c.id, origen: c.origen, bucket: c.bucket, lead: c.lead, ok: !!winner, ttf: winner ? best - c.rel : null, zona: winner ? winner.zona : "", contactos: msgs, ofrecida: msgs > 0, resp: hubo });
    }
  }
  return { res, gestorMinDia: gestorMin / P.dias, contactos };
}

function resumen(sim) {
  const R = sim.res, rec = R.filter((x) => x.ok);
  const pct = (arr) => (arr.length ? arr.filter((x) => x.ok).length / arr.length : NaN);
  const by = (b) => R.filter((x) => x.bucket === b);
  const ttf = rec.map((x) => x.ttf).sort((a, b) => a - b);
  const zonas = { Z1: 0, Z2: 0, Z3: 0, Z4: 0 }; rec.forEach((x) => zonas[x.zona]++);
  return {
    liberadas: R.length, recuperadas: rec.length, pct: pct(R),
    ofrecidas: R.filter((x) => x.ofrecida).length, respondidas: R.filter((x) => x.resp).length,
    pct_lt24: pct(by("<24h")), pct_24_72: pct(by("24-72h")), pct_gt72: pct(by(">72h")),
    gestorMinDia: sim.gestorMinDia, contactosPorRecuperada: rec.length ? sim.contactos / rec.length : NaN,
    ttfMedianaH: ttf.length ? ttf[Math.floor(ttf.length / 2)] : NaN, zonas,
  };
}

const KEYS = ["liberadas", "ofrecidas", "respondidas", "recuperadas", "pct", "pct_lt24", "pct_24_72", "pct_gt72", "gestorMinDia", "contactosPorRecuperada", "ttfMedianaH"];

function agregar(lst) {
  const n = lst.length, o = {};
  for (const k of KEYS) {
    const v = lst.map((x) => x[k]).filter((x) => !isNaN(x));
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, v.length - 1));
    o[k] = { media: m, ic: (2.045 * sd) / Math.sqrt(v.length) };
  }
  o.zonas = { Z1: 0, Z2: 0, Z3: 0, Z4: 0 };
  lst.forEach((x) => { for (const z in x.zonas) o.zonas[z] += x.zonas[z]; });
  o.n = n;
  return o;
}

// ---------------------------------------------------------------------
// Pacientes desplazados por bloqueo de agenda del profesional.
// Pregunta: ¿se le avisa al paciente antes de su cita (para que no viaje en vano y se le dé otra hora)?
// S0: el SOME llama (una vez por día hábil, hasta 3 intentos). Con bot: WhatsApp al registrar el bloqueo
// + recordatorio a las 24 h; quien no responde pasa a llamada. S3 agrega la solicitud de ubicación al CESFAM
// para teléfonos inválidos cuando el bloqueo se registra con ≥ 72 h.
// ---------------------------------------------------------------------
function simularDesplazados(P, esc, seed) {
  const r = mulberry32(seed);
  const fracAps = (P.telValidoConAPS - P.telValido) / (1 - P.telValido);
  const jornada = (t) => { const d = Math.floor(t / 24), h = t - d * 24; if (h < P.revisionHora) return d * 24 + P.revisionHora; if (h >= P.finJornada) return (d + 1) * 24 + P.revisionHora; return t; };
  const ventana = (t) => { const d = Math.floor(t / 24), h = t - d * 24; if (h < P.ventanaMsg[0]) return d * 24 + P.ventanaMsg[0]; if (h >= P.ventanaMsg[1]) return (d + 1) * 24 + P.ventanaMsg[0]; return t; };
  const pContacto = P.contactoTelefonico / P.telValido;
  let gestorMin = 0; const res = [];
  // Llamadas: hasta n intentos, uno por día hábil, antes del límite. Devuelve la hora del aviso o null.
  const llamar = (p, t, limite, n) => {
    t = jornada(t);
    for (let k = 0; k < n && t < limite; k++) {
      gestorMin += P.minLlamada;
      if (p.tel && r() < pContacto) return t;
      t = jornada(Math.floor(t / 24 + 1) * 24 + P.revisionHora);
    }
    return null;
  };
  for (let i = 0; i < P.desplazados; i++) {
    const u = r(); let acc = 0, b = P.leadDesp[P.leadDesp.length - 1];
    for (const m of P.leadDesp) { acc += m[0]; if (u <= acc) { b = m; break; } }
    const lead = b[1] + r() * (b[2] - b[1]);
    const appt = Math.floor(r() * P.dias) * 24 + 8 + r() * 9.5;
    const reg = appt - lead, limite = appt - P.margenAvisoH;
    const mayor60 = r() < P.pMayor60;
    const p = { wsp: r() < (mayor60 ? P.wspMayor60 : P.wspMenor60), tel: r() < P.telValido };
    const uAps = r();
    let aviso = null, canal = "";
    if (!esc.bot) {
      gestorMin += P.minRegistro;
      aviso = llamar(p, reg, limite, P.intentosDespTel); if (aviso != null) canal = "teléfono";
    } else {
      gestorMin += P.minGestorBot;
      const pr = Math.min(1, P.pResp * P.pRespMult);
      if (p.wsp && p.tel) {
        for (const extra of [0, P.recordatorioDespH]) {
          const ts = ventana(reg + P.minDeteccionBot / 60 + extra);
          if (ts >= limite) break;
          if (r() < pr) { const tr = ts + (-Math.log(1 - r()) * P.respMediaMin) / 60; if (tr < limite) { aviso = tr; canal = "WhatsApp"; } break; }
        }
      }
      if (aviso == null) {
        // Sin respuesta: se llama después del recordatorio; si el bloqueo es con < 72 h, se llama a las 2 h.
        const desde = !(p.wsp && p.tel) ? reg : lead < 72 ? reg + 2 : reg + P.recordatorioDespH + 2;
        aviso = llamar(p, desde, limite, P.intentosDespTel); if (aviso != null) canal = "teléfono";
      }
      if (aviso == null && esc.aps && !p.tel && uAps < fracAps && lead >= P.apsMinH) { aviso = reg + P.apsMinH; canal = "CESFAM"; gestorMin += P.minRegistro; }
    }
    res.push({ ok: aviso != null, lead, canal, corto: lead < 72, horasAntes: aviso != null ? appt - aviso : null });
  }
  return { res, gestorMinDia: gestorMin / P.dias };
}

function resumenDesplazados(sim) {
  const R = sim.res, ok = R.filter((x) => x.ok);
  const pct = (a) => (a.length ? a.filter((x) => x.ok).length / a.length : NaN);
  const canal = {}; ok.forEach((x) => (canal[x.canal] = (canal[x.canal] || 0) + 1));
  return { total: R.length, avisados: ok.length, pct: pct(R), pctCorto: pct(R.filter((x) => x.corto)), pctLargo: pct(R.filter((x) => !x.corto)),
    sinAviso: R.length - ok.length, gestorMinDia: sim.gestorMinDia, canal };
}

function correrDesplazados(P, escenarios, replicas) {
  const out = {};
  for (const e of escenarios) {
    const lst = [];
    for (let k = 0; k < replicas; k++) lst.push(resumenDesplazados(simularDesplazados(P, e, P.semilla + 1000 * k + 7)));
    const m = (f) => lst.reduce((a, x) => a + f(x), 0) / lst.length;
    const canal = {}; lst.forEach((x) => { for (const c in x.canal) canal[c] = (canal[c] || 0) + x.canal[c] / lst.length; });
    out[e.id] = { total: m((x) => x.total), avisados: m((x) => x.avisados), pct: m((x) => x.pct), pctCorto: m((x) => x.pctCorto), pctLargo: m((x) => x.pctLargo), sinAviso: m((x) => x.sinAviso), gestorMinDia: m((x) => x.gestorMinDia), canal };
  }
  return out;
}

// Corre todos los escenarios con números aleatorios comunes por réplica
function correrExperimento(P, escenarios, replicas, onRep) {
  const acc = Object.fromEntries(escenarios.map((e) => [e.id, []]));
  const zonasLista = { Z1: 0, Z2: 0, Z3: 0, Z4: 0 };
  let ejemplo = null;
  for (let k = 0; k < replicas; k++) {
    const pob = genPoblacion(P, P.semilla + 1000 * k);
    if (k === 0) pob.forEach((p) => zonasLista[p.zona]++);
    const cupos = genCupos(P, P.semilla + 1000 * k + 1, P.semilla + 1000 * k + 2);
    for (const e of escenarios) {
      const sim = simular(P, pob, cupos, e, P.semilla + 1000 * k + 3);
      acc[e.id].push(resumen(sim));
      if (k === 0) { ejemplo = ejemplo || { pob, cupos, detalle: {} }; ejemplo.detalle[e.id] = sim.res; }
    }
    if (onRep) onRep(k + 1);
  }
  const out = {};
  for (const e of escenarios) out[e.id] = agregar(acc[e.id]);
  return { agregados: out, zonasLista, ejemplo };
}

if (typeof module !== "undefined") module.exports = { PARAMS_BASE, ESCENARIOS, SECTORES, genPoblacion, genCupos, simular, resumen, agregar, correrExperimento, simularDesplazados, resumenDesplazados, correrDesplazados };
