# Treinador de Xadrez

Uma app para aprender a pensar dois ou três lances à frente: jogas contra um bot e um
treinador avisa-te antes dos erros graves, explica cada lance e mostra-te simulações do
que aconteceria. Instala-se no iPhone como uma app (PWA) e funciona offline.

## Usar dentro do claude.ai (sem chave de API, sem custos)

A forma mais simples de usar o treinador é como Artifact do claude.ai. A
explicação com IA usa o teu próprio plano Claude (a capability `sample`), por
isso não precisas de chave da API nem de Cloudflare. Na primeira explicação o
claude.ai pede-te autorização.

```bash
npm install
npm run build:artifact   # gera artifact/ (página + motor Stockfish)
```

A pasta `artifact/` é publicada com a ferramenta Artifact do Claude Code
(index.html mais os ficheiros css/, js/ e engine/ ao lado).

## Como funciona

A regra principal: **a verdade vem do motor, a explicação vem depois.**

| Camada | Onde corre | O que faz |
|---|---|---|
| Stockfish 18 (WebAssembly) | No teu dispositivo | Avaliação ao vivo, melhores linhas e o bot |
| Detetores táticos (`web/js/coach/tactics.js`) | No teu dispositivo | Peças penduradas, ameaças, garfos, cravadas e mates, com lógica exata |
| Revisão de lances (`web/js/coach/review.js`) | No teu dispositivo | Classifica o lance pela perda de probabilidade de vitória e explica o porquê |
| Claude (opcional) | Cloudflare Worker (`worker/`) | Transforma os factos verificados numa lição curta |

Tudo menos o Claude corre no browser, por isso a app funciona sem internet e sem custos.
O Claude nunca analisa a posição sozinho (os LLMs calculam xadrez mal): recebe a avaliação
do motor e os factos dos detetores e só os explica. A chave da API fica guardada como
segredo na Cloudflare e nunca chega ao browser.

## Funcionalidades

- **Jogar contra o bot** em 6 níveis (de ~800 a ~2500, valores aproximados).
- **Aviso antes de um erro grave**: a app pergunta "tens a certeza?" e diz o tipo de
  problema sem dar a solução.
- **Revisão de cada lance**: Melhor / Excelente / Bom / Imprecisão / Erro / Erro grave, com
  probabilidade de vitória antes e depois e o motivo concreto.
- **Pausa depois dos teus erros**, com a opção de tentar outra vez.
- **Simulações**: melhor lance, "ver o castigo", qualquer linha do motor e o modo
  **"E se eu jogar…?"**.
- **Pistas graduais**: aviso, pista, segunda pista, solução.
- **Explicar com IA** (opcional): cada explicação fica guardada no dispositivo, por isso
  pedir a mesma explicação duas vezes não custa nada.

## Custos

A app e o alojamento são gratuitos (Cloudflare Workers, plano gratuito). O único custo
possível é a API do Claude, e só quando carregas em "Explicar com IA":

- Cada explicação usa cerca de 700 tokens de entrada e algumas centenas de saída. Com o
  Claude Opus 5.5 (4 USD / 20 USD por milhão de tokens) isso dá **cerca de 1 cêntimo por
  explicação**, ou seja, cerca de 100 explicações por euro.
- O pior caso por pedido está limitado (máximo de 2000 tokens de saída, cerca de 4 cêntimos).
- Para gastar ainda menos, muda `COACH_MODEL` para `claude-haiku-4-5` em `wrangler.jsonc`
  (cerca de 4 a 5 vezes mais barato, explicações um pouco menos cuidadas).
- **Define um limite de gastos mensal na consola da Anthropic** (ver abaixo). É a proteção
  definitiva: a partir desse valor a API deixa de responder e a app continua a funcionar
  sem a IA.

## Instalar

### 1. Criar a chave da API da Anthropic (opcional, para a IA)

1. Cria conta em https://console.anthropic.com
2. Em **Billing**, compra créditos (o valor mínimo é pequeno; 5 USD dão para centenas
   de explicações).
