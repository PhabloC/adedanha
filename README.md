# Adedanha

Jogo de Stop no navegador, sem login. Uma pessoa cria a sala, as outras entram com o código. Cabem de 2 a 8 jogadores.

## Como rodar

```bash
npm run install:all
npm run dev
```

Abra `http://localhost:5173`.

## Publicar na Vercel

O site e o servidor do jogo ficam no mesmo projeto da Vercel.

1. No painel da Vercel, abra o projeto e crie um banco Redis, por exemplo pelo Upstash. Conecte esse banco ao projeto. A variável precisa ser a URL do Redis, como `REDIS_URL` ou `KV_URL`.
2. Importe `PhabloC/adedanha`.
3. Deixe o preset **Vite**. O **Root Directory** pode ficar em `./` ou em `client`.
4. Não preencha `VITE_SERVER_URL`. O site fala com o jogo no mesmo endereço.
5. Faça o deploy.

A conexão em tempo real na Vercel cai depois de alguns minutos e o jogo reconecta sozinho. As salas ficam no Redis para os jogadores continuarem a partida.
