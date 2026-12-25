# Galo Lógico

Puzzle de lógica para o telemóvel: 9 peças (círculo, triângulo e quadrado em vermelho, azul e amarelo) num tabuleiro 3×3. Cada nível traz no máximo 9 cartas de pistas desenhadas (posições exatas, desenhos soltos que podem estar rodados, e cartas de "isto nunca acontece") e só há uma forma de pôr as peças que cumpre todas.

- 4 dificuldades (Fácil, Médio, Difícil, Mestre) com níveis sem fim.
- Os puzzles são gerados no próprio telemóvel e são sempre iguais para o mesmo nível, por isso dá para comparar o "Difícil nº 7" com outra pessoa.
- Funciona offline e pode ir para o ecrã principal como uma app.
- Não usa servidor nem IA para jogar: é só HTML, CSS e JavaScript.

## Como funciona

- `logic.js`: regras, tipos de pistas (com o texto em português) e gerador. Escolhe uma solução ao acaso, junta pistas verdadeiras até restar uma única disposição das 9! = 362 880 possíveis, retira as redundantes e garante que nunca há mais de 9.
- `worker.js`: corre o gerador fora da thread principal para o ecrã não congelar.
- `app.js`, `style.css`, `index.html`: a interface (tocar ou arrastar peças, riscar pistas, Verificar, Ajuda, temporizador, progresso guardado em `localStorage`).
- `sw.js`, `manifest.webmanifest`, `icons/`: instalação como app e modo offline.

## Publicar no GitHub Pages

Settings → Pages → *Build and deployment* → Source: **Deploy from a branch** → Branch: `galo-logico` / `(root)` → Save. Ao fim de um minuto fica em `https://<utilizador>.github.io/<repositório>/`.

## Treinador de Xadrez (`xadrez/`)

A pasta `xadrez/` é a versão compilada do Treinador de Xadrez, publicada no mesmo site em `.../xadrez/`, com o seu próprio service worker. Não a edites à mão: o código está no branch `claude/chess-analyzer-realtime-tips-av4mmi`. Para atualizar, corre lá `npm ci && npm run build` e substitui `xadrez/` pelo conteúdo de `dist/`.

As caches dos dois service workers partilham a mesma origem, por isso cada um só apaga as que têm o seu prefixo (`galo-logico-` e `xadrez-`).

## Testar localmente

```bash
python3 -m http.server 8000
# abrir http://localhost:8000
```

```bash
node -e "const L=require('./logic.js'); const p=L.generate('mestre',1); console.log(L.countSolutions(p)); p.clues.forEach(c=>console.log(L.plainText(c.text)))"
```
