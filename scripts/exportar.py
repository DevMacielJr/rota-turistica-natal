"""Gera os arquivos JSON usados pela página web (docs/data/).

Uso (a partir da raiz do repositório):

    python scripts/exportar.py            # usa data/natal_drive.graphml se existir
    python scripts/exportar.py --baixar   # força um novo download do OpenStreetMap

Passos:
  1. Carrega a malha viária de carros de Natal (OSMnx).
  2. Liga cada ponto turístico ao cruzamento mais próximo da malha.
  3. Para cada ponto e cada métrica (distância, tempo) roda o NOSSO Dijkstra
     uma vez, parando quando todos os outros pontos foram alcançados. Isso dá
     uma linha da matriz de distâncias e os caminhos (com a geometria das ruas).
  4. Confere as distâncias com o Dijkstra do NetworkX.
  5. Para cada par de pontos compara Dijkstra x A* (nós visitados e tempo).
  6. Exporta a malha em formato compacto (CSR) para a página rodar
     Dijkstra e A* no navegador.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ / "src"))

import networkx as nx  # noqa: E402
import osmnx as ox  # noqa: E402

from rota.caminhos import astar, dijkstra, haversine_m  # noqa: E402
from rota.malha import (BBOX, PESOS, carregar_malha, geometria_caminho, ler_pois,  # noqa: E402
                        para_adjacencia, velocidade_maxima_ms)
from rota.roteiro import desigualdade_triangular  # noqa: E402

SAIDA = RAIZ / "docs" / "data"


def r5(x: float) -> float:
    return round(x, 5)


def salvar(nome: str, obj) -> None:
    caminho = SAIDA / nome
    with open(caminho, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  {caminho.relative_to(RAIZ)}  ({caminho.stat().st_size / 1024:.0f} KB)")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--baixar", action="store_true", help="baixa a malha de novo do OpenStreetMap")
    args = ap.parse_args()
    SAIDA.mkdir(parents=True, exist_ok=True)

    print("1. Carregando a malha viária...")
    G = carregar_malha(forcar_download=args.baixar)
    print(f"   {G.number_of_nodes()} nós, {G.number_of_edges()} arestas")

    print("2. Ligando os pontos turísticos à malha...")
    pois = ler_pois()
    # Varredura linear com haversine (13 pontos x ~30 mil nós: instantâneo).
    nos = [min(G.nodes, key=lambda n: haversine_m(p["lat"], p["lon"], G.nodes[n]["y"], G.nodes[n]["x"]))
           for p in pois]
    if len(set(nos)) != len(nos):
        raise SystemExit("Dois pontos turísticos caíram no mesmo cruzamento; ajuste data/pois.csv")
    for p, n in zip(pois, nos):
        p["no"] = n
        p["lat_no"], p["lon_no"] = G.nodes[n]["y"], G.nodes[n]["x"]
        p["dist_ate_malha_m"] = round(haversine_m(p["lat"], p["lon"], p["lat_no"], p["lon_no"]), 1)
        print(f"   {p['nome']:<45} -> nó {n} ({p['dist_ate_malha_m']} m)")

    coords = {n: (d["y"], d["x"]) for n, d in G.nodes(data=True)}
    vmax = velocidade_maxima_ms(G)
    adjs = {m: para_adjacencia(G, attr) for m, (attr, _) in PESOS.items()}

    print("3. Matriz de distâncias com Dijkstra (uma busca por ponto e métrica)...")
    matriz, rotas = {}, {}
    k = len(pois)
    for metrica, (attr, unidade) in PESOS.items():
        d = [[0.0] * k for _ in range(k)]
        geo = {}
        for i, origem in enumerate(nos):
            res = dijkstra(adjs[metrica], origem, alvos=nos)
            for j, destino in enumerate(nos):
                if i == j:
                    continue
                d[i][j] = res.dist[destino]
                pontos = geometria_caminho(G, res.caminho(destino), attr)
                geo[f"{i}-{j}"] = [[r5(a), r5(b)] for a, b in pontos]
        matriz[metrica] = {"unidade": unidade, "d": [[round(x, 1) for x in linha] for linha in d]}
        rotas[metrica] = geo
        violacoes = desigualdade_triangular(d)
        print(f"   {metrica}: desigualdade triangular violada em {len(violacoes)} triplas")

    print("4. Conferindo com o Dijkstra do NetworkX...")
    maior_erro = 0.0
    for metrica, (attr, _) in PESOS.items():
        for i, origem in enumerate(nos):
            ref = nx.single_source_dijkstra_path_length(G, origem, weight=attr)
            for j, destino in enumerate(nos):
                maior_erro = max(maior_erro, abs(ref[destino] - matriz[metrica]["d"][i][j]))
    print(f"   maior diferença: {maior_erro:.3f} (arredondamento de 0,1)")

    print("5. Dijkstra x A* em todos os pares...")
    heuristicas = {
        "distancia": lambda alvo: (lambda n: haversine_m(*coords[n], *coords[alvo])),
        "tempo": lambda alvo: (lambda n: haversine_m(*coords[n], *coords[alvo]) / vmax),
    }
    comparacao = []
    for metrica in PESOS:
        for i, o in enumerate(nos):
            for j, t in enumerate(nos):
                if i == j:
                    continue
                t0 = time.perf_counter()
                rd = dijkstra(adjs[metrica], o, destino=t)
                t1 = time.perf_counter()
                ra = astar(adjs[metrica], o, t, heuristicas[metrica](t))
                t2 = time.perf_counter()
                assert abs(rd.dist[t] - ra.dist[t]) <= 1e-6 * max(1.0, rd.dist[t]), "A* com heurística admissível deve achar o ótimo"
                comparacao.append({
                    "metrica": metrica, "i": i, "j": j, "custo": round(rd.dist[t], 1),
                    "dijkstra_visitados": len(rd.visitados), "astar_visitados": len(ra.visitados),
                    "dijkstra_ms": round((t1 - t0) * 1000, 2), "astar_ms": round((t2 - t1) * 1000, 2),
                })
    soma_d = sum(c["dijkstra_visitados"] for c in comparacao)
    soma_a = sum(c["astar_visitados"] for c in comparacao)
    print(f"   A* visitou {100 * soma_a / soma_d:.1f}% dos nós visitados pelo Dijkstra")

    print("6. Exportando a malha compacta (CSR) para o navegador...")
    indice = {n: idx for idx, n in enumerate(G.nodes)}
    lat = [r5(G.nodes[n]["y"]) for n in G.nodes]
    lon = [r5(G.nodes[n]["x"]) for n in G.nodes]
    inicio, alvo, comp, tempo = [0], [], [], []
    for n in G.nodes:
        dist_viz = dict(adjs["distancia"][n])
        temp_viz = dict(adjs["tempo"][n])
        for v in dist_viz:
            alvo.append(indice[v])
            comp.append(round(dist_viz[v], 1))
            tempo.append(round(temp_viz[v], 1))
        inicio.append(len(alvo))
    grafo = {"lat": lat, "lon": lon, "inicio": inicio, "alvo": alvo,
             "distancia": comp, "tempo": tempo, "vmax_ms": round(vmax, 3)}

    for p in pois:
        p["indice"] = indice[p["no"]]
    print("Arquivos gerados:")
    salvar("pois.json", pois)
    salvar("matriz.json", matriz)
    salvar("rotas.json", rotas)
    salvar("comparacao.json", comparacao)
    salvar("grafo.json", grafo)
    salvar("meta.json", {
        "gerado_em": time.strftime("%Y-%m-%d %H:%M"),
        "nos": G.number_of_nodes(), "arestas": G.number_of_edges(),
        "bbox_oeste_sul_leste_norte": list(BBOX),
        "fonte": "© OpenStreetMap contributors (ODbL), via OSMnx",
    })


if __name__ == "__main__":
    main()
