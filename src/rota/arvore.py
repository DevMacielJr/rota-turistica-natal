"""Árvore geradora mínima com Kruskal + Union-Find.

``kruskal`` devolve, além da árvore, o registro de cada aresta considerada
(aceita ou descartada por formar ciclo). A página web usa exatamente esse
registro para a animação passo a passo.
"""
from __future__ import annotations

from dataclasses import dataclass


class UnionFind:
    """Conjuntos disjuntos com compressão de caminho e união por posto."""

    def __init__(self, n: int):
        self.pai = list(range(n))
        self.posto = [0] * n

    def find(self, x: int) -> int:
        raiz = x
        while self.pai[raiz] != raiz:
            raiz = self.pai[raiz]
        while self.pai[x] != raiz:  # compressão de caminho
            self.pai[x], x = raiz, self.pai[x]
        return raiz

    def union(self, a: int, b: int) -> bool:
        """Une os conjuntos de a e b. Devolve False se já estavam juntos (ciclo)."""
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return False
        if self.posto[ra] < self.posto[rb]:
            ra, rb = rb, ra
        self.pai[rb] = ra
        if self.posto[ra] == self.posto[rb]:
            self.posto[ra] += 1
        return True


@dataclass
class PassoKruskal:
    u: int
    v: int
    peso: float
    aceita: bool
    custo_acumulado: float


def kruskal(n: int, arestas: list[tuple[int, int, float]]):
    """Kruskal sobre n vértices (0..n-1) e arestas (u, v, peso).

    Retorna ``(arvore, custo, passos)``. Complexidade O(E log E), dominada
    pela ordenação. Em caso de empate de peso, desempata por (u, v) para que
    o resultado seja determinístico (igual ao da página web).
    """
    uf = UnionFind(n)
    arvore: list[tuple[int, int, float]] = []
    passos: list[PassoKruskal] = []
    custo = 0.0
    for u, v, w in sorted(arestas, key=lambda e: (e[2], min(e[0], e[1]), max(e[0], e[1]))):
        aceita = uf.union(u, v)
        if aceita:
            arvore.append((u, v, w))
            custo += w
        passos.append(PassoKruskal(u, v, w, aceita, custo))
        if len(arvore) == n - 1:
            break
    return arvore, custo, passos


def arestas_grafo_completo(d: list[list[float]]) -> list[tuple[int, int, float]]:
    """Todas as arestas (i<j) de uma matriz de distâncias simétrica."""
    n = len(d)
    return [(i, j, d[i][j]) for i in range(n) for j in range(i + 1, n)]
