// =====================================================================
// Motor de recordatorios automáticos HoraÚtil (sin pantalla, sin dependencias).
// Parte 1: recordatorio INFORMATIVO desde 3 semanas antes, cada semana, y el día anterior. Quien no responde conserva su hora.
//          Se libera una hora solo si la persona escribe que anula (ANULO, CANCELO, no podré ir...), si se anula en la agenda o si no se logra contactar.
// Parte 2: cada hora liberada se ofrece por grupos a quienes alcanzan a llegar (cobertura) hasta que alguien la toma.
// Tiempos en milisegundos. Todo paciente de prueba es ficticio. La versión 24/7 (en_vivo.gs) sigue las mismas reglas.
// =====================================================================
const MIN = 60000, HORA = 60 * MIN;
const CFG_BASE = {
  primer_aviso_dias: 21, cada_dias: 7, aviso_final_h: 24,
  horas_limite_contacto: 30, // si no se logra contactar, la hora se ofrece cuando faltan estas horas
  prep_min: 30,              // [SUP] ver el mensaje, responder y salir de casa
  admision_min: 45,          // [SUP] holgura antes de la cita
  ofertas_por_grupo: 5, minutos_entre_grupos: 30, max_grupos: 3,
  hora_inicio_mensajes: 8, hora_fin_mensajes: 21,
  aviso_corto_h: 24,         // bajo este aviso solo se ofrece a inscritos "disponible con poco aviso"
  descanso_oferta_h: 48,
  liberar_sin_contacto: "AUTOMATICO",   // o "VISTO BUENO"
  transporte: "TP",          // TP o AUTO
};
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const dos = n => String(n).padStart(2, "0");
const hhmm = t => { const d = new Date(t); return `${dos(d.getHours())}:${dos(d.getMinutes())}`; };
const diaTxt = t => { const d = new Date(t); return `${DIAS[d.getDay()]} ${dos(d.getDate())}/${dos(d.getMonth() + 1)}`; };
const cuando = t => `${diaTxt(t)} a las ${hhmm(t)}`;
// Serie de Excel o texto (DD-MM-AAAA, AAAA-MM-DD) -> fecha local
function fechaHora(f, h) {
  let d;
  if (typeof f === "number") d = new Date(1899, 11, 30 + Math.floor(f));
  else { const s = String(f ?? "").trim(); let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) d = new Date(+m[1], m[2] - 1, +m[3]); else { m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/); if (!m) return NaN; d = new Date(+m[3], m[2] - 1, +m[1]); } }
  let min;
  if (typeof h === "number") min = Math.round((h % 1) * 1440);
  else { const m = String(h ?? "").match(/(\d{1,2}):(\d{2})/); if (!m) return NaN; min = +m[1] * 60 + +m[2]; }
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, min).getTime();
}
// Qué quiso decir la persona: anula | toma | no | bien | duda | otro. Ante la duda NO se anula: lo ve el SOME.
function entender(txt) {
  var s = String(txt || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), preg = /\?/.test(s);
  s = s.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); if (!s) return 'otro';
  var pide = /\b(anul|cancel|cansel)(o|a|ar|arla|arlo|e|en|enla|enlo|emos|amos|ala|alo|are)\b/.test(s), nopuede = /\bno (la |lo |me |les )?(podre|puedo|puede|voy|ire|asistire|podria|alcanzo|alcanzare|asisto)\b/.test(s);
  if (/\b(no|nunca|sin) (\w+ ){0,3}(anul|cancel|cansel)/.test(s) && !/\bno (podre|puedo|voy|ire|asistire)\b.*\b(ir|asistir|llegar)\b/.test(s)) return 'duda';   // "no quiero anular"
  if (/\bno (puedo|voy a|podre|me voy a) (faltar|perder|olvidar)/.test(s)) return 'bien';
  if ((pide || nopuede) && (preg || /\b(cuanto|pagar|pago|bono|valor|precio|plata|copago)\b/.test(s))) return 'duda';   // en Chile "cancelar" también es pagar
  if (pide || nopuede) return 'anula';
  if (/\b(anul|cancel|cansel)/.test(s)) return 'duda';   // "me la cancelaron"
  if (/^no\b/.test(s)) return 'no';
  if (preg) return 'otro';
  if (/\b(acepto|la tomo|tomo la hora|tomar la hora|toma la hora|la quiero|si quiero)\b/.test(s) || /^(si|sii+|ya|ok|okey|dale|bueno|tomar|tomo)\b/.test(s)) return 'toma';
  return /^(gracias|muchas gracias|perfecto|listo|confirmo|confirmado|voy|ahi estare|alla estare|recibido|buenas gracias)\b/.test(s) ? 'bien' : 'otro';
}// Momentos en que toca avisar: 21, 14 y 7 días antes (según cada_dias) y el aviso final
const hitos = (f, c) => { const l = []; for (let d = c.primer_aviso_dias; d * 24 > c.aviso_final_h + 12; d -= Math.max(1, c.cada_dias)) l.push(f - d * 24 * HORA); l.push(f - c.aviso_final_h * HORA); return l; };
const faltaTxt = (f, t) => { const d = x => { const y = new Date(x); return Date.UTC(y.getFullYear(), y.getMonth(), y.getDate()); }, n = Math.round((d(f) - d(t)) / 864e5); return n <= 0 ? "Es hoy" : n === 1 ? "Es mañana" : n % 7 ? `Es en ${n} días` : n === 7 ? "Es en 1 semana" : `Es en ${n / 7} semanas`; };
const esSi =v => /^(s[ií]?|1|true|x)$/i.test(String(v ?? "").trim());
// [SUP] Transporte público: 20 min de caminata y espera + 2,2 x auto urbano + 1,3 x auto interurbano
const viajeTP = a => Math.round(20 + 2.2 * Math.min(a, 30) + 1.3 * Math.max(0, a - 30));

