// Algoritmos do projeto em JavaScript (rodam no navegador).
// São traduções diretas de src/rota/*.py; os testes em Python validam a lógica.

"use strict";

const RAIO_TERRA_M = 6371008.8;

function haversine(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const p1 = lat1 * r, p2 = lat2 * r;
  const dp = p2 - p1, dl = (lon2 - lon1) * r;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * RAIO_TERRA_M * Math.asin(Math.sqrt(a));
}

// ---------------------------------------------------------------------------
// Fila de prioridade (heap binário mínimo)
// ---------------------------------------------------------------------------
class HeapMin {
  constructor() { this.chaves = []; this.itens = []; }
  get tamanho() { return this.itens.length; }
  inserir(chave, item) {
    const c = this.chaves, it = this.itens;
    let i = it.length;
    c.push(chave); it.push(item);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= chave) break;
      c[i] = c[p]; it[i] = it[p]; i = p;
    }
    c[i] = chave; it[i] = item;
  }
  remover() {
    const c = this.chaves, it = this.itens;
    const topoC = c[0], topoI = it[0];
    const ultC = c.pop(), ultI = it.pop();
    const n = it.length;
    if (n > 0) {
      let i = 0;
      while (true) {
        let f = 2 * i + 1;
        if (f >= n) break;
        if (f + 1 < n && c[f + 1] < c[f]) f++;
        if (c[f] >= ultC) break;
        c[i] = c[f]; it[i] = it[f]; i = f;
      }
      c[i] = ultC; it[i] = ultI;
    }
    return [topoC, topoI];
  }
}

// ---------------------------------------------------------------------------
// Dijkstra e A* sobre a malha em formato CSR
//   grafo.inicio[u] .. grafo.inicio[u+1]-1 são as arestas que saem de u
//   grafo.alvo[e], grafo.peso[metrica][e]
// pesoHeuristica = 0  -> Dijkstra puro
// pesoHeuristica = 1  -> A* com heurística admissível
// pesoHeuristica > 1  -> A* ponderado (mais rápido, pode perder a otimalidade)
// ---------------------------------------------------------------------------
function buscaCaminho(grafo, origem, destino, metrica, pesoHeuristica) {
  const N = grafo.lat.length;
  const peso = grafo.peso[metrica];
  const g = new Float64Array(N).fill(Infinity);
  const pred = new Int32Array(N).fill(-1);
  const fechado = new Uint8Array(N);
  const visitados = [];
  const latD = grafo.lat[destino], lonD = grafo.lon[destino];
  const escala = metrica === "tempo" ? 1 / grafo.vmax_ms : 1; // metros -> segundos
  const h = pesoHeuristica === 0
    ? () => 0
    : (n) => pesoHeuristica * escala * haversine(grafo.lat[n], grafo.lon[n], latD, lonD);

  const t0 = performance.now();
  const heap = new HeapMin();
  g[origem] = 0;
  heap.inserir(h(origem), origem);
  while (heap.tamanho) {
    const [, u] = heap.remover();
    if (fechado[u]) continue;
    fechado[u] = 1;
    visitados.push(u);
    if (u === destino) break;
    const gu = g[u];
    for (let e = grafo.inicio[u]; e < grafo.inicio[u + 1]; e++) {
      const v = grafo.alvo[e];
      const ng = gu + peso[e];
      if (ng < g[v]) {
        g[v] = ng;
        pred[v] = u;
        fechado[v] = 0; // reabre se a heurística for inconsistente
        heap.inserir(ng + h(v), v);
      }
    }
  }
  const ms = performance.now() - t0;
  const caminho = [];
  if (g[destino] < Infinity) {
    for (let v = destino; v !== -1; v = pred[v]) caminho.push(v);
    caminho.reverse();
  }
  return { custo: g[destino], caminho, visitados, ms };
}

// ---------------------------------------------------------------------------
// Union-Find e Kruskal
// ---------------------------------------------------------------------------
class UnionFind {
  constructor(n) { this.pai = [...Array(n).keys()]; this.posto = new Array(n).fill(0); this.componentes = n; }
  find(x) {
    let r = x;
    while (this.pai[r] !== r) r = this.pai[r];
    while (this.pai[x] !== r) { const p = this.pai[x]; this.pai[x] = r; x = p; }
    return r;
  }
  union(a, b) {
    let ra = this.find(a), rb = this.find(b);
    if (ra === rb) return false;
    if (this.posto[ra] < this.posto[rb]) [ra, rb] = [rb, ra];
    this.pai[rb] = ra;
    if (this.posto[ra] === this.posto[rb]) this.posto[ra]++;
    this.componentes--;
    return true;
  }
}

function arestasCompletas(d) {
  const arestas = [];
  for (let i = 0; i < d.length; i++)
    for (let j = i + 1; j < d.length; j++) arestas.push([i, j, d[i][j]]);
  return arestas;
}

