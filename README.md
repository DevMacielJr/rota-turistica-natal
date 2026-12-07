# Rota Turística Mínima de Natal

**DCA3702 · Algoritmos e Estrutura de Dados II · UFRN · Projeto Final (semanas 7 a 9)**
Prof. Ivanovitch Medeiros Dantas da Silva

| | |
|---|---|
| 🌐 **Página interativa** | https://devmacieljr.github.io/rota-turistica-natal/ |
| 🎥 **Vídeo (até 15 min)** | _em produção, link até 09/12/2026_ |
| 📓 **Notebook** | [`notebooks/rota_turistica_natal.ipynb`](notebooks/rota_turistica_natal.ipynb) |

## Integrante

| Nome completo | Matrícula | Responsabilidades |
|---|---|---|
| Edson Maciel de Barros Junior | 20260073383 | Projeto individual: todas as etapas (escolha do tema, modelagem, algoritmos, notebook, página web e vídeo) |

## O problema

Um turista quer conhecer vários pontos de Natal de carro, saindo de um lugar e voltando a ele, **percorrendo o mínimo possível**. Isso é o **problema do caixeiro-viajante (TSP)**, que é NP-difícil. O projeto resolve o problema sobre a **malha viária real** da cidade (OpenStreetMap), com os algoritmos da unidade:

1. **Dijkstra** calcula a distância real *pelas ruas* (ou o tempo de carro) entre cada par de pontos turísticos. Isso gera uma matriz de distâncias que respeita as ruas de mão única.
2. **A\*** faz a mesma busca guiada por uma heurística admissível (linha reta, ou linha reta ÷ velocidade máxima). Comparamos quantos nós cada algoritmo explora e o que acontece quando a heurística deixa de ser admissível.
3. **Kruskal** (com Union-Find) monta a **árvore geradora mínima** dos pontos turísticos.
4. **Extensão (2-aproximação do TSP):** o percurso em **pré-ordem** da árvore vira um roteiro com garantia de custar **no máximo 2× o ótimo**. A garantia vale porque as distâncias de Dijkstra obedecem à desigualdade triangular.
5. Comparamos o roteiro com uma melhoria local (**2-opt**) e com o **ótimo exato** (**força bruta** e **Held-Karp**).

### Principais resultados

Malha de Natal + Pirangi do Norte: **24.154 cruzamentos e 62.468 trechos de rua**. Roteiro com os 13 pontos turísticos, saindo do Forte dos Reis Magos:

| | Distância | Tempo de carro |
|---|---|---|
| Árvore geradora mínima (limite inferior) | 48,0 km | 58,4 min |
| Roteiro pela MST (pré-ordem) | 78,9 km (1,01× o ótimo) | 90,4 min (1,01× o ótimo) |
| MST + 2-opt | 78,2 km (ótimo) | 89,4 min (ótimo) |
| Ótimo exato (Held-Karp) | 78,2 km | 89,4 min |

* A garantia teórica é de no máximo 2× o ótimo; na prática a aproximação ficou **1% acima** do ótimo.
* Nos 156 pares de pontos turísticos, o **A\*** encontrou sempre o mesmo caminho ótimo do Dijkstra, visitando em média **20% dos nós** com peso de distância (1.513 contra 7.578) e **37%** com peso de tempo (2.690 contra 7.193). A heurística de tempo (linha reta ÷ velocidade máxima) é mais fraca, então o ganho é menor.
* A matriz de distâncias não violou a desigualdade triangular em nenhuma tripla de pontos.

O notebook traz os demais experimentos: subconjuntos aleatórios, A\* ponderado e tempo de execução da força bruta × Held-Karp.

### Pontos turísticos (13)

Forte dos Reis Magos · Ponte Newton Navarro · Praia da Redinha · Praia dos Artistas · Centro de Turismo · Centro Histórico (Praça André de Albuquerque) · Catedral Metropolitana · Farol de Mãe Luiza · Museu Câmara Cascudo · Parque das Dunas · Arena das Dunas · Morro do Careca · Maior Cajueiro do Mundo (Pirangi do Norte, Parnamirim)

