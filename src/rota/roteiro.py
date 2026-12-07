"""Roteiro (caixeiro-viajante métrico) sobre a matriz de distâncias.

O problema: partindo de um ponto, visitar todos os pontos escolhidos e voltar
ao início percorrendo a menor distância. É NP-difícil, então comparamos:

* ``aproximacao_mst``  – Kruskal + percurso em pré-ordem (2-aproximação).
* ``two_opt``          – melhoria local do roteiro anterior.
* ``forca_bruta``      – testa todas as (n-1)!/2 ordens. Ótimo, só para n pequeno.
* ``held_karp``        – programação dinâmica O(n² 2ⁿ). Ótimo até n ≈ 15.

Por que a aproximação é no máximo 2x o ótimo
--------------------------------------------
1. Tirando uma aresta do roteiro ótimo obtemos uma árvore geradora, logo
   custo(MST) <= custo(ótimo).
2. Percorrer a MST ida e volta (passeio de Euler, cada aresta duas vezes)
   custa 2 * custo(MST).
3. O roteiro em pré-ordem pula vértices já visitados. Pela desigualdade
   triangular, pular nunca aumenta o custo. Logo
   custo(pré-ordem) <= 2 * custo(MST) <= 2 * custo(ótimo).

A desigualdade triangular vale porque cada entrada da matriz é um caminho
mínimo calculado pelo Dijkstra: se d(a,c) > d(a,b) + d(b,c), o Dijkstra teria
encontrado o caminho por b.
"""
from __future__ import annotations

import itertools
import math

from .arvore import arestas_grafo_completo, kruskal

Matriz = list[list[float]]


def custo_roteiro(d: Matriz, roteiro: list[int]) -> float:
    """Custo do ciclo roteiro[0] -> ... -> roteiro[-1] -> roteiro[0]."""
    return sum(d[roteiro[i]][roteiro[(i + 1) % len(roteiro)]] for i in range(len(roteiro)))


def simetrizar(d: Matriz) -> Matriz:
    """Média dos dois sentidos. Ruas de mão única tornam d(a,b) != d(b,a).

    A média de duas métricas (d e sua transposta) continua satisfazendo a
    desigualdade triangular, então a garantia de 2x se mantém.
    """
    n = len(d)
    return [[(d[i][j] + d[j][i]) / 2 for j in range(n)] for i in range(n)]


def preordem(n: int, arvore: list[tuple[int, int, float]], raiz: int) -> list[int]:
    """Busca em profundidade na árvore, visitando os filhos do mais perto ao mais longe."""
    viz: dict[int, list[tuple[float, int]]] = {i: [] for i in range(n)}
    for u, v, w in arvore:
        viz[u].append((w, v))
        viz[v].append((w, u))
    ordem, pilha, vistos = [], [raiz], set()
    while pilha:
        u = pilha.pop()
        if u in vistos:
            continue
        vistos.add(u)
        ordem.append(u)
        # empilha ao contrário para que o filho mais próximo saia primeiro
        for _, v in sorted(viz[u], key=lambda t: (t[0], t[1]), reverse=True):
            if v not in vistos:
                pilha.append(v)
    return ordem


def aproximacao_mst(d: Matriz, inicio: int = 0):
    """Devolve (roteiro, custo, arvore, custo_arvore)."""
    n = len(d)
    if n == 1:
        return [0], 0.0, [], 0.0
    arvore, custo_arvore, _ = kruskal(n, arestas_grafo_completo(d))
    roteiro = preordem(n, arvore, inicio)
    return roteiro, custo_roteiro(d, roteiro), arvore, custo_arvore


def two_opt(d: Matriz, roteiro: list[int]):
    """Inverte trechos do roteiro enquanto isso diminuir o custo (o início fica fixo)."""
    r = list(roteiro)
    n = len(r)
    melhorou = True
    while melhorou:
        melhorou = False
        for i in range(1, n - 1):
            for k in range(i + 1, n):
                a, b = r[i - 1], r[i]
                c, e = r[k], r[(k + 1) % n]
                delta = d[a][c] + d[b][e] - d[a][b] - d[c][e]
                if delta < -1e-9:
                    r[i:k + 1] = reversed(r[i:k + 1])
                    melhorou = True
    return r, custo_roteiro(d, r)


def forca_bruta(d: Matriz, inicio: int = 0):
    """Testa todas as permutações com o início fixo. O((n-1)!)."""
    n = len(d)
    outros = [i for i in range(n) if i != inicio]
    melhor, melhor_custo = None, math.inf
    for perm in itertools.permutations(outros):
        # cada ciclo aparece nos dois sentidos; basta um (perm[0] < perm[-1])
        if len(perm) > 1 and perm[0] > perm[-1]:
            continue
        r = [inicio, *perm]
        c = custo_roteiro(d, r)
        if c < melhor_custo:
            melhor, melhor_custo = r, c
    return melhor, melhor_custo


def held_karp(d: Matriz, inicio: int = 0):
    """Programação dinâmica de Held-Karp. O(n² 2ⁿ) tempo e O(n 2ⁿ) memória.

    C[S][j] = menor custo de sair do início, visitar exatamente o conjunto S
    (que não contém o início) e terminar em j ∈ S.
    """
    n = len(d)
    if n == 1:
        return [inicio], 0.0
    outros = [i for i in range(n) if i != inicio]
    m = len(outros)
    INF = math.inf
    C = [[INF] * m for _ in range(1 << m)]
    P = [[-1] * m for _ in range(1 << m)]
    for j in range(m):
        C[1 << j][j] = d[inicio][outros[j]]
    for S in range(1, 1 << m):
        for j in range(m):
            if not (S >> j) & 1 or C[S][j] == INF:
                continue
            for k in range(m):
                if (S >> k) & 1:
                    continue
                T = S | (1 << k)
                c = C[S][j] + d[outros[j]][outros[k]]
                if c < C[T][k]:
                    C[T][k] = c
                    P[T][k] = j
    cheio = (1 << m) - 1
    fim = min(range(m), key=lambda j: C[cheio][j] + d[outros[j]][inicio])
    custo = C[cheio][fim] + d[outros[fim]][inicio]
    caminho, S, j = [], cheio, fim
    while j != -1:
        caminho.append(outros[j])
        S, j = S & ~(1 << j), P[S][j]
    return [inicio, *reversed(caminho)], custo


def desigualdade_triangular(d: Matriz, tol: float = 1e-6):
    """Lista as triplas (i, j, k) com d[i][k] > d[i][j] + d[j][k] (deve ser vazia)."""
    n = len(d)
    return [(i, j, k) for i in range(n) for j in range(n) for k in range(n)
            if d[i][k] > d[i][j] + d[j][k] + tol]