// Devolve { arvore, custo, passos, ordenadas }. Cada passo: {u, v, w, aceita, custo, componentes}
function kruskal(n, arestas) {
  const ordenadas = [...arestas].sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
  const uf = new UnionFind(n);
  const arvore = [], passos = [];
  let custo = 0;
  for (const [u, v, w] of ordenadas) {
    if (arvore.length === n - 1) break;
    const aceita = uf.union(u, v);
    if (aceita) { arvore.push([u, v, w]); custo += w; }
    passos.push({ u, v, w, aceita, custo, componentes: uf.componentes });
  }
  return { arvore, custo, passos, ordenadas };
}

// ---------------------------------------------------------------------------
// Roteiros (caixeiro-viajante)
// ---------------------------------------------------------------------------
function custoRoteiro(d, r) {
  let c = 0;
  for (let i = 0; i < r.length; i++) c += d[r[i]][r[(i + 1) % r.length]];
  return c;
}

function simetrizar(d) {
  return d.map((linha, i) => linha.map((_, j) => (d[i][j] + d[j][i]) / 2));
}

// Pré-ordem da árvore a partir da raiz, visitando primeiro o filho mais próximo.
function preordem(n, arvore, raiz) {
  const viz = Array.from({ length: n }, () => []);
  for (const [u, v, w] of arvore) { viz[u].push([w, v]); viz[v].push([w, u]); }
  const ordem = [], pilha = [raiz], vistos = new Set();
  while (pilha.length) {
    const u = pilha.pop();
    if (vistos.has(u)) continue;
    vistos.add(u); ordem.push(u);
    const filhos = viz[u].filter(([, v]) => !vistos.has(v)).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
    for (const [, v] of filhos) pilha.push(v);
  }
  return ordem;
}

function twoOpt(d, roteiro) {
  const r = [...roteiro], n = r.length;
  let melhorou = true;
  while (melhorou) {
    melhorou = false;
    for (let i = 1; i < n - 1; i++) {
      for (let k = i + 1; k < n; k++) {
        const a = r[i - 1], b = r[i], c = r[k], e = r[(k + 1) % n];
        if (d[a][c] + d[b][e] - d[a][b] - d[c][e] < -1e-9) {
          const trecho = r.slice(i, k + 1).reverse();
          r.splice(i, k - i + 1, ...trecho);
          melhorou = true;
        }
      }
    }
  }
  return r;
}

// Força bruta com início fixo: testa todas as (n-1)! ordens. Devolve também quantas testou.
function forcaBruta(d, inicio) {
  const outros = [...Array(d.length).keys()].filter((i) => i !== inicio);
  let melhor = null, melhorCusto = Infinity, testados = 0;
  const perm = [...outros], m = perm.length;
  const usado = new Array(m).fill(false), atual = [];
  (function gerar(custoParcial, ultimo) {
    if (atual.length === m) {
      testados++;
      const c = custoParcial + d[ultimo][inicio];
      if (c < melhorCusto) { melhorCusto = c; melhor = [inicio, ...atual]; }
      return;
    }
    for (let k = 0; k < m; k++) {
      if (usado[k]) continue;
      usado[k] = true; atual.push(perm[k]);
      gerar(custoParcial + d[ultimo][perm[k]], perm[k]);
      atual.pop(); usado[k] = false;
    }
  })(0, inicio);
  return { roteiro: melhor, custo: melhorCusto, testados };
}

// Held-Karp: programação dinâmica O(n² 2ⁿ).
function heldKarp(d, inicio) {
  const n = d.length;
  if (n === 1) return { roteiro: [inicio], custo: 0 };
  const outros = [...Array(n).keys()].filter((i) => i !== inicio);
  const m = outros.length, total = 1 << m;
  const C = new Float64Array(total * m).fill(Infinity);
  const P = new Int8Array(total * m).fill(-1);
  for (let j = 0; j < m; j++) C[(1 << j) * m + j] = d[inicio][outros[j]];
  for (let S = 1; S < total; S++) {
    for (let j = 0; j < m; j++) {
      const cSj = C[S * m + j];
      if (!((S >> j) & 1) || cSj === Infinity) continue;
      for (let k = 0; k < m; k++) {
        if ((S >> k) & 1) continue;
        const T = S | (1 << k);
        const c = cSj + d[outros[j]][outros[k]];
        if (c < C[T * m + k]) { C[T * m + k] = c; P[T * m + k] = j; }
      }
    }
  }
  const cheio = total - 1;
  let fim = 0, custo = Infinity;
  for (let j = 0; j < m; j++) {
    const c = C[cheio * m + j] + d[outros[j]][inicio];
    if (c < custo) { custo = c; fim = j; }
  }
  const caminho = [];
  let S = cheio, j = fim;
  while (j !== -1) { caminho.push(outros[j]); const pj = P[S * m + j]; S &= ~(1 << j); j = pj; }
  return { roteiro: [inicio, ...caminho.reverse()], custo };
}

// Escolhe o sentido do ciclo (mesmo início) com menor custo real (ruas de mão única).
function melhorSentido(D, r) {
  const inv = [r[0], ...r.slice(1).reverse()];
  return custoRoteiro(D, inv) < custoRoteiro(D, r) - 1e-9 ? inv : r;
}
