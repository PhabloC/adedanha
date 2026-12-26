# Adedanha

Jogo de Stop no navegador, sem login. Uma pessoa cria a sala, as outras entram com o código. Cabem de 2 a 8 jogadores.

## Como rodar

```bash
npm run install:all
npm run dev
```

Abra `http://localhost:5173`.

## Publicar

O site fica na Vercel. O servidor do jogo fica em um host que mantém o processo ligado, como Render, Railway ou Fly.io, porque as salas ficam na memória.

### 1. Servidor

No host do servidor, use a raiz do repositório.

- Install: `cd server && npm install`
- Start: `cd server && npm start`
- Health check: `/health`

Variável de ambiente:

```bash
CLIENT_ORIGIN=https://seu-jogo.vercel.app
```

Se ainda não tiver o endereço da Vercel, suba o servidor primeiro, copie a URL HTTPS e volte aqui depois do próximo passo. Pode colocar mais de um endereço, separados por vírgula.

### 2. Vercel

Importe `PhabloC/adedanha` e publique só o `client`.

- Root Directory: `client`
- Include files outside the Root Directory: ligado
- Framework: Vite
- Build Command: `npm run build`
- Output Directory: `dist`
- Install Command: `npm install`

Variável de ambiente, marcada para Production e Preview:

```bash
VITE_SERVER_URL=https://seu-servidor.exemplo
```

Use a URL HTTPS do servidor, sem barra no final. Depois de salvar, faça um novo deploy: o Vite grava esse endereço no site na hora do build.

Quando a Vercel gerar a URL do jogo, coloque essa URL em `CLIENT_ORIGIN` no servidor e reinicie o serviço.