// ---------- Lectura del Excel ----------
// hoy: si se entrega, mueve la prueba para que parta ese día (respeta días hábiles y horas)
function prepararDatos(hojas, puntos, hoy) {
  const falta = ["Citas", "Lista_Espera", "Configuracion"].filter(h => !hojas[h]);
  if (falta.length) throw new Error("Al Excel le faltan estas hojas: " + falta.join(", ") + ". Usa el Excel de prueba.");
  const cfg = { ...CFG_BASE }, errores = [];
  for (const r of hojas.Configuracion) { const k = String(r.Parametro ?? "").trim(); if (!k) continue; const n = typeof CFG_BASE[k] === "number"; cfg[k] = n ? Number(r.Valor) : r.Valor; if (n && !(cfg[k] >= 0)) { errores.push(`Configuracion: ${k} no es un número; se usa ${CFG_BASE[k]}.`); cfg[k] = CFG_BASE[k]; } }
  if (String(cfg.solo_datos_ficticios ?? "").trim().toUpperCase() !== "SI") throw new Error("Este prototipo solo acepta pacientes ficticios (Configuracion: solo_datos_ficticios = SI).");
  const ini0 = fechaHora(cfg.inicio_fecha, cfg.inicio_hora); if (isNaN(ini0)) throw new Error("Configuracion: revisa inicio_fecha e inicio_hora.");
  const FERIADOS = ["12-25", "1-1"], habil = d => d.getDay() % 6 !== 0 && !FERIADOS.includes(`${d.getMonth() + 1}-${d.getDate()}`), dia = t => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
  const sumar = (d, n) => { const x = new Date(d); while (!habil(x)) x.setDate(x.getDate() + 1); while (n > 0) { x.setDate(x.getDate() + 1); if (habil(x)) n--; } return x; };
  const entre = (a, b) => { let n = 0; const x = new Date(a); while (x < b) { x.setDate(x.getDate() + 1); if (habil(x)) n++; } return n; };
  const mover = t => { if (hoy == null || isNaN(t)) return t; const o = new Date(t), d = sumar(dia(hoy), entre(dia(ini0), dia(t))); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), o.getHours(), o.getMinutes()).getTime(); };
  cfg.inicio = mover(ini0);
  const vistos = new Set(), unico = (id, hoja, i) => { if (!id) { errores.push(`${hoja}, fila ${i + 2}: sin IdX; se omite.`); return false; } if (vistos.has(id)) { errores.push(`${hoja}, fila ${i + 2}: IdX ${id} repetido; se omite.`); return false; } vistos.add(id); return true; };
  const citas = [], lista = [], usados = {};
  hojas.Citas.forEach((r, i) => {
    const id = String(r.IdX ?? "").trim(); if (!unico(id, "Citas", i)) return; const fecha = mover(fechaHora(r.FechaCita, r.HoraCita));
    if (isNaN(fecha) || fecha <= cfg.inicio) { errores.push(`Citas ${id}: fecha inválida o anterior al inicio; se omite.`); return; }
    citas.push({ id, tipo: "cita", prof: String(r.Profesional ?? "").trim(), nombre: String(r.Nombre_prueba ?? id), comuna: r.Comuna ?? "", sub: String(r.Subespecialidad ?? "").trim(), fecha, wsp: esSi(r.Tiene_WhatsApp), tel: esSi(r.Telefono_valido),
      accion: String(r.Accion_paciente ?? "").trim(), tras: Number(r.Tras_aviso) || 1, min: Number(r.Min_accion) || 10, esperado: String(r.Resultado_esperado ?? "").trim().toUpperCase(), caso: String(r.Que_se_prueba ?? ""), fila: r });
  });
  hojas.Lista_Espera.forEach((r, i) => {
    const id = String(r.IdX ?? "").trim(); if (!unico(id, "Lista_Espera", i)) return;
    const sector = String(r.Sector ?? "").trim(), cand = puntos && puntos[sector], k = r.Punto !== undefined && r.Punto !== "" ? Number(r.Punto) : (usados[sector] = (usados[sector] ?? -1) + 1), pt = cand && cand.length ? cand[k % cand.length] : null;
    const a = Number(r.Auto_min) > 0 ? Number(r.Auto_min) : pt ? pt[2] : NaN; if (isNaN(a)) { errores.push(`Lista_Espera ${id}: sin Auto_min ni sector conocido; se omite.`); return; }
    lista.push({ id, tipo: "lista", nombre: String(r.Nombre_prueba ?? id), comuna: r.Comuna ?? "", sector, sub: String(r.Subespecialidad ?? "").trim(), prioridad: Number(r.Prioridad) || 3, dias: Number(r.Dias_espera) || 0, wsp: esSi(r.Tiene_WhatsApp), tel: esSi(r.Telefono_valido), opt: esSi(r.Disponible_poco_aviso),
      lat: Number(r.Lat) || (pt ? pt[0] : null), lon: Number(r.Lon) || (pt ? pt[1] : null), auto: a, km: Number(r.Km) || (pt ? pt[3] : null), poly: pt ? pt[4] : null, accion: String(r.Respuesta_oferta ?? "").trim(), min: Number(r.Min_respuesta) || 10, fila: r });
  });
  return { cfg, citas, lista, errores };
}

