"""Caminhos mínimos: Dijkstra e A*, implementados com fila de prioridade (heapq).

O grafo é uma lista de adjacência ``adj[u] = [(v, peso), ...]``. Os nós podem ser
qualquer objeto hashable (os ids do OpenStreetMap, por exemplo).

As duas funções devolvem também a lista de nós *visitados* (removidos da fila e
fechados) na ordem em que isso aconteceu. É com ela que comparamos o esforço
dos algoritmos e que a página web anima a busca.
"""
from __future__ import annotations

import heapq
import math
from dataclasses import dataclass, field
from typing import Callable, Hashable, Iterable

Adj = dict[Hashable, list[tuple[Hashable, float]]]

RAIO_TERRA_M = 6_371_008.8


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distância em metros sobre a esfera (grande círculo)."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * RAIO_TERRA_M * math.asin(math.sqrt(a))


@dataclass
class ResultadoBusca:
    origem: Hashable
    dist: dict[Hashable, float]
    pred: dict[Hashable, Hashable]
    visitados: list[Hashable] = field(default_factory=list)

    def caminho(self, destino: Hashable) -> list[Hashable]:
        """Reconstrói o caminho origem -> destino seguindo os predecessores."""
        if destino not in self.dist:
            return []
        caminho = [destino]
        while caminho[-1] != self.origem:
            caminho.append(self.pred[caminho[-1]])
        caminho.reverse()
        return caminho


def dijkstra(adj: Adj, origem: Hashable, destino: Hashable | None = None,
             alvos: Iterable[Hashable] | None = None) -> ResultadoBusca:
    """Dijkstra com heap binário e *lazy deletion*.

    - ``destino``: para assim que o destino é fechado (consulta ponto a ponto).
    - ``alvos``: para assim que todos os alvos foram fechados (útil para montar
      a matriz de distâncias entre os pontos turísticos sem explorar a cidade
      inteira).
    - Sem nenhum dos dois: árvore de caminhos mínimos completa.

    Complexidade: O((V + E) log V).
    """
    faltam = set(alvos) if alvos is not None else None
    if faltam is not None:
        faltam.discard(origem)
    dist = {origem: 0.0}
    pred: dict[Hashable, Hashable] = {}
    fechados: set[Hashable] = set()
    visitados: list[Hashable] = []
    heap: list[tuple[float, int, Hashable]] = [(0.0, 0, origem)]
    contador = 1  # desempate estável: nós nem sempre são comparáveis

    while heap:
        d, _, u = heapq.heappop(heap)
        if u in fechados:
            continue  # entrada obsoleta
        fechados.add(u)
        visitados.append(u)
        if u == destino:
            break
        if faltam is not None:
            faltam.discard(u)
            if not faltam:
                break
        for v, w in adj.get(u, ()):
            nd = d + w
            if v not in fechados and nd < dist.get(v, math.inf):
                dist[v] = nd
                pred[v] = u
                heapq.heappush(heap, (nd, contador, v))
                contador += 1

    # Só as distâncias dos nós fechados são definitivas.
    dist = {v: dist[v] for v in fechados}
    return ResultadoBusca(origem, dist, pred, visitados)


def astar(adj: Adj, origem: Hashable, destino: Hashable,
          h: Callable[[Hashable], float]) -> ResultadoBusca:
    """A*: Dijkstra guiado por f(n) = g(n) + h(n).

    Se ``h`` for *admissível* (nunca superestima o custo real até o destino)
    o caminho devolvido é ótimo. Se for também *consistente*
    (h(u) <= w(u,v) + h(v)), cada nó é fechado uma única vez, como no Dijkstra.

    Com h = 0 o A* é exatamente o Dijkstra.
    """
    g = {origem: 0.0}
    pred: dict[Hashable, Hashable] = {}
    fechados: set[Hashable] = set()
    visitados: list[Hashable] = []
    heap: list[tuple[float, int, Hashable]] = [(h(origem), 0, origem)]
    contador = 1

    while heap:
        _, _, u = heapq.heappop(heap)
        if u in fechados:
            continue
        fechados.add(u)
        visitados.append(u)
        if u == destino:
            break
        gu = g[u]
        for v, w in adj.get(u, ()):
            ng = gu + w
            if ng < g.get(v, math.inf):
                # Com heurística inconsistente um nó fechado pode melhorar:
                # reabrimos para manter a correção.
                fechados.discard(v)
                g[v] = ng
                pred[v] = u
                heapq.heappush(heap, (ng + h(v), contador, v))
                contador += 1

    dist = {v: g[v] for v in fechados}
    return ResultadoBusca(origem, dist, pred, visitados)