3. Em **Limits**, define um limite de gastos mensal baixo (por exemplo 5 USD).
4. Em **API Keys**, cria uma chave e copia-a (começa por `sk-ant-`). Guarda-a bem: só a
   vês uma vez.

### 2. Publicar na Cloudflare (gratuito)

**Opção A, sem instalar nada (pelo site da Cloudflare):**

1. Cria conta em https://dash.cloudflare.com
2. Vai a **Workers & Pages → Create → Import a repository**, liga o GitHub e escolhe este
   repositório e o branch.
3. Comando de build: `npm run build`. Comando de deploy: `npx wrangler deploy`.
4. Depois do primeiro deploy, no Worker vai a **Settings → Variables and Secrets** e
   adiciona dois secrets:
   - `ANTHROPIC_API_KEY`: a tua chave.
   - `COACH_ACCESS_CODE`: uma palavra-passe à tua escolha. Impede que outras pessoas que
     descubram o endereço gastem os teus créditos.
5. O endereço da app aparece no painel (algo como `treinador-de-xadrez.<conta>.workers.dev`).

**Opção B, pelo terminal** (precisa do Node.js 20 ou superior):

```bash
npm install
npx wrangler login
npm run deploy
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put COACH_ACCESS_CODE
```

### 3. Instalar no iPhone

1. Abre o endereço da app no **Safari**.
2. Toca em **Partilhar → Adicionar ao ecrã principal**.
3. Abre a app pelo ícone. Na primeira vez, em "Novo jogo → Ajudas", escreve o código do
   treinador IA (fica guardado no iPhone).

A partir daí abre em ecrã inteiro e funciona offline (sem internet, só a IA fica
indisponível).

## Desenvolvimento

```bash
npm install
cp .dev.vars.example .dev.vars   # opcional: chave para testar a IA localmente
npm run dev                      # http://localhost:8787
npm test                         # detetores, revisão de lances e Worker
```

Os detetores táticos são testados com posições FEN conhecidas (garfo de cavalo, mate do
pastor, peça cravada, mate de corredor, peça deixada sem defesa, etc.).

## Estrutura

```
web/                     # a app (estática)
├── index.html, manifest.webmanifest, sw.js, icons/
├── css/                 # estilos e peças (SVG cburnett)
└── js/
    ├── main.js          # fluxo do jogo e do treinador
    ├── engine.js        # wrapper UCI do Stockfish num Web Worker
    ├── board.js         # tabuleiro interativo com setas e animações
    ├── coach/
    │   ├── tactics.js   # detetores táticos exatos (SEE, garfos, cravadas, mates)
    │   └── review.js    # classificação de lances e factos explicativos
    └── vendor/chess.js  # regras do xadrez (chess.js, BSD-2)
worker/                  # Cloudflare Worker: serve a app + /api/coach/*
scripts/build.mjs        # gera dist/ (app + Stockfish + service worker)
test/                    # testes (node --test)
```

## Próximas fases

3. Importar as partidas do Lichess (API pública) e analisá-las depois de jogadas.
4. Transformar os teus erros em puzzles com repetição espaçada.

## Licenças de terceiros

- Stockfish.js: GPLv3. Copiado do pacote npm `stockfish` no build, com a licença
  (`engine/COPYING.txt`) incluída.
- chess.js: BSD-2-Clause.
- Peças SVG: Colin M.L. Burnett (cburnett), GPLv2+ / BSD / GFDL, via chessground.

## Separador de treino

- **Táticas por tema**: `web/data/puzzles.json`, cerca de 6700 puzzles selecionados da
  [base de dados pública de puzzles do Lichess](https://database.lichess.org/#puzzles)
  (CC0), com rating entre 600 e 2000. Para regenerar: `scripts/select-puzzles.py`
  (precisa de `pip install zstandard` e do ficheiro `lichess_db_puzzle.csv.zst`).
- **Aberturas**: `web/data/openings.json`, gerado por `node scripts/build-openings.mjs`
  a partir de [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- **Finais**: posições clássicas em `web/js/train.js`, verificadas com o Stockfish.
- **Plano recomendado**: cruza os tipos e fases dos erros das últimas 10 partidas com os
  resultados dos puzzles. Os dados ficam no `localStorage` do browser.