class Motor {
  constructor(datos) {
    this.cfg = { ...datos.cfg };
    this.citas = datos.citas.map(c => ({ ...c, estado: "Por avisar", avisos: 0 })); this.lista = datos.lista.map(p => ({ ...p, viaje: this.cfg.transporte === "AUTO" ? Math.round(p.auto) : viajeTP(p.auto), estado: "En espera", oferta: null, descansoHasta: 0 }));
    this.porId = new Map([...this.citas, ...this.lista].map(p => [p.id, p]));
    this.t = this.cfg.inicio; this.cola = []; this.n = 0; this.chats = new Map(); this.slots = []; this.bitacora = []; this.derivaciones = []; this.tareas = [];
    this.manual = new Set();       // pacientes que maneja quien presenta: su acción de prueba del Excel no se ejecuta
    this.mensajes = 0; this.fuera = 0; this.alEnviar = null;
    for (const c of this.citas) {
      const h = hitos(c.fecha, this.cfg), ya = h.filter(x => x <= this.t).length; c.plan = ya ? [this.habil(this.t)] : [];
      for (const x of h.slice(ya)) { const t = this.habil(x), u = c.plan[c.plan.length - 1]; if ((u == null || t > u + 12 * HORA) && t < c.fecha - HORA) c.plan.push(t); }
      c.plan.forEach(t => this.programar(t, "avisar", { id: c.id }));
      if (/^ANULA EN AGENDA$/i.test(c.accion)) this.programar(c.plan[Math.min(c.tras, c.plan.length) - 1] + c.min * MIN, "agenda", { id: c.id });
    }
  }
  programar(t, tipo, d) { this.cola.push({ t: Math.max(t, this.t), n: this.n++, tipo, ...d }); this.cola.sort((a, b) => a.t - b.t || a.n - b.n); }
  habil(t) { const d = new Date(t), h = d.getHours() + d.getMinutes() / 60, c = this.cfg, f = (m, x) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + m, x).getTime(); return h < c.hora_inicio_mensajes ? f(0, c.hora_inicio_mensajes) : h >= c.hora_fin_mensajes ? f(1, c.hora_inicio_mensajes) : t; }
  paso() { const e = this.cola.shift(); if (!e) return null; this.t = Math.max(this.t, e.t); this["ev_" + e.tipo](e); return e; }
  avanzar(t) { while (this.cola.length && this.cola[0].t <= t) this.paso(); this.t = Math.max(this.t, t); }
  hastaFinal(max = 100000) { let i = 0; while (this.cola.length && i++ < max) this.paso(); return i; }
  anotar(quien, que, detalle = "") { this.bitacora.push({ t: this.t, quien, que, detalle }); }
  decir(p, txt, botones = [], respuesta = false) {
    const h = new Date(this.t).getHours(); if (!respuesta && (h < this.cfg.hora_inicio_mensajes || h >= this.cfg.hora_fin_mensajes)) this.fuera++;
    const m = { de: "sis", t: this.t, txt, botones }; if (!this.chats.has(p.id)) this.chats.set(p.id, []); this.chats.get(p.id).push(m); this.mensajes++; if (this.alEnviar) this.alEnviar(p.id, m);
  }

  // ================= PARTE 1: recordar =================
  ev_avisar({ id }) {
    const c = this.porId.get(id); if (!["Por avisar", "Recordada"].includes(c.estado)) return;
    if (!c.tel || !c.wsp) {
      c.estado = "Sin contacto"; c.final = "SIN CONTACTO"; const motivo = c.tel ? "sin WhatsApp" : "teléfono inválido"; this.anotar(id, "No se pudo contactar", motivo); this.derivaciones.push({ t: this.t, id, comuna: c.comuna, motivo });
      this.programar(this.habil(Math.max(this.t + 30 * MIN, c.fecha - this.cfg.horas_limite_contacto * HORA)), "limite", { id }); return;
    }
    c.avisos++; c.estado = "Recordada"; c.final = "RECORDADA";
    this.decir(c, `Hola, ${c.nombre}. Te recordamos tu hora de Traumatología. ${faltaTxt(c.fecha, this.t)}:\n\n${cuando(c.fecha)}${c.prof ? "\nCon " + c.prof : ""}\nHospital San Pablo de Coquimbo\n\nLlega ${this.cfg.admision_min} minutos antes con tu cédula y exámenes.\n\nSi vas a ir, no tienes que responder. Si no puedes, responde ANULO.`, ["ANULO", "CANCELO", "No podré ir"]);
    this.anotar(id, `Recordatorio ${c.avisos} enviado`, cuando(c.fecha)); if (c.accion && !/^ANULA EN AGENDA$/i.test(c.accion) && c.avisos === c.tras) this.programar(this.t + c.min * MIN, "guion", { id, a: c.accion });
  }
  ev_guion(e) { if (!this.manual.has(e.id)) this.responder(e.id, e.a); }
  ev_limite({ id }) {
    const c = this.porId.get(id); if (c.estado !== "Sin contacto" || c.slot) return;
    if (String(this.cfg.liberar_sin_contacto).toUpperCase().startsWith("VISTO")) { c.porAprobar = true; this.tareas.push({ t: this.t, id, que: "No se logró contactar: ¿ofrecer su hora?", tipo: "aprobar", lista: false }); } else this.liberar(c, "No se logró contactar");
  }
  aprobar(id) { const c = this.porId.get(id); if (c && c.porAprobar) { this.anotar(id, "El SOME autoriza ofrecer la hora"); this.liberar(c, "No se logró contactar"); } }
  ubicado(id) { const c = this.porId.get(id); if (!c || c.estado !== "Sin contacto" || c.slot) return; c.porAprobar = false; c.estado = "Recordada"; c.final = "RECORDADA"; this.tareas.filter(t => t.id === id).forEach(t => t.lista = true); this.anotar(id, "Ubicado por el SOME o su CESFAM", "Conserva su hora"); }
  ev_agenda({ id }) { if (!this.manual.has(id)) this.anularAgenda(id); }
  anularAgenda(id) { const c = this.porId.get(id); if (!c || c.slot || this.t >= c.fecha) return; c.estado = "Anulada"; c.final = "ANULADA"; this.anotar(id, "Anulación detectada en la agenda"); this.liberar(c, "Anulada en la agenda"); }
  // La persona escribe cualquier cosa: solo se anula si lo dice con claridad
  responder(id, txt) {
    const p = this.porId.get(id); if (!p) return; const ch = this.chats.get(id); if (!ch || !ch.length) return; const q = entender(txt); ch.push({ de: "pac", t: this.t, txt, q });
    if (p.tipo === "lista") return this.responderOferta(p, q);
    if (p.slot || this.t >= p.fecha) return;
    if (q === "anula") {
      p.estado = "Anulada"; p.final = "ANULADA"; p.porMensaje = txt; this.anotar(id, "Escribe que anula", txt);
      this.decir(p, `Listo, anulamos tu hora del ${cuando(p.fecha)}. El policlínico te llamará para darte otra fecha.`, [], true); this.tareas.push({ t: this.t, id, que: "Anuló por mensaje: darle otra fecha", tipo: "llamar", lista: false }); this.liberar(p, "Anuló por mensaje"); return;
    }
    if (q === "bien" || q === "toma") { this.anotar(id, "Respondió, sin cambios", txt); return; }
    this.anotar(id, "Mensaje para el SOME", txt); this.tareas.push({ t: this.t, id, que: `Escribió: "${txt}"`, tipo: "leer", lista: false });
    this.decir(p, "Tu hora sigue igual. Si quieres anularla, responde solo ANULO. Tu mensaje quedó para el policlínico.", [], true);
  }
  // ================= PARTE 2: reasignar por cobertura =================
  liberar(c, origen) {
    c.porAprobar = false; this.tareas.filter(x => x.id === c.id && x.tipo === "aprobar").forEach(x => x.lista = true);
    const s = { id: "H-" + dos(this.slots.length + 1), citaId: c.id, prof: c.prof, sub: c.sub, fecha: c.fecha, origen, t0: this.t, estado: "Buscando", ola: 0, ofertas: [], embudo: null, ganador: null };
    this.slots.push(s); c.slot = s; this.ultimoSlot = s.id; this.anotar(s.id, "Hora liberada", `${origen} · ${s.sub} · ${cuando(s.fecha)}`); this.programar(this.habil(this.t + MIN), "ola", { slot: s });
  }
  seleccionar(s) {
    const rem = (s.fecha - this.t) / MIN, lim = rem - this.cfg.prep_min - this.cfg.admision_min, corto = rem < this.cfg.aviso_corto_h * 60, e = { lista: 0, contacto: 0, llegan: 0, disponibles: 0 }, c = [];
    for (const p of this.lista) {
      if (p.sub !== s.sub || p.estado === "Asignado") continue; e.lista++; if (!p.wsp || !p.tel) continue; e.contacto++; if (p.viaje > lim) continue; e.llegan++;
      if ((corto && !p.opt) || p.oferta || p.descansoHasta > this.t) continue; e.disponibles++; c.push(p);
    }
    // Misma prioridad clínica: con poco aviso gana el más cercano; con tiempo de sobra, el que lleva más días esperando
    c.sort((a, b) => a.prioridad - b.prioridad || (corto ? a.viaje - b.viaje : b.dias - a.dias) || (a.id < b.id ? -1 : 1)); return { e, c, lim, corto };
  }
  ev_ola({ slot: s }) {
    if (s.estado !== "Buscando") return;
    const sel = this.seleccionar(s), G = this.cfg.minutos_entre_grupos * MIN, grupo = sel.c.slice(0, this.cfg.ofertas_por_grupo); s.ola++; s.limite = Math.max(0, sel.lim); s.corto = sel.corto; if (!s.embudo) s.embudo = sel.e; this.ultimoSlot = s.id;
    if (!grupo.length) { this.anotar(s.id, "No quedan personas disponibles que alcancen a llegar"); this.programar(this.t + (s.ofertas.some(o => o.estado === "Enviada") ? G : 0), "cierre", { slot: s }); return; }
    this.anotar(s.id, `Grupo ${s.ola}: ${grupo.length} ofertas`, `viaje máximo ${Math.round(sel.lim)} min`);
    for (const p of grupo) {
      const o = { p, ola: s.ola, t: this.t, estado: "Enviada" }; s.ofertas.push(o); p.oferta = { s, o };
      this.decir(p, `Hola, ${p.nombre}. Se liberó una hora de Traumatología (${p.sub}):\n\n${cuando(s.fecha)}${s.prof ? "\nCon " + s.prof : ""}\nHospital San Pablo de Coquimbo\n\nResponde SÍ para tomarla: es para la primera persona que responda. Si respondes NO, sigues en el mismo lugar de la lista.`, ["SÍ", "NO"]);
      if (p.accion) this.programar(this.t + p.min * MIN, "guion", { id: p.id, a: p.accion });
    }
    if (s.ola < this.cfg.max_grupos) this.programar(this.habil(this.t + G), "ola", { slot: s }); else this.programar(Math.min(this.t + 2 * HORA, Math.max(this.t + G, s.fecha - (this.cfg.admision_min + 20) * MIN)), "cierre", { slot: s });
  }
  ev_cierre({ slot: s }) { if (s.estado === "Buscando") { this.cerrar(s, "Sin reemplazo"); this.tareas.push({ t: this.t, id: s.id, que: "Nadie tomó la hora: avisar al SOME", tipo: "hora", lista: false }); } }
  cerrar(s, estado, gana = null) { s.estado = estado; s.tFin = this.t; this.anotar(s.id, estado); for (const o of s.ofertas) if (o !== gana && o.estado === "Enviada") { o.estado = "Cerrada"; o.p.oferta = null; o.p.descansoHasta = this.t + this.cfg.descanso_oferta_h * HORA; } }
  responderOferta(p, q) {
    if (!p.oferta) { if (p.estado !== "Asignado") { if (q !== "toma") return; p.descansoHasta = 0; this.decir(p, "Esa hora ya fue tomada por otra persona. Sigues en el mismo lugar de la lista.", [], true); } return; }
    if (!["toma", "no", "anula"].includes(q)) { this.decir(p, "Responde SÍ para tomar la hora o NO si no puedes.", [], true); return; }
    const { s, o } = p.oferta; p.oferta = null;
    if (q !== "toma") { o.estado = "Rechazada"; p.descansoHasta = this.t + this.cfg.descanso_oferta_h * HORA; return; }
    const falta = Math.max(0, this.cfg.prep_min - (this.t - o.t) / MIN);
    if ((s.fecha - this.t) / MIN < p.viaje + this.cfg.admision_min + falta) { o.estado = "No alcanza"; this.decir(p, "Con el tiempo que queda ya no alcanzarías a llegar. Sigues en el mismo lugar de la lista.", [], true); return; }
    o.estado = "Aceptada"; s.ganador = p; s.minutos = Math.round((this.t - s.t0) / MIN); p.estado = "Asignado"; p.asignada = s; const salida = s.fecha - (p.viaje + this.cfg.admision_min) * MIN;
    this.decir(p, `La hora es tuya, ${p.nombre}.\n\n${cuando(s.fecha)}${s.prof ? "\nCon " + s.prof : ""}\nHospital San Pablo de Coquimbo\n\nSal de tu casa a más tardar a las ${hhmm(salida)}${diaTxt(salida) !== diaTxt(this.t) ? " del " + diaTxt(salida) : ""} (viaje estimado: ${p.viaje} min).`, [], true); this.cerrar(s, "Reasignada", o);
  }

  // ================= Resumen y pruebas =================
  resumen() { const n = f => this.citas.filter(f).length, ok = this.slots.filter(s => s.ganador), m = ok.map(s => s.minutos).sort((a, b) => a - b); return { citas: this.citas.length, recordadas: n(c => c.avisos > 0), sinContacto: n(c => c.final === "SIN CONTACTO"), liberadas: this.slots.length, reasignadas: ok.length, mediana: m.length ? m[Math.floor(m.length / 2)] : null, mensajes: this.mensajes }; }
  pruebas() {
    const casos = this.citas.filter(c => c.esperado).map(c => ({ id: c.id, que: c.caso || "Caso general", esperado: c.esperado, obtenido: c.final || "EN CURSO", ok: c.final === c.esperado, vivo: this.manual.has(c.id) }));
    const gan = this.slots.filter(s => s.ganador), ids = gan.map(s => s.ganador.id), of = this.slots.flatMap(s => s.ofertas.map(o => ({ s, o }))), R = (que, malos, n) => ({ que, ok: malos === 0, n, malos }), C = this.cfg;
    return { casos, terminado: !this.cola.length, reglas: [
      R("Nadie pierde su hora por no responder", this.citas.filter(c => c.slot && c.final === "RECORDADA").length, this.citas.filter(c => c.avisos).length),
      R("Solo se anula si la persona lo escribe con claridad", this.citas.filter(c => c.porMensaje && entender(c.porMensaje) !== "anula").length, this.citas.filter(c => (this.chats.get(c.id) || []).some(m => m.de === "pac")).length),
      R("Cada hora queda con un solo paciente", gan.filter(s => s.ofertas.filter(o => o.estado === "Aceptada").length !== 1).length, gan.length),
      R("Ningún paciente recibe dos horas", ids.length - new Set(ids).size, ids.length),
      R("Quien recibe la hora alcanza a llegar", gan.filter(s => s.tFin + (s.ganador.viaje + C.admision_min) * MIN > s.fecha).length, gan.length),
      R("Solo se ofrece dentro del área de cobertura", of.filter(({ s, o }) => o.t + (C.prep_min + o.p.viaje + C.admision_min) * MIN > s.fecha).length, of.length),
      R("Solo se ofrece a pacientes de la misma subespecialidad", of.filter(({ s, o }) => o.p.sub !== s.sub).length, of.length),
      R("No se escribe a teléfonos inválidos", [...this.chats.keys()].filter(id => { const p = this.porId.get(id); return !p.tel || !p.wsp; }).length, this.chats.size),
      R(`No se envían mensajes entre ${C.hora_fin_mensajes}:00 y ${dos(C.hora_inicio_mensajes)}:00`, this.fuera, this.mensajes),
      R("Todo paciente sin contacto queda con solicitud de ubicación a su CESFAM", this.citas.filter(c => c.final === "SIN CONTACTO" && !this.derivaciones.some(d => d.id === c.id)).length, this.derivaciones.length)] };
  }
}