As coordenadas estão em [`data/pois.csv`](data/pois.csv). Para mudar os pontos, basta editar esse arquivo e rodar o script de exportação.

### Modelagem como grafo

* **Malha viária:** grafo **dirigido**. Nós são cruzamentos e arestas são trechos de rua (mão única = uma aresta só). Os pesos são o comprimento (m) ou o tempo de viagem (s). Usamos só a maior componente fortemente conexa.
* **Grafo dos pontos turísticos:** grafo **completo**. O peso de (a, b) é o caminho mínimo de a até b na malha. Por causa das mãos únicas, d(a,b) ≠ d(b,a); para a árvore e para os roteiros usamos a média dos dois sentidos, que continua sendo uma métrica.

## A página web

Ela é publicada pelo GitHub Pages a partir da pasta [`docs/`](docs/) e tem quatro abas:

| Aba | O que o visitante faz |
|---|---|
| **1 · Roteiro** | Marca os pontos (na lista ou clicando no mapa), escolhe o início e o critério (distância ou tempo). Vê o roteiro pela MST, pela MST + 2-opt e o ótimo, desenhados pelas ruas reais, com custos, a razão para o ótimo e a verificação `MST ≤ ótimo ≤ aproximação ≤ 2×MST`. |
| **2 · Kruskal passo a passo** | Animação do Kruskal: cada aresta em ordem de peso é aceita (verde) ou descartada por formar ciclo (vermelho), com o custo acumulado e o número de componentes. Depois, a animação do percurso em pré-ordem, que vira o roteiro. |
| **3 · Dijkstra × A\*** | Escolhe a origem e o destino (ou clica em qualquer ponto do mapa) e vê, em dois mapas lado a lado, os nós explorados por cada algoritmo **rodando no navegador** sobre a malha inteira. Um controle muda o peso da heurística (0 = Dijkstra, 1 = admissível, >1 = A\* ponderado, que pode perder o ótimo). |
| **Como funciona** | Explicação do método, a prova da garantia de 2× e as complexidades. |

Como o GitHub Pages só serve arquivos estáticos, os caminhos mínimos entre os pontos turísticos são calculados antes, em Python, e exportados em JSON. Kruskal, pré-ordem, 2-opt, força bruta, Held-Karp, Dijkstra e A\* rodam em JavaScript no navegador ([`docs/js/algoritmos.js`](docs/js/algoritmos.js)).

## Estrutura do repositório

```
├── data/
│   ├── pois.csv                  # pontos turísticos (entrada)
│   └── natal_drive.graphml       # malha baixada (cache, gerado; fora do git)
├── src/rota/                     # implementações próprias dos algoritmos
│   ├── caminhos.py               # Dijkstra e A* (heap binário, contagem de nós visitados)
│   ├── arvore.py                 # Union-Find e Kruskal (com registro de cada passo)
│   ├── roteiro.py                # pré-ordem (2-aprox.), 2-opt, força bruta, Held-Karp
│   └── malha.py                  # download com OSMnx e conversão do grafo
├── scripts/exportar.py           # gera os JSON da página em docs/data/
├── notebooks/rota_turistica_natal.ipynb   # análise completa com gráficos
├── tests/test_algoritmos.py      # testes contra o NetworkX
└── docs/                         # página web (GitHub Pages)
    ├── index.html, css/, js/
    ├── vendor/                   # Leaflet 1.9.4
    └── data/*.json               # dados exportados
```

## Como reproduzir

Requer Python 3.10 ou mais recente.

```bash
pip install -r requirements.txt
```

1. Baixe a malha (alguns minutos na primeira vez) e gere os dados da página:

```bash
python scripts/exportar.py
```

2. Rode os testes dos algoritmos:

```bash
python -m pytest tests/
```

3. Abra a análise:

```bash
jupyter notebook notebooks/rota_turistica_natal.ipynb
```

4. Veja a página localmente. Ela precisa ser servida por HTTP, não aberta direto do disco:

