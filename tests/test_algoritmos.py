"""Testes das nossas implementações contra o NetworkX, em grafos aleatórios.

Rodar com:  python -m pytest tests/
"""
import math
import random
import sys
from pathlib import Path

import networkx as nx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from rota.arvore import arestas_grafo_completo, kruskal  # noqa: E402
from rota.caminhos import astar, dijkstra  # noqa: E402
from rota.roteiro import (aproximacao_mst, custo_roteiro, desigualdade_triangular,  # noqa: E402
                          forca_bruta, held_karp, simetrizar, two_opt)


def grade_aleatoria(semente: int, lado: int = 12):
    """Grade com coordenadas; pesos >= distância euclidiana (heurística admissível)."""
    rnd = random.Random(semente)
    G = nx.DiGraph()
    pos = {}
    for i in range(lado):
        for j in range(lado):
            pos[(i, j)] = (i + rnd.uniform(-0.3, 0.3), j + rnd.uniform(-0.3, 0.3))
    G.add_nodes_from(pos)
    for (i, j) in pos:
        for di, dj in ((1, 0), (0, 1), (1, 1)):
            v = (i + di, j + dj)
            if v in pos and rnd.random() < 0.85:
                base = math.dist(pos[(i, j)], pos[v])
                G.add_edge((i, j), v, weight=base * rnd.uniform(1, 2))
                if rnd.random() < 0.8:  # algumas "mãos únicas"
                    G.add_edge(v, (i, j), weight=base * rnd.uniform(1, 2))
    adj = {u: [(v, d["weight"]) for v, d in G[u].items()] for u in G}
    return G, adj, pos


@pytest.mark.parametrize("semente", range(5))
def test_dijkstra_igual_networkx(semente):
    G, adj, _ = grade_aleatoria(semente)
    origem = (0, 0)
    ref = nx.single_source_dijkstra_path_length(G, origem)
    res = dijkstra(adj, origem)
    assert set(res.dist) == set(ref)
    for v, d in ref.items():
        assert res.dist[v] == pytest.approx(d)
        caminho = res.caminho(v)
        assert caminho[0] == origem and caminho[-1] == v
        assert sum(G[a][b]["weight"] for a, b in zip(caminho, caminho[1:])) == pytest.approx(d)


@pytest.mark.parametrize("semente", range(5))
def test_astar_otimo_e_visita_menos(semente):
    G, adj, pos = grade_aleatoria(semente)
    origem, destino = (0, 0), (11, 11)
    if not nx.has_path(G, origem, destino):
        pytest.skip("sem caminho nesta semente")
    h = lambda n: math.dist(pos[n], pos[destino])  # noqa: E731
    rd = dijkstra(adj, origem, destino=destino)
    ra = astar(adj, origem, destino, h)
    assert ra.dist[destino] == pytest.approx(nx.dijkstra_path_length(G, origem, destino))
    assert ra.dist[destino] == pytest.approx(rd.dist[destino])
    assert len(ra.visitados) <= len(rd.visitados)


def test_astar_com_h_zero_e_dijkstra():
    G, adj, _ = grade_aleatoria(7)
    rd = dijkstra(adj, (0, 0), destino=(5, 5))
    ra = astar(adj, (0, 0), (5, 5), lambda n: 0.0)
    assert ra.visitados == rd.visitados


def test_dijkstra_com_alvos_para_cedo():
    G, adj, _ = grade_aleatoria(3)
    completo = dijkstra(adj, (0, 0))
    parcial = dijkstra(adj, (0, 0), alvos=[(1, 1), (2, 0)])
    assert len(parcial.visitados) < len(completo.visitados)
    for alvo in [(1, 1), (2, 0)]:
        assert parcial.dist[alvo] == pytest.approx(completo.dist[alvo])


def matriz_metrica(semente: int, n: int):
    """Matriz de caminhos mínimos entre n pontos aleatórios de uma grade (como no projeto)."""
    G, adj, _ = grade_aleatoria(semente)
    rnd = random.Random(semente)
    comp = max(nx.strongly_connected_components(G), key=len)
    pontos = rnd.sample(sorted(comp), n)
    linhas = []
    for o in pontos:
        res = dijkstra(adj, o, alvos=pontos)
        linhas.append([res.dist[p] for p in pontos])
    return linhas


@pytest.mark.parametrize("semente", range(6))
def test_kruskal_igual_networkx(semente):
    d = simetrizar(matriz_metrica(semente, 9))
    arvore, custo, passos = kruskal(len(d), arestas_grafo_completo(d))
    H = nx.Graph()
    H.add_weighted_edges_from(arestas_grafo_completo(d))
    ref = nx.minimum_spanning_tree(H, algorithm="kruskal")
    assert custo == pytest.approx(ref.size(weight="weight"))
    assert len(arvore) == len(d) - 1
    assert sum(p.aceita for p in passos) == len(d) - 1


@pytest.mark.parametrize("semente", range(6))
def test_roteiros(semente):
    d = simetrizar(matriz_metrica(semente, 8))
    assert desigualdade_triangular(d) == []
    otimo_fb, c_fb = forca_bruta(d, 0)
    otimo_hk, c_hk = held_karp(d, 0)
    assert c_hk == pytest.approx(c_fb)
    assert custo_roteiro(d, otimo_hk) == pytest.approx(c_hk)
    assert sorted(otimo_hk) == list(range(8)) and otimo_hk[0] == 0

    roteiro, c_aprox, _, c_mst = aproximacao_mst(d, 0)
    assert sorted(roteiro) == list(range(8)) and roteiro[0] == 0
    assert c_mst <= c_hk + 1e-9               # MST <= ótimo
    assert c_aprox <= 2 * c_mst + 1e-9         # pré-ordem <= 2 MST
    r2, c2 = two_opt(d, roteiro)
    assert c_hk - 1e-9 <= c2 <= c_aprox + 1e-9
    assert r2[0] == 0


def test_held_karp_com_matriz_assimetrica():
    d = matriz_metrica(11, 7)  # sem simetrizar
    _, c_fb = forca_bruta_assimetrica(d)
    _, c_hk = held_karp(d, 0)
    assert c_hk == pytest.approx(c_fb)


def forca_bruta_assimetrica(d):
    import itertools
    n = len(d)
    melhor = min(([0, *p] for p in itertools.permutations(range(1, n))), key=lambda r: custo_roteiro(d, r))
    return melhor, custo_roteiro(d, melhor)
