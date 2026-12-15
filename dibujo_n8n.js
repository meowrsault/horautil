// Dibuja un flujo de n8n a partir de su archivo JSON, para que el dibujo siempre calce con lo que se importa.
const ICONO_N8N = { manualTrigger: "▷", scheduleTrigger: "⏱", formTrigger: "✎", webhook: "⇣", code: "▦", googleSheets: "▦", filter: "⚲", if: "⑂", switch: "⑂", set: "¶", emailSend: "✉", httpRequest: "⇄", anthropic: "✦" };
function dibujarFlujoN8n(F) {
  const W = 84, KX = 188 / 220, KY = 0.86, esc = t => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const ns = F.nodes.filter(n => !/stickyNote/.test(n.type)), x0 = Math.min(...ns.map(n => n.position[0])), y0 = Math.min(...ns.map(n => n.position[1]));
  const pos = Object.fromEntries(ns.map(n => [n.name, { n, t: n.type.split(".")[1], x: 58 + (n.position[0] - x0) * KX, y: 20 + (n.position[1] - y0) * KY }]));
  const VW = Math.max(...Object.values(pos).map(p => p.x)) + W + 58, VH = Math.max(...Object.values(pos).map(p => p.y)) + W + 46;
  const salidas = p => p.t === "if" ? ["sí", "no"] : p.t === "switch" ? p.n.parameters.rules.values.map(v => v.outputKey) : [""];
  const ySal = (p, k) => p.y + W * (k + 1) / (salidas(p).length + 1);
  let s = `<svg viewBox="0 0 ${VW} ${VH}" role="img" aria-label="Flujo: ${esc(ns.map(n => n.name).join(", luego "))}" class="n8n"><defs><marker id="pa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#a5a196"/></marker></defs>`;
  for (const a in F.connections) F.connections[a].main.forEach((l, k) => l.forEach(c => { const p = pos[a], q = pos[c.node], x1 = p.x + W, y1 = ySal(p, k), x2 = q.x - 2, y2 = q.y + W / 2, m = (x1 + x2) / 2; s += `<path d="M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}" fill="none" stroke="#a5a196" stroke-width="2" marker-end="url(#pa)"/>`; }));
  for (const k in pos) {
    const p = pos[k], { x, y, t, n } = p, ini = /Trigger|webhook/.test(t), op = n.disabled ? ' stroke-dasharray="5 4"' : "";
    s += ini ? `<path d="M${x + W},${y + 8} a8,8 0 0 0 -8,-8 H${x + W / 2} a${W / 2},${W / 2} 0 0 0 0,${W} H${x + W - 8} a8,8 0 0 0 8,-8 Z" class="nd"/>` : `<rect x="${x}" y="${y}" width="${W}" height="${W}" rx="8" class="nd"${op}/>`;
    s += `<text x="${x + W / 2}" y="${y + W / 2 + 11}" text-anchor="middle" font-size="31" fill="#1f8455"${n.disabled ? ' fill-opacity=".5"' : ""}>${ICONO_N8N[t] || "◆"}</text>`;
    const sal = salidas(p); if (sal.length === 2) sal.forEach((e, i) => s += `<text x="${x + W + 7}" y="${ySal(p, i) + (i ? 15 : -6)}" font-size="12" font-weight="700" fill="currentColor">${esc(e)}</text>`);
    const pal = k.split(" "), L = [""]; pal.forEach(w => { const u = L[L.length - 1]; (u + " " + w).trim().length > 20 && u ? L.push(w) : L[L.length - 1] = (u + " " + w).trim(); });
    L.forEach((l, i) => s += `<text x="${x + W / 2}" y="${y + W + 17 + 14 * i}" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">${esc(l)}</text>`);
  }
  return s + "</svg>";
}
async function cargarFlujoN8n(el, url) { try { el.innerHTML = dibujarFlujoN8n(await (await fetch(url)).json()); } catch { el.textContent = "No se pudo cargar el dibujo."; } }
