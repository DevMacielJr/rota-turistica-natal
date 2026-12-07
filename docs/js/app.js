// Interface da página: carrega os JSON gerados por scripts/exportar.py e liga
// os algoritmos (js/algoritmos.js) aos mapas Leaflet.

"use strict";

const CENTRO_NATAL = [-5.835, -35.19];
const CORES = {
  aprox: "#e8590c", opt2: "#7048e8", otimo: "#1c7ed6", mst: "#2b8a3e",
  rejeitada: "#e03131", atual: "#f59f00", candidata: "#868e96",
  dijkstra: "#c2255c", astar: "#0c8599",
};
const NOMES_METODO = { aprox: "Aproximação pela MST", opt2: "MST + 2-opt", otimo: "Ótimo exato" };

let DADOS = null;      // pois, matriz, rotas, comparacao, grafo, meta
const estado = {
  metrica: "distancia",
  selecionados: new Set(),
  inicio: 0,
  mostrar: "aprox",
};

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
const $ = (s) => document.querySelector(s);
const nf1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmt(valor, metrica) {
  if (!isFinite(valor)) return "—";
  return metrica === "tempo" ? `${nf1.format(valor / 60)} min` : `${nf1.format(valor / 1000)} km`;
}
function nomeCurto(p) { return p.nome.replace(/\s*\(.*\)/, ""); }