```bash
python -m http.server -d docs 8000
```

Depois acesse http://localhost:8000.

**Publicar no GitHub Pages:** em *Settings → Pages → Build and deployment*, escolha *Deploy from a branch*, a branch `main` e a pasta `/docs`.

## Bibliotecas e o papel de cada uma

| Biblioteca | Papel |
|---|---|
| [OSMnx](https://github.com/gboeing/osmnx) | Baixa a malha viária do OpenStreetMap, estima velocidades e tempos de viagem e salva o grafo em GraphML. |
| [NetworkX](https://github.com/networkx/networkx) | Estrutura do grafo vinda do OSMnx e **referência para validar** nosso Dijkstra e nosso Kruskal. Os algoritmos do projeto são implementações próprias. |
| pandas / matplotlib | Tabelas e gráficos do notebook. |
| pytest | Testes automatizados dos algoritmos. |
| [Leaflet](https://github.com/Leaflet/Leaflet) | Mapa interativo da página, com tiles do OpenStreetMap. |

Dados: © colaboradores do [OpenStreetMap](https://www.openstreetmap.org/copyright), licença ODbL.

## Declaração de uso de IA

**Modelo utilizado:** Claude Opus 5.5 (Anthropic), usado pelo Claude Code, um agente de programação que escreve e executa código.

**Em quais etapas e de que forma:**

| Etapa | Uso da IA | Tipo de pedido |
|---|---|---|
| Escolha do tema | Sugeriu cerca de 20 ideias de projeto a partir do enunciado e avaliou se duas delas cumpriam os requisitos. O autor escolheu a rota turística. | "Me dê ideias de projetos" |
| Código Python (`src/`, `scripts/`, `tests/`) | Escreveu as implementações de Dijkstra, A\*, Kruskal, pré-ordem, 2-opt, força bruta e Held-Karp, o script de exportação e os testes automatizados. | "Monte o projeto inteiro: notebook com a análise, script que exporta o JSON, página em HTML/JS e README" |
| Notebook | Escreveu a estrutura, o código das análises e os gráficos. | Mesmo pedido acima |
| Página web (`docs/`) | Escreveu o HTML, o CSS e o JavaScript: mapas, animações e a tradução dos algoritmos para JavaScript. | Mesmo pedido acima |
| Textos (README, aba "Como funciona", notebook) | Escreveu a primeira versão dos textos explicativos e preencheu este README com as informações fornecidas pelo autor. | "Me ajude a editar o README" |
| Configuração e execução | Explicou como instalar, rodar e publicar o projeto (ambiente virtual, GitHub, GitHub Pages) e ajudou a resolver erros no PowerShell. | "Como rodo para testar?", mensagens de erro coladas |
| Vídeo | **Não foi usada IA.** O roteiro, a fala e a gravação são do autor. | — |

**Como o resultado foi verificado e revisado:**

* **Verificações automáticas (escritas com a IA e executadas):**
  * os testes em `tests/` comparam o Dijkstra, o A\*, o Kruskal, a força bruta e o Held-Karp com o NetworkX em grafos aleatórios;
  * o `exportar.py` confere, na malha real, cada distância da matriz com o Dijkstra do NetworkX;
  * o mesmo script verifica que o A\* encontra o mesmo custo que o Dijkstra em todos os pares.
* **Feito pelo autor:**
  * instalou o projeto no próprio computador (Windows, ambiente virtual Python);
  * rodou os testes (`python -m pytest tests/`): 24 passaram e 1 foi pulado porque o grafo sorteado não tinha caminho;
  * gerou os dados reais de Natal com `scripts/exportar.py` e conferiu a saída:
    * maior diferença para o Dijkstra do NetworkX de 0,05 m, que é só arredondamento;
    * nenhuma violação da desigualdade triangular;
    * A\* visitando 28,5% dos nós do Dijkstra;
  * abriu a página localmente e testou as abas;
  * publicou o repositório no GitHub e editou este README.

O autor é responsável por todo o conteúdo entregue e sabe explicar cada parte no vídeo e na demonstração em sala.
