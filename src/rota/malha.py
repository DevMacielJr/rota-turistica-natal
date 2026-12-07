"""Malha viária de Natal: download com OSMnx e conversão para lista de adjacência.

O OSMnx baixa as ruas do OpenStreetMap (via Overpass API) e devolve um
``networkx.MultiDiGraph`` em que:
  * nós são cruzamentos/fins de rua (atributos ``y`` = latitude, ``x`` = longitude);
  * arestas são trechos de rua *com sentido* (ruas de mão única só têm uma
    aresta), com ``length`` (metros) e, após ``add_edge_travel_times``,
    ``travel_time`` (segundos).
"""
from __future__ import annotations

import csv
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
DADOS = RAIZ / "data"
ARQ_MALHA = DADOS / "natal_drive.graphml"
ARQ_POIS = DADOS / "pois.csv"

# Natal (de Redinha a Ponta Negra) + Pirangi do Norte (Parnamirim), onde fica o Cajueiro.
# Ordem do OSMnx 2.x: (oeste, sul, leste, norte)
BBOX = (-35.275, -5.995, -35.095, -5.725)

PESOS = {
    "distancia": ("length", "m"),
    "tempo": ("travel_time", "s"),
}


def carregar_malha(forcar_download: bool = False):
    """Baixa (ou lê do cache) a malha de carros, com velocidades e tempos de viagem."""
    import osmnx as ox

    if ARQ_MALHA.exists() and not forcar_download:
        return ox.load_graphml(ARQ_MALHA)

    DADOS.mkdir(exist_ok=True)
    G = ox.graph_from_bbox(BBOX, network_type="drive", simplify=True)
    # Mantém só a maior componente fortemente conexa: assim qualquer ponto
    # alcança qualquer outro respeitando o sentido das ruas.
    G = ox.truncate.largest_component(G, strongly=True)
    G = ox.add_edge_speeds(G)         # km/h pelo maxspeed do OSM ou média por tipo de via
    G = ox.add_edge_travel_times(G)   # segundos = comprimento / velocidade
    ox.save_graphml(G, ARQ_MALHA)
    return G


def ler_pois(caminho: Path = ARQ_POIS) -> list[dict]:
    with open(caminho, encoding="utf-8") as f:
        pois = list(csv.DictReader(f))
    for p in pois:
        p["lat"] = float(p["lat"])
        p["lon"] = float(p["lon"])
    return pois


def para_adjacencia(G, atributo: str):
    """MultiDiGraph -> ``adj[u] = [(v, peso), ...]``.

    Entre dois cruzamentos pode haver mais de uma aresta paralela; fica a de
    menor peso (é a que um caminho mínimo usaria).
    """
    adj: dict[int, dict[int, float]] = {u: {} for u in G.nodes}
    for u, v, dados in G.edges(data=True):
        w = float(dados[atributo])
        if w < adj[u].get(v, float("inf")):
            adj[u][v] = w
    return {u: list(viz.items()) for u, viz in adj.items()}


def velocidade_maxima_ms(G) -> float:
    """Maior velocidade (m/s) da malha. Base da heurística admissível para tempo."""
    return max(float(d["speed_kph"]) for _, _, d in G.edges(data=True)) / 3.6


def geometria_caminho(G, caminho: list[int], atributo: str) -> list[tuple[float, float]]:
    """Coordenadas (lat, lon) do caminho, seguindo a curva real de cada rua."""
    if len(caminho) == 1:
        n = G.nodes[caminho[0]]
        return [(n["y"], n["x"])]
    pontos: list[tuple[float, float]] = []
    for u, v in zip(caminho[:-1], caminho[1:]):
        dados = min(G.get_edge_data(u, v).values(), key=lambda e: float(e[atributo]))
        if "geometry" in dados:
            trecho = [(lat, lon) for lon, lat in dados["geometry"].coords]
        else:
            trecho = [(G.nodes[u]["y"], G.nodes[u]["x"]), (G.nodes[v]["y"], G.nodes[v]["x"])]
        pontos.extend(trecho if not pontos else trecho[1:])
    return pontos