function criarMapa(id) {
  const mapa = L.map(id, { preferCanvas: true, zoomControl: true }).setView(CENTRO_NATAL, 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  return mapa;
}

function pino(latlng, texto, classe = "") {
  return L.marker(latlng, {
    icon: L.divIcon({ className: "", html: `<div class="pino ${classe}">${texto}</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }),
  });
}

function rotaEntre(metrica, a, b) {
  return DADOS.rotas[metrica][`${a}-${b}`] || [];
}

// Coordenadas de um ciclo (índices globais) seguindo as ruas.
function geometriaRoteiro(metrica, roteiro) {
  const pts = [];
  for (let i = 0; i < roteiro.length; i++) {
    const trecho = rotaEntre(metrica, roteiro[i], roteiro[(i + 1) % roteiro.length]);
    pts.push(...(pts.length ? trecho.slice(1) : trecho));
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Carregamento
// ---------------------------------------------------------------------------
async function carregar() {
  const nomes = ["pois", "matriz", "rotas", "comparacao", "grafo", "meta"];
  const respostas = await Promise.all(nomes.map((n) => fetch(`data/${n}.json`).then((r) => {
    if (!r.ok) throw new Error(`data/${n}.json: HTTP ${r.status}`);
    return r.json();
  })));
  const d = Object.fromEntries(nomes.map((n, i) => [n, respostas[i]]));
  const g = d.grafo;
  d.grafo = {
    lat: Float64Array.from(g.lat), lon: Float64Array.from(g.lon),
    inicio: Int32Array.from(g.inicio), alvo: Int32Array.from(g.alvo),
    peso: { distancia: Float64Array.from(g.distancia), tempo: Float64Array.from(g.tempo) },
    vmax_ms: g.vmax_ms,
  };
  return d;
}

// ---------------------------------------------------------------------------
// Abas
// ---------------------------------------------------------------------------
const mapas = {};
function trocarAba(nome) {
  document.querySelectorAll(".abas button").forEach((b) => b.classList.toggle("ativa", b.dataset.aba === nome));
  document.querySelectorAll(".aba").forEach((s) => s.classList.toggle("ativa", s.id === `aba-${nome}`));
  for (const m of Object.values(mapas)) m.invalidateSize();
  if (nome === "kruskal") Kruskal.preparar();
  if (nome === "busca") { mapas.dijkstra.invalidateSize(); mapas.astar.invalidateSize(); }
  history.replaceState(null, "", `#${nome}`);
}

function sincronizarMetrica(valor) {
  estado.metrica = valor;
  document.querySelectorAll("#r-metrica").forEach((s) => (s.value = valor));
}

// ===========================================================================
// ABA 1 · ROTEIRO
// ===========================================================================
const Roteiro = {
  camadas: null,

  iniciar() {
    mapas.roteiro = criarMapa("mapa-roteiro");
    this.camadas = L.layerGroup().addTo(mapas.roteiro);
    DADOS.pois.forEach((_, i) => estado.selecionados.add(i));

    const lista = $("#r-lista");
    lista.innerHTML = DADOS.pois.map((p, i) =>
      `<li><label title="${p.descricao}"><input type="checkbox" data-i="${i}" checked> ${p.nome}</label></li>`).join("");
    lista.addEventListener("change", (e) => {
      const i = +e.target.dataset.i;
      e.target.checked ? estado.selecionados.add(i) : estado.selecionados.delete(i);
      this.atualizar();
    });
    $("#r-todos").onclick = (e) => { e.preventDefault(); DADOS.pois.forEach((_, i) => estado.selecionados.add(i)); this.atualizar(); };
    $("#r-nenhum").onclick = (e) => { e.preventDefault(); estado.selecionados.clear(); this.atualizar(); };
    $("#r-metrica").onchange = (e) => { sincronizarMetrica(e.target.value); this.atualizar(); };
    $("#r-inicio").onchange = (e) => { estado.inicio = +e.target.value; this.atualizar(); };
    document.querySelectorAll("input[name=r-mostrar]").forEach((r) =>
      (r.onchange = () => { estado.mostrar = r.value; this.atualizar(); }));
    $("#r-ver-mst").onchange = () => this.atualizar();
    $("#r-ver-otimo").onchange = () => this.atualizar();
    estado.inicio = DADOS.pois.findIndex((p) => p.id === "forte");
    if (estado.inicio < 0) estado.inicio = 0;
    this.atualizar(true);
  },

  alternar(i) {
    estado.selecionados.has(i) ? estado.selecionados.delete(i) : estado.selecionados.add(i);
    this.atualizar();
  },

  // Resolve o problema para os pontos selecionados. Índices locais -> globais em `idx`.
  resolver() {
    const idx = [...estado.selecionados].sort((a, b) => a - b);
    const D = idx.map((i) => idx.map((j) => DADOS.matriz[estado.metrica].d[i][j]));  // dirigida
    const Ds = simetrizar(D);
    const s = idx.indexOf(estado.inicio);
    const n = idx.length;

    const t0 = performance.now();
    const k = kruskal(n, arestasCompletas(Ds));
    const aprox = preordem(n, k.arvore, s);
    const t1 = performance.now();
    const opt2 = twoOpt(Ds, aprox);
    const t2 = performance.now();
    const hk = heldKarp(Ds, s);
    const t3 = performance.now();
    let fb = null;
    if (n <= 10) {
      const t = performance.now();
      fb = forcaBruta(Ds, s);
      fb.ms = performance.now() - t;
    }
    const global = (r) => r.map((i) => idx[i]);
    const orientar = (r) => global(melhorSentido(D, r));
    return {
      idx, D, Ds, n, s, mst: k,
      roteiros: {
        aprox: { r: orientar(aprox), custo: custoRoteiro(Ds, aprox), real: custoRoteiro(D, melhorSentido(D, aprox)), ms: t1 - t0 },
        opt2: { r: orientar(opt2), custo: custoRoteiro(Ds, opt2), real: custoRoteiro(D, melhorSentido(D, opt2)), ms: t2 - t1 },
        otimo: { r: orientar(hk.roteiro), custo: hk.custo, real: custoRoteiro(D, melhorSentido(D, hk.roteiro)), ms: t3 - t2 },
      },
      fb,
      arvoreGlobal: k.arvore.map(([u, v, w]) => [idx[u], idx[v], w]),
    };
  },

  atualizar(enquadrar = false) {
    // lista e seletor de início
    document.querySelectorAll("#r-lista input").forEach((c) => (c.checked = estado.selecionados.has(+c.dataset.i)));
    $("#r-contagem").textContent = `(${estado.selecionados.size} de ${DADOS.pois.length})`;
    if (!estado.selecionados.has(estado.inicio) && estado.selecionados.size) estado.inicio = Math.min(...estado.selecionados);
    $("#r-inicio").innerHTML = [...estado.selecionados].sort((a, b) => a - b)
      .map((i) => `<option value="${i}" ${i === estado.inicio ? "selected" : ""}>${DADOS.pois[i].nome}</option>`).join("");

    this.camadas.clearLayers();
    const m = estado.metrica;
    const res = estado.selecionados.size >= 3 ? this.resolver() : null;
    this.ultimo = res;

    if (res) {
      if ($("#r-ver-mst").checked) {
        for (const [u, v] of res.arvoreGlobal) {
          L.polyline(rotaEntre(m, u, v), { color: CORES.mst, weight: 9, opacity: 0.25 }).addTo(this.camadas);
        }
      }
      if ($("#r-ver-otimo").checked && estado.mostrar !== "otimo") {
        L.polyline(geometriaRoteiro(m, res.roteiros.otimo.r), { color: CORES.otimo, weight: 4, opacity: 0.9, dashArray: "8 8" }).addTo(this.camadas);
      }
      const principal = res.roteiros[estado.mostrar];
      const linha = L.polyline(geometriaRoteiro(m, principal.r), { color: CORES[estado.mostrar], weight: 5, opacity: 0.85 }).addTo(this.camadas);
      if (enquadrar) mapas.roteiro.fitBounds(linha.getBounds(), { padding: [30, 30] });
    }

    // marcadores
    const ordem = res ? res.roteiros[estado.mostrar].r : [];
    DADOS.pois.forEach((p, i) => {
      const sel = estado.selecionados.has(i);
      const pos = ordem.indexOf(i);
      const classe = !sel ? "inativo" : i === estado.inicio ? "inicio" : "";
      const texto = sel ? (pos >= 0 ? pos + 1 : "•") : "";
      const mk = pino([p.lat_no, p.lon_no], texto, classe).addTo(this.camadas);
      mk.bindTooltip(`<b>${p.nome}</b><br>${p.descricao}<br><i>clique para ${sel ? "remover do" : "incluir no"} roteiro</i>`, { direction: "top", offset: [0, -12] });
      mk.on("click", () => this.alternar(i));
    });

    this.mostrarResultado(res);
  },

  mostrarResultado(res) {
    const el = $("#r-resultado");
    if (!res) { el.innerHTML = `<p class="aviso">Escolha pelo menos 3 pontos turísticos.</p>`; return; }
    const m = estado.metrica;
    const ot = res.roteiros.otimo.custo;
    const linha = (chave) => {
      const r = res.roteiros[chave];
      return `<tr class="${chave === estado.mostrar ? "destaque" : ""}"><td><i class="cor c-${chave}"></i> ${NOMES_METODO[chave]}</td>
        <td class="num">${fmt(r.custo, m)}</td><td class="num">${nf2.format(r.custo / ot)}×</td></tr>`;
    };
    const fbTxt = res.fb
      ? `Força bruta: testou <b>${nf0.format(res.fb.testados)}</b> ordens em ${nf0.format(res.fb.ms)} ms e chegou ao mesmo custo
         (${fmt(res.fb.custo, m)}) que o Held-Karp (${nf1.format(res.roteiros.otimo.ms)} ms).`
      : `Força bruta pulada: com ${res.n} pontos seriam ${nf0.format(fatorial(res.n - 1))} ordens. O Held-Karp resolveu em ${nf1.format(res.roteiros.otimo.ms)} ms.`;
    const ordem = res.roteiros[estado.mostrar].r;
    el.innerHTML = `
      <h3>Resultado</h3>
      <table>
        <tr><th>Método</th><th class="num">Custo</th><th class="num">÷ ótimo</th></tr>
        ${linha("aprox")}${linha("opt2")}${linha("otimo")}
        <tr><td><i class="cor c-mst"></i> Árvore geradora mínima</td><td class="num">${fmt(res.mst.custo, m)}</td><td class="num">${nf2.format(res.mst.custo / ot)}×</td></tr>
      </table>
      <p class="nota">Garantia teórica: MST ≤ ótimo ≤ aproximação ≤ 2 × MST
        → ${fmt(res.mst.custo, m)} ≤ ${fmt(ot, m)} ≤ ${fmt(res.roteiros.aprox.custo, m)} ≤ ${fmt(2 * res.mst.custo, m)}
        ${res.mst.custo <= ot + 1e-6 && res.roteiros.aprox.custo <= 2 * res.mst.custo + 1e-6 ? '<span class="ok">✓</span>' : '<span class="ruim">✗</span>'}</p>
      <p class="nota">${fbTxt}</p>
      <p class="nota">Custos pela média dos dois sentidos de cada trecho (mãos únicas). Percorrendo no melhor sentido,
        o roteiro desenhado custa ${fmt(res.roteiros[estado.mostrar].real, m)}.</p>
      <h3>Ordem de visita · ${NOMES_METODO[estado.mostrar]}</h3>
      <ol>${ordem.map((i) => `<li>${DADOS.pois[i].nome}</li>`).join("")}<li>volta para ${nomeCurto(DADOS.pois[ordem[0]])}</li></ol>`;
  },
};

function fatorial(n) { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; }

// ===========================================================================
// ABA 2 · KRUSKAL PASSO A PASSO
// ===========================================================================
const Kruskal = {
  chave: null, passo: 0, timer: null,

  iniciar() {
    mapas.kruskal = criarMapa("mapa-kruskal");
    this.camadas = L.layerGroup().addTo(mapas.kruskal);
    $("#k-play").onclick = () => (this.timer ? this.pausar() : this.tocar());
    $("#k-passo").onclick = () => { this.pausar(); this.avancar(); };
    $("#k-reiniciar").onclick = () => { this.pausar(); this.preparar(true); };
    $("#k-ruas").onchange = () => this.desenhar();
    $("#k-velocidade").oninput = () => { if (this.timer) { this.pausar(); this.tocar(); } };
  },

  // Monta a sequência de eventos: passos do Kruskal e depois a pré-ordem.
  preparar(forcar = false) {
    const chave = `${estado.metrica}|${[...estado.selecionados].sort((a, b) => a - b)}|${estado.inicio}`;
    if (!forcar && chave === this.chave) { mapas.kruskal.invalidateSize(); return; }
    this.pausar();
    this.chave = chave;
    this.passo = 0;
    const res = estado.selecionados.size >= 3 ? Roteiro.resolver() : null;
    this.res = res;
    if (!res) {
      this.eventos = [];
      $("#k-status").innerHTML = "Escolha pelo menos 3 pontos na aba Roteiro.";
      $("#k-arestas").innerHTML = "";
      this.camadas.clearLayers();
      return;
    }
    const g = (i) => res.idx[i];
    this.eventos = res.mst.passos.map((p) => ({ tipo: "kruskal", u: g(p.u), v: g(p.v), w: p.w, aceita: p.aceita, custo: p.custo, componentes: p.componentes }));
    this.nKruskal = this.eventos.length;
    // pré-ordem sobre a mesma árvore (índices locais -> globais)
    const ordem = preordem(res.n, res.mst.arvore, res.s).map(g);
    ordem.forEach((p, i) => this.eventos.push({ tipo: "preordem", ordem: ordem.slice(0, i + 1), fechou: false }));
    this.eventos.push({ tipo: "preordem", ordem, fechou: true });
    this.ordenadas = res.mst.ordenadas.map(([u, v, w]) => [g(u), g(v), w]);

    $("#k-arestas").innerHTML = this.ordenadas.map(([u, v, w], i) =>
      `<li data-i="${i}">${nomeCurto(DADOS.pois[u])} – ${nomeCurto(DADOS.pois[v])} · ${fmt(w, estado.metrica)}</li>`).join("");
    const pts = res.idx.map((i) => [DADOS.pois[i].lat_no, DADOS.pois[i].lon_no]);
    mapas.kruskal.invalidateSize();
    mapas.kruskal.fitBounds(L.latLngBounds(pts), { padding: [40, 40] });
    this.desenhar();
  },

  tocar() {
    if (this.passo >= this.eventos.length) this.preparar(true);
    $("#k-play").textContent = "⏸ Pausar";
    const ms = 2080 - +$("#k-velocidade").value;
    this.timer = setInterval(() => { if (!this.avancar()) this.pausar(); }, ms);
  },
  pausar() {
    clearInterval(this.timer);
    this.timer = null;
    $("#k-play").textContent = this.passo > 0 && this.passo < (this.eventos || []).length ? "▶ Continuar" : "▶ Iniciar";
  },
  avancar() {
    if (this.passo >= this.eventos.length) return false;
    this.passo++;
    this.desenhar();
    return this.passo < this.eventos.length;
  },

  desenhar() {
    if (!this.res) return;
    const m = estado.metrica, res = this.res;
    const C = this.camadas;
    C.clearLayers();
    const pos = (i) => [DADOS.pois[i].lat_no, DADOS.pois[i].lon_no];
    const feitos = this.eventos.slice(0, this.passo);
    const kFeitos = feitos.filter((e) => e.tipo === "kruskal");
    const atual = feitos[feitos.length - 1];
    const aceitas = kFeitos.filter((e) => e.aceita);
    const naFasePreordem = atual && atual.tipo === "preordem";

    // todas as arestas candidatas, bem claras
    if (!naFasePreordem) {
      for (const [u, v] of this.ordenadas) L.polyline([pos(u), pos(v)], { color: CORES.candidata, weight: 1, opacity: 0.25 }).addTo(C);
    }
    for (const e of kFeitos) {
      if (e.aceita) {
        if ($("#k-ruas").checked) L.polyline(rotaEntre(m, e.u, e.v), { color: CORES.mst, weight: 4, opacity: 0.8 }).addTo(C);
        L.polyline([pos(e.u), pos(e.v)], { color: CORES.mst, weight: $("#k-ruas").checked ? 2 : 5, opacity: 0.9, dashArray: $("#k-ruas").checked ? "4 6" : null }).addTo(C);
      } else if (!naFasePreordem) {
        L.polyline([pos(e.u), pos(e.v)], { color: CORES.rejeitada, weight: 2, opacity: 0.55, dashArray: "4 6" }).addTo(C);
      }
    }
    if (atual && atual.tipo === "kruskal") {
      L.polyline([pos(atual.u), pos(atual.v)], { color: atual.aceita ? CORES.atual : CORES.rejeitada, weight: 8, opacity: 0.9 }).addTo(C);
    }
    if (naFasePreordem) {
      const pts = atual.ordem.map(pos);
      if (atual.fechou) pts.push(pos(atual.ordem[0]));
      L.polyline(pts, { color: CORES.aprox, weight: 4, opacity: 0.95 }).addTo(C);
    }

    // marcadores
    const ordemPre = naFasePreordem ? atual.ordem : [];
    for (const i of res.idx) {
      const p = DADOS.pois[i];
      const n = ordemPre.indexOf(i);
      const envolvido = atual && atual.tipo === "kruskal" && (atual.u === i || atual.v === i);
      const classe = i === estado.inicio ? "inicio" : envolvido || n === ordemPre.length - 1 && n >= 0 ? "atual" : "";
      pino(pos(i), n >= 0 ? n + 1 : "", classe).addTo(C)
        .bindTooltip(nomeCurto(p), { permanent: true, direction: "right", offset: [12, 0], className: "rotulo-poi" });
    }

    // painel
    const ultimoK = kFeitos[kFeitos.length - 1];
    $("#k-aceitas").textContent = `${aceitas.length}/${res.n - 1}`;
    $("#k-componentes").textContent = ultimoK ? ultimoK.componentes : res.n;
    $("#k-custo").textContent = fmt(ultimoK ? ultimoK.custo : 0, m);
    document.querySelectorAll("#k-arestas li").forEach((li, i) => {
      li.className = i < kFeitos.length ? (kFeitos[i].aceita ? "aceita" : "rejeitada") : (this.passo >= this.nKruskal ? "ignorada" : "");
      if (atual && atual.tipo === "kruskal" && i === kFeitos.length - 1) li.classList.add("atual");
    });
    const liAtual = document.querySelector("#k-arestas li.atual");
    if (liAtual) liAtual.scrollIntoView({ block: "nearest" });

    const st = $("#k-status");
    st.className = "status";
    if (!atual) {
      st.innerHTML = `${res.n} pontos, ${this.ordenadas.length} arestas possíveis. O Kruskal analisa as arestas da mais barata para a mais cara
        e aceita cada uma que <b>não forme ciclo</b> (verificado com Union-Find). Clique em <b>Iniciar</b>.`;
    } else if (atual.tipo === "kruskal") {
      const a = nomeCurto(DADOS.pois[atual.u]), b = nomeCurto(DADOS.pois[atual.v]);
      st.classList.add(atual.aceita ? "aceita" : "rejeitada");
      st.innerHTML = atual.aceita
        ? `<b>${a} – ${b}</b> (${fmt(atual.w, m)}): <span class="ok">aceita</span>. Os dois pontos estavam em componentes diferentes, que agora se unem.`
        : `<b>${a} – ${b}</b> (${fmt(atual.w, m)}): <span class="ruim">descartada</span>. Os dois já estão ligados pela árvore; essa aresta formaria um ciclo.`;
      if (this.passo === this.nKruskal) {
        st.innerHTML += `<br><b>Árvore completa</b> com ${res.n - 1} arestas e custo ${fmt(atual.custo, m)}.
          As ${this.ordenadas.length - this.nKruskal} arestas restantes nem precisam ser analisadas.`;
      }
    } else {
      st.classList.add("preordem");
      const ultimo = DADOS.pois[atual.ordem[atual.ordem.length - 1]];
      const custoAprox = res.roteiros.aprox.custo;
      st.innerHTML = atual.fechou
        ? `<b>Roteiro pronto:</b> volta ao início. Custo ${fmt(custoAprox, m)} ≤ 2 × MST = ${fmt(2 * res.mst.custo, m)}.
           O ótimo é ${fmt(res.roteiros.otimo.custo, m)} (razão ${nf2.format(custoAprox / res.roteiros.otimo.custo)}×).`
        : `<b>Pré-ordem:</b> busca em profundidade na árvore a partir de ${nomeCurto(DADOS.pois[estado.inicio])}, indo primeiro ao vizinho mais próximo.
           Visitando <b>${nomeCurto(ultimo)}</b> (${atual.ordem.length}º).`;
    }
  },
};

// ===========================================================================
// ABA 3 · DIJKSTRA x A*
// ===========================================================================

// Camada de canvas que desenha muitos nós (os visitados) de uma vez.
const CamadaPontos = L.Layer.extend({
  initialize(cor) { this.cor = cor; this.pontos = []; this.limite = 0; },
  onAdd(mapa) {
    this._mapa = mapa;
    this._canvas = L.DomUtil.create("canvas", "leaflet-zoom-hide");
    this._canvas.style.pointerEvents = "none";
    mapa.getPanes().overlayPane.appendChild(this._canvas);
    mapa.on("moveend zoomend resize", this._reset, this);
    this._reset();
  },
  onRemove(mapa) {
    L.DomUtil.remove(this._canvas);
    mapa.off("moveend zoomend resize", this._reset, this);
  },
  definir(pontos) { this.pontos = pontos; this.limite = 0; this._desenhados = 0; this._reset(); },
  ate(limite) { this.limite = Math.min(limite, this.pontos.length); this._desenhar(false); },
  _reset() {
    if (!this._mapa) return;
    const tam = this._mapa.getSize();
    L.DomUtil.setPosition(this._canvas, this._mapa.containerPointToLayerPoint([0, 0]));
    this._canvas.width = tam.x; this._canvas.height = tam.y;
    this._desenhados = 0;
    this._desenhar(true);
  },
  _desenhar(tudo) {
    if (!this._mapa) return;
    const ctx = this._canvas.getContext("2d");
    if (tudo) ctx.clearRect(0, 0, this._canvas.width, this._canvas.height);
    ctx.fillStyle = this.cor;
    ctx.globalAlpha = 0.55;
    const r = this._mapa.getZoom() >= 15 ? 3 : 2;
    for (let i = this._desenhados; i < this.limite; i++) {
      const p = this._mapa.latLngToContainerPoint(this.pontos[i]);
      ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
    }
    this._desenhados = this.limite;
  },
});

const Busca = {
  origem: null, destino: null, cliques: 0, anim: null,

  iniciar() {
    mapas.dijkstra = criarMapa("mapa-dijkstra");
    mapas.astar = criarMapa("mapa-astar");
    // mapas sincronizados
    let sincronizando = false;
    const espelhar = (de, para) => de.on("move", () => {
      if (sincronizando) return;
      sincronizando = true;
      para.setView(de.getCenter(), de.getZoom(), { animate: false });
      sincronizando = false;
    });
    espelhar(mapas.dijkstra, mapas.astar);
    espelhar(mapas.astar, mapas.dijkstra);

    this.lados = {
      dijkstra: { mapa: mapas.dijkstra, pontos: new CamadaPontos(CORES.dijkstra), extras: L.layerGroup() },
      astar: { mapa: mapas.astar, pontos: new CamadaPontos(CORES.astar), extras: L.layerGroup() },
    };
    for (const l of Object.values(this.lados)) { l.pontos.addTo(l.mapa); l.extras.addTo(l.mapa); l.mapa.on("click", (e) => this.clique(e.latlng)); }

    const opcoes = DADOS.pois.map((p, i) => `<option value="${p.indice}">${p.nome}</option>`).join("");
    $("#b-origem").innerHTML = opcoes;
    $("#b-destino").innerHTML = opcoes;
    const idx = (id) => DADOS.pois.find((p) => p.id === id) || DADOS.pois[0];
    this.origem = idx("redinha").indice;
    this.destino = idx("careca").indice;
    $("#b-origem").value = this.origem;
    $("#b-destino").value = this.destino;
    $("#b-origem").onchange = (e) => { this.origem = +e.target.value; this.marcar(); };
    $("#b-destino").onchange = (e) => { this.destino = +e.target.value; this.marcar(); };
    $("#b-peso").oninput = () => this.explicarPeso();
    $("#b-rodar").onclick = () => this.rodar();
    $("#b-metrica").onchange = () => this.resumo();
    this.explicarPeso();
    this.marcar();
    this.resumo();
  },

  explicarPeso() {
    const w = +$("#b-peso").value;
    $("#b-peso-valor").textContent = nf1.format(w);
    $("#b-peso-explica").innerHTML = w === 0
      ? "h = 0: o A* vira exatamente o Dijkstra."
      : w <= 1
        ? "Heurística admissível (nunca superestima): o A* garante o caminho ótimo."
        : "<b>Não admissível</b> (superestima): A* ponderado, explora menos, mas pode não achar o ótimo.";
  },

  noMaisProximo(latlng) {
    const g = DADOS.grafo;
    const cosLat = Math.cos(latlng.lat * Math.PI / 180);
    let melhor = -1, md = Infinity;
    for (let i = 0; i < g.lat.length; i++) {
      const dy = g.lat[i] - latlng.lat, dx = (g.lon[i] - latlng.lng) * cosLat;
      const d = dx * dx + dy * dy;
      if (d < md) { md = d; melhor = i; }
    }
    return melhor;
  },

  garantirOpcao(sel, no) {
    if (![...sel.options].some((o) => +o.value === no)) {
      [...sel.options].filter((o) => o.dataset.clique).forEach((o) => o.remove());
      const o = new Option(`📍 Ponto do mapa (nó ${no})`, no);
      o.dataset.clique = "1";
      sel.add(o, 0);
    }
    sel.value = no;
  },

  clique(latlng) {
    const no = this.noMaisProximo(latlng);
    if (this.cliques % 2 === 0) { this.origem = no; this.garantirOpcao($("#b-origem"), no); }
    else { this.destino = no; this.garantirOpcao($("#b-destino"), no); }
    this.cliques++;
    this.marcar();
    if (this.cliques % 2 === 0) this.rodar();
  },

  marcar() {
    const g = DADOS.grafo;
    for (const l of Object.values(this.lados)) {
      l.extras.clearLayers();
      l.pontos.definir([]);
      pino([g.lat[this.origem], g.lon[this.origem]], "A", "orig").addTo(l.extras);
      pino([g.lat[this.destino], g.lon[this.destino]], "B", "dest").addTo(l.extras);
    }
  },

  rodar() {
    if (this.anim) cancelAnimationFrame(this.anim);
    const metrica = $("#b-metrica").value;
    const w = +$("#b-peso").value;
    const g = DADOS.grafo;
    if (this.origem === this.destino) { $("#b-resultado").innerHTML = `<p class="aviso">Origem e destino são o mesmo ponto.</p>`; return; }
    const rd = buscaCaminho(g, this.origem, this.destino, metrica, 0);
    const ra = buscaCaminho(g, this.origem, this.destino, metrica, w);
    const coords = (lista) => Array.from(lista, (n) => [g.lat[n], g.lon[n]]);

    this.marcar();
    const lados = [[this.lados.dijkstra, rd, CORES.dijkstra], [this.lados.astar, ra, CORES.astar]];
    for (const [l, r] of lados) l.pontos.definir(coords(r.visitados));
    const b = L.latLngBounds([[g.lat[this.origem], g.lon[this.origem]], [g.lat[this.destino], g.lon[this.destino]]]);
    for (const p of coords(rd.visitados)) b.extend(p);
    mapas.dijkstra.fitBounds(b, { padding: [20, 20], animate: false });

    const desenharCaminhos = () => {
      for (const [l, r, cor] of lados) {
        L.polyline(coords(r.caminho), { color: "#fff", weight: 8, opacity: 0.9 }).addTo(l.extras);
        L.polyline(coords(r.caminho), { color: cor, weight: 5 }).addTo(l.extras);
      }
    };
    if ($("#b-animar").checked) {
      const total = Math.max(rd.visitados.length, ra.visitados.length);
      const porQuadro = Math.max(20, Math.ceil(total / 240)); // ~4 s
      let k = 0;
      const passo = () => {
        k += porQuadro;
        for (const [l] of lados) l.pontos.ate(k);
        if (k < total) this.anim = requestAnimationFrame(passo);
        else { this.anim = null; desenharCaminhos(); }
      };
      this.anim = requestAnimationFrame(passo);
    } else {
      for (const [l, r] of lados) l.pontos.ate(r.visitados.length);
      desenharCaminhos();
    }

    const otimo = Math.abs(ra.custo - rd.custo) < 1e-6 * Math.max(1, rd.custo);
    const reducao = 1 - ra.visitados.length / rd.visitados.length;
    $("#b-resultado").innerHTML = `
      <table>
        <tr><th></th><th class="num" style="color:${CORES.dijkstra}">Dijkstra</th><th class="num" style="color:${CORES.astar}">A* (peso ${nf1.format(w)})</th></tr>
        <tr><td>Nós visitados</td><td class="num">${nf0.format(rd.visitados.length)}</td><td class="num">${nf0.format(ra.visitados.length)}</td></tr>
        <tr><td>Custo do caminho</td><td class="num">${fmt(rd.custo, metrica)}</td><td class="num">${fmt(ra.custo, metrica)}</td></tr>
        <tr><td>Cruzamentos no caminho</td><td class="num">${rd.caminho.length}</td><td class="num">${ra.caminho.length}</td></tr>
        <tr><td>Tempo de execução</td><td class="num">${nf1.format(rd.ms)} ms</td><td class="num">${nf1.format(ra.ms)} ms</td></tr>
      </table>
      <p class="nota">O A* visitou <b>${nf0.format(Math.abs(reducao) * 100)}% ${reducao >= 0 ? "menos" : "mais"}</b> nós.
        Caminho do A*: ${otimo ? '<span class="ok">ótimo ✓</span>' : `<span class="ruim">${nf2.format(100 * (ra.custo / rd.custo - 1))}% pior que o ótimo</span>`}.
        A malha tem ${nf0.format(g.lat.length)} nós.</p>`;
  },

  // Resumo pré-calculado em Python (scripts/exportar.py) para todos os pares.
  resumo() {
    const metrica = $("#b-metrica").value;
    const linhas = DADOS.comparacao.filter((c) => c.metrica === metrica);
    if (!linhas.length) { $("#b-resumo").innerHTML = ""; return; }
    const soma = (k) => linhas.reduce((s, c) => s + c[k], 0);
    const media = (k) => soma(k) / linhas.length;
    const razoes = linhas.map((c) => c.astar_visitados / c.dijkstra_visitados).sort((a, b) => a - b);
    const mediana = razoes[Math.floor(razoes.length / 2)];
    $("#b-resumo").innerHTML = `
      <p class="nota">Implementação em Python, ${linhas.length} pares ordenados de pontos turísticos, heurística admissível (peso 1).</p>
      <table>
        <tr><th></th><th class="num">Dijkstra</th><th class="num">A*</th></tr>
        <tr><td>Nós visitados (média)</td><td class="num">${nf0.format(media("dijkstra_visitados"))}</td><td class="num">${nf0.format(media("astar_visitados"))}</td></tr>
        <tr><td>Tempo (média)</td><td class="num">${nf1.format(media("dijkstra_ms"))} ms</td><td class="num">${nf1.format(media("astar_ms"))} ms</td></tr>
        <tr><td>A* ÷ Dijkstra (mediana)</td><td class="num" colspan="2">${nf0.format(mediana * 100)}% dos nós</td></tr>
      </table>`;
  },
};

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
(async function principal() {
  try {
    DADOS = await carregar();
  } catch (erro) {
    const el = $("#carregando");
    el.classList.add("erro");
    el.textContent = `Não foi possível carregar os dados (${erro.message}).\n\n` +
      "Gere-os com  python scripts/exportar.py  e sirva a pasta docs/ por HTTP\n(por exemplo:  python -m http.server -d docs).";
    return;
  }
  $("#carregando").classList.add("oculto");
  $("#meta").textContent = `Malha: ${nf0.format(DADOS.meta.nos)} nós e ${nf0.format(DADOS.meta.arestas)} arestas · dados gerados em ${DADOS.meta.gerado_em} · ${DADOS.meta.fonte}`;

  document.querySelectorAll(".abas button").forEach((b) => (b.onclick = () => trocarAba(b.dataset.aba)));
  Roteiro.iniciar();
  Kruskal.iniciar();
  Busca.iniciar();
  const inicial = location.hash.slice(1);
  if (["roteiro", "kruskal", "busca", "sobre"].includes(inicial)) trocarAba(inicial);
})();
