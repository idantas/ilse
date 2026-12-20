# Referência

[English](reference.md) · **Português** · [← README](../LEIAME.md)

## Instalar

Rode sem instalar, na pasta do seu projeto:

```bash
npx ilse-design@latest
```

A Ilse está no npm como [`ilse-design`](https://www.npmjs.com/package/ilse-design); precisa do Node.js 18 ou mais novo. Mantenha o `@latest`: sem ele, o `npx` roda uma cópia que já esteja instalada na sua máquina, por mais antiga que seja.

Para deixar o comando disponível, instale uma vez — o mesmo comando atualiza depois:

```bash
npm install -g ilse-design@latest   # instala como `ilse` / `ilse-design`
```

Quando sai uma versão nova, a Ilse avisa ao iniciar, com o comando para atualizar. Cada versão também vira uma [Release no GitHub](https://github.com/idantas/ilse/releases).

## Onde a Ilse abre

Por padrão a Ilse **sobe o seu servidor de dev por trás e fica com a porta de sempre**. Ela roda o seu script `dev` (ou `start`) numa porta escondida — a porta do app + 10000 — e põe o proxy dela na porta do próprio app:

```
localhost:3000  →  Ilse (proxy + barra)  →  localhost:13000  (seu servidor de dev)
```

O navegador continua no mesmo endereço, então o que está preso a ele continua funcionando: o login salvo no navegador, cookies, callbacks de SSO e OAuth, links em e-mails. Nada é escrito no projeto, e funciona em qualquer navegador. Ctrl+C para a Ilse e o servidor de dev juntos; o log do servidor aparece no terminal da Ilse.

- **A porta:** detectada — um `--port` / `-p` no script, senão `server.port` no `vite.config`, senão o padrão do framework (Next 3000, Vite 5173). Na primeira vez em cada projeto a Ilse mostra — *Seu app vai rodar em localhost:5173* — e você escolhe **rodar nessa porta** ou **mudar a porta**. A escolha fica salva por projeto em `~/.ilse/config.json`; `ilse-design --port <n>` muda depois, `--target <n>` vale só para uma execução.
- **Monorepos:** quando o script da raiz é um orquestrador (`turbo dev`, …), a Ilse acha os apps Vite e Next do workspace (`workspaces` no `package.json`, ou `pnpm-workspace.yaml`) e roda o `dev` do próprio app, na pasta dele — o orquestrador não repassaria a porta escondida. Com vários apps, ela pergunta uma vez qual abrir.
- **A porta escondida:** `PORT` para todos, mais `--port` no Next e no Vite (uma flag depois da do script vale mais).
- **Porta já em uso:** a Ilse diz quem está nela (outra `ilse` ou o dev server de outro app) e oferece, da melhor para a pior: uma porta livre que o seu código cita (`.env.example`, `next.config`, `vite.config`, arquivos de auth/middleware, o script dev); parar a outra `ilse` quando o login depende daquela porta; a próxima porta livre — com aviso quando o login aponta para a ocupada; ou uma porta que você digita. A escolha fica salva para este projeto. Os `.env` de verdade nunca são abertos: só os modelos que vão pro git, e só `host:porta` e o nome da variável são guardados. Quando o código não diz, a Ilse pergunta uma vez se o login depende da porta. Ela nunca põe a barra em cima de um servidor que não subiu. Sem terminal para perguntar, ela para e lista as portas que o código cita. A barra só é usada direto na porta do app quando o `vite.config` do projeto carrega `ilse-design/vite`.
- **Já rodando (Next):** o Next só deixa um servidor de dev por pasta. Quando já tem um deste projeto rodando, a Ilse usa ele e avisa numa linha. Se esse servidor parar, a Ilse sobe o próprio atrás do mesmo endereço: recarregue a página.
- **Cookies demais:** o navegador manda todos os cookies de `localhost` para todas as portas, e com alguns apps locais logados eles passam do limite de 16 KB do Node (HTTP 431). O proxy da Ilse e o servidor de dev que ela sobe aceitam até 64 KB; acima disso, ou num servidor que a Ilse não subiu, uma página diz para abrir `127.0.0.1:<porta>` ou limpar os cookies de `localhost`.
- **Endereço separado:** `--separate` numa execução, ou escolha isso na primeira vez. Você roda o servidor de dev e a Ilse abre `localhost:4700`; o que está preso ao endereço original (login, callbacks) fica lá.
- **Ainda não coberto:** um script de dev que sobe vários servidores juntos (todos recebem a mesma `PORT`), apps que precisam de outros serviços do workspace rodando junto, e frameworks que não leem nem `PORT` nem `--port`. Use `--separate` nesses casos.

## Modos

Na primeira vez, a Ilse pergunta como entregar as anotações ao seu agente:

- **Automático** (recomendado): a Ilse chama o seu agente. Nada para colar.
- **Pelo chat do agente (MCP)**: o seu agente puxa as anotações — veja [Conectar seu agente](#conectar-seu-agente-mcp).
- **Área de transferência**: a Ilse copia cada anotação e você cola onde quiser.

## A barra

### Apontar e ajustar

- **3 jeitos de apontar:** clicar num elemento, selecionar texto ou desenhar uma área.
- **Selecionar o pai:** o botão ↰ no card da nota sobe a seleção para o elemento que contém o atual (wrappers de biblioteca do mesmo tamanho são pulados). O nome do elemento no topo do card abre o lugar dele na página: alguns elementos acima, os que estão ao lado e os que estão dentro, com o nome do componente que os renderiza. Passe o mouse numa linha para vê-la na página; clique para selecioná-la. Um clique dentro de um SVG seleciona o `<svg>` inteiro; ⌘-clique (Ctrl-clique) seleciona o elemento exato, como um path de um ícone.
- **Painel de propriedades:** texto, posição (static · relative · absolute · fixed · sticky com X/Y; fora do fluxo o elemento é arrastado para qualquer lugar, ignorando o layout do pai), layout (largura/altura como Fixed · Hug · Fill, fluxo, alinhamento, gap, padding e margin por lado), tipografia (tamanho, peso, altura da linha, alinhamento à esquerda · centro · direita), cores, borda, arredondamento, opacidade e efeitos (sombra, blur, blur do fundo — aparecem quando o elemento tem, o "+" adiciona uma sombra) — com a escala e os tokens do seu projeto. Arraste um valor para os lados para mudá-lo: numa escala ele anda de passo em passo (nunca sai da escala), num número livre (X, Y, largura fixa) ele move o número, Shift ×10, Alt ×0,1; um clique continua abrindo a lista ou deixando digitar.
- **None:** as listas de espaçamento, arredondamento e espessura da borda começam com *None* (zero) — sem padding, cantos retos, sem borda.
- **Borda:** o *+* adiciona e já mostra cor, espessura, estilo e lados; o *−* tira.
- **Aplicar em — só neste ou todos:** quando o elemento faz parte de um componente repetido na página. Com *Todos · N*, os ajustes do painel aparecem em todas as instâncias de uma vez.
- **Editar texto:** elementos de texto ganham um campo *Text* no topo do painel. Texto que vem de variável, prop ou tradução vai para o agente, que muda na origem.
- **Remover um elemento:** *Remove element* no fim do painel, ou ⌘⌫ (Ctrl+⌫) / Delete logo depois de selecionar — o ⌫ sozinho na nota só apaga texto. Depois de mudar algo (texto, um ajuste no painel, uma nota) as teclas só editam: use o botão. Numa lista feita com `.map`, só aquele item sai, a não ser que *Aplicar em* diga todos.
- **Mover de verdade:** arraste para reordenar, ou para dentro e para fora de containers; a página se reorganiza ao vivo. O arraste move o que está selecionado — a célula, não a linha; o título, não o card. Para mover o container, selecione ele antes (↰ ou a árvore).
- **Redimensionar:** arraste as alças, com encaixe na grade.
- **Lápis:** rabisque na página; os traços são lidos e vão junto. Um desenho numa área vazia se ancora no elemento que o contém, e o agente recebe o arquivo dele como num clique.
- **Imagens de referência:** cole ou envie um print ou SVG.

### Revisar a página

- **Scan:** analisa a página inteira e lista problemas de design por categoria — contraste, tipografia, espaçamento, acessibilidade, componentes. Passe o mouse num problema para ver onde ele está.

### Barra e configurações

- **Executar:** envia as anotações pendentes juntas. **Parar:** interrompe o agente; as anotações voltam para pendentes.
- **Progresso ao vivo:** veja cada correção chegar enquanto o agente trabalha.
- **Pausar animações:** congele tooltips, toasts e dropdowns para anotá-los.
- **Hover (painel de propriedades):** quando o elemento selecionado muda no hover (estilos `:hover`, ou um card ou dica que abre), **Ativar hover** deixa ele como se o mouse estivesse em cima. Dá pra levar o mouse até o card e selecioná-lo; o hover fica até **Desativar**, ou até não ter nada selecionado.
- **Ocultar marcadores:** esconde os pontos das anotações na página.
- **Limpar anotações:** apaga todas (clique duas vezes para confirmar).
- **Configurações:** estado da conexão e das anotações, a conta do Claude em uso, **Design System** (cole um `tokens.json` do W3C quando a Ilse não acha seus tokens), **Snap to grid**, **Sons** (um quando um ajuste é aplicado, outro quando algo precisa de você: erro, pergunta, login; ligados por padrão), **Skill do design system** (a skill do seu time para aplicar o design system, de `.claude/skills` no projeto ou `~/.claude/skills`: toda nota pede ao agente que a use; notas com texto passam a ir para o agente completo, valores do painel continuam no caminho rápido; scripts da skill não rodam, porque o agente da Ilse não usa terminal; a escolha fica em `.git/ilse/state.json`), **Conectar agente** (MCP), **Logs**, **Memória do projeto** ([o que mostra](how-it-works.pt-BR.md#memória-do-projeto)), **Atalhos de teclado** e **Idioma** (inglês / português, detectado automaticamente).

### Atalhos de teclado

Também em Configurações → **Atalhos de teclado**, e no tooltip de cada controle que tem um. Teclas simples nunca disparam enquanto você digita num campo.

| Teclas | O que faz |
|---|---|
| `V` | Alterna entre selecionar elementos e usar a página |
| `I` `I` | Traz a barra de volta ao lugar padrão (depois de arrastá-la para fora da vista) |
| `Esc` | Fecha o que estiver por cima (nota, scan, configurações) e, por fim, a barra |
| `⌘`-clique (`Ctrl`-clique) | Seleciona o elemento exato dentro de um SVG |
| `⌘↵` (`Ctrl+Enter`) | Envia a nota |
| `⌘⌫` / `Delete` | Remove o elemento recém-selecionado (sem nada mudado ainda) |
| `⌘Z` / `⇧⌘Z` | Desfazer / refazer: um passo do rascunho ou a última mudança aplicada |
| Lápis: `↵` · `⌘Z` · `Esc` | Conclui o desenho · desfaz o último traço · descarta |

Todo prompt leva `ilse · annotation <id> · <Componente> · <arquivo>`, então correções antigas são fáceis de achar no histórico do seu agente.

## CLI

```bash
ilse-design                 # sobe seu servidor de dev por trás da Ilse, na porta de sempre, e escuta
ilse-design --separate      # nesta execução: abre num endereço separado (localhost:4700); você roda o servidor de dev
ilse-design --same-port     # nesta execução: o endereço de sempre, mesmo que o setup tenha escolhido o separado
ilse-design --port 5173     # a porta em que o seu app roda, salva para este projeto
ilse-design --target 3000   # porta do servidor de dev, se a detecção falhar
ilse-design --proxy-port 4800
ilse-design --no-open       # não abre o navegador
ilse-design --mode mcp      # modo MCP só nesta execução
ilse-design --inject        # põe <Ilse /> no seu layout em vez de usar o proxy
ilse-design --reset         # responde de novo as perguntas do setup (modo, onde a Ilse abre)
ilse-design --account       # escolhe de novo a conta do Claude deste projeto
ilse-design changes         # o que a Ilse mudou e ainda não foi commitado
ilse-design ds              # escreve o design system do projeto em .ilse/ds/DESIGN.md, sem IA (Pro adiciona tokens.json, registry.json)
ilse-design bookmarklet     # o bookmarklet que põe a barra em qualquer página local
ilse-design login           # Ilse Pro: conecta esta máquina à sua conta (abre o navegador)
ilse-design logout          # Ilse Pro: desconecta esta máquina
```

Isso supõe a instalação global. Sem ela, use `npx ilse-design@latest` no lugar de `ilse-design`. O comando também existe como `ilse`.

**Variáveis de ambiente**, principalmente para comparar execuções:

| Variável | Efeito |
|---|---|
| `ILSE_DEBUG=1` | Mostra prompts, modelos, tokens e cache por execução |
| `ILSE_MODEL=<modelo>` | Um modelo para tudo |
| `ILSE_QUICK=0` | Sem o degrau rápido |
| `ILSE_HISTORY=0` | Sem o histórico da Ilse no prompt |
| `ILSE_CHECK=off` | Sem as checagens do projeto depois de uma mudança; `types` roda só o typecheck |
| `ILSE_SCREENSHOT=0` | O agente não confere o próprio trabalho na tela (sem `ilse_screenshot`) |
| `ILSE_COMPONENT_CARD=0` | Sem a ficha do componente |
| `ILSE_RESUME=1` | Retoma a sessão do agente entre lotes |
| `ILSE_UNDO_SAVE=0` | Histórico de desfazer só em memória (some quando o `ilse` para) |
| `ILSE_AGENT_USER_CONTEXT=1` | Deixa o agente carregar seu `CLAUDE.md` pessoal e memória |

## Checagens do projeto

Depois de cada mudança a Ilse roda o typecheck do projeto e os testes que cobrem os arquivos alterados, e o agente corrige o que a mudança quebrou ([como funciona](how-it-works.pt-BR.md#passar-no-ci)). Ela acha tudo sozinha: `tsc` quando existe um `tsconfig.json`, e `vitest` ou `jest` pelo `package.json`. Para apontar outro caminho, no `.ilserc.json`:

```json
{
  "check": {
    "typecheck": "pnpm typecheck",
    "test": "pnpm test --",
    "timeoutMs": 180000
  },
  "protected": [
    { "path": "components/ui/**", "note": "cópia do protótipo — mude com um patch em scripts/prototype/patches/" },
    "src/generated/**"
  ]
}
```

- `typecheck`: um comando cuja saída se lê como a do `tsc`, ou `false` para pular.
- `test`: um comando que recebe os arquivos alterados no fim; só o código de saída é lido. `false` pula os testes.
- `timeoutMs`: por comando (padrão 3 minutos). Uma checagem que estoura o tempo é pulada, não reprovada.
- `protected`: globs, ou `{ path, note }`. O agente é avisado para não editá-los (com a nota), e uma edição ali volta para ele corrigir.

`ILSE_CHECK=off` desliga tudo; `ILSE_CHECK=types` mantém só o typecheck. O journal registra quanto tempo as checagens levaram e quantos problemas acharam — nunca quais.

## Logs

Barra → Configurações → **Logs** copia o journal da sessão em Markdown ou JSON (também salvo em `~/.ilse/logs/`). Para cada anotação: o caminho que ela tomou (troca sem IA, rápido, agente ou MCP, e o modelo), se foi localizada, quanto tempo você levou para escrever, uma linha do tempo (na fila → agente começou → primeira edição → resolvida), se você desfez, e para cada execução do agente os turnos, ferramentas, tokens e custo.

Ele nunca registra o texto da nota, prompts, código nem caminhos de arquivo.

## Ilse Pro: entrar

`ilse login` mostra um código e abre o site da Ilse; confirme lá e o Pro liga na próxima vez que a Ilse rodar. Nada de chave pra copiar. Se a sua conta tem o Pro e ele ainda não está na máquina, o `ilse login` instala na hora. Entrar pela barra (Configurações → Contas → Ilse Pro) faz o mesmo. Sem a Ilse instalada global, rode `npx ilse-design@latest login`.

`ilse upgrade` instala ou atualiza o Pro: baixa com o acesso desta máquina, confere que foi assinado pela Ilse (pacote que não passa não é instalado) e coloca em `~/.ilse/pro/<versão>/`, com `~/.ilse/pro/current` apontando pra ele. As versões anteriores ficam lá. Quando sai um Pro mais novo, o terminal avisa ao abrir a Ilse; nada se instala sozinho. Um Pro lançado depois do fim das atualizações da sua licença não é instalado, nem liga.

- **Uma máquina por vez.** Entrar em outra máquina desconecta a primeira; ela descobre na próxima checagem diária.
- **O que é enviado.** Conectada, uma vez por dia: as versões instaladas da Ilse e do Pro, com o token desta máquina — pra sua área mostrar e avisar de atualização. Nada do seu projeto. (Só a conta do dono da Ilse manda também quantas anotações por dia e quantos projetos — só contagens, nunca nomes ou caminhos.) `ilse logout` para.
- **Offline.** A licença é conferida na sua máquina e renova nessa checagem diária; o Pro só pausa depois de 30 dias sem falar com o site.
- **Acesso com prazo** (cupom de teste). Quando acaba, o Pro desliga, mesmo com a Ilse aberta; a Ilse grátis continua. O terminal e a barra avisam, com os links pra assinar ou falar com a gente. A máquina continua conectada: se você assinar, o Pro volta em até duas vezes que a Ilse abrir, sem entrar de novo.
- Arquivos: `~/.ilse/account.json` (acesso), `~/.ilse/license` (licença assinada), `~/.ilse/install-id` (um id aleatório desta instalação, sem ligação com você ou com o hardware).

## Conectar seu agente (MCP)

Para trabalhar pelo chat do agente, instale a Ilse nos seus agentes uma vez:

```bash
ilse mcp install              # pergunta em quais dos encontrados: claude-code, claude-desktop, cursor, codex, gemini
ilse mcp install cursor       # só um
ilse mcp install --print      # mostra o que mudaria, sem mudar nada
ilse mcp uninstall            # tira de novo
```

Cada agente recebe a ponte `ilse-mcp`, que acha sozinha a `ilse` rodando no projeto do agente. Só a entrada da Ilse é mexida; um arquivo de configuração que não abre fica como está. Instalada, toda conversa nova conhece as regras da Ilse — inclusive chamar `ilse_changes` antes de commitar, para as edições feitas pela Ilse não parecerem de estranhos. Depois rode `ilse-design --mode mcp` no projeto. (Configurações da barra → **Conectar agente** continua mostrando os blocos para colar à mão.)

No começo de uma conversa, inicie a observação uma vez:

- **Claude Code:** `/mcp__ilse__watch`
- **Claude Desktop:** escolha **watch** nos prompts da Ilse, no menu de anexos (+)
- **Qualquer agente:** diga "Observe as anotações da Ilse."

O agente então espera, recebe, edita, responde e espera de novo. Agentes de chat não observam para sempre: depois de uma pausa longa ele pode parar — é só pedir de novo, ou usar o modo automático.

O endpoint roda em `localhost`, protegido por um token em `~/.ilse/token`. No Claude Desktop o bloco usa o `ilse-mcp`, uma pequena ponte para a Ilse em execução.

## Qual conta do Claude a Ilse usa

O Claude Code guarda um login por diretório de configuração (`CLAUDE_CONFIG_DIR`), então uma máquina pode ter uma conta pessoal e uma de trabalho lado a lado. A Ilse encontra as que estão logadas (`~/.claude`, qualquer `~/.claude-*` e diretórios definidos no perfil do seu shell) e, quando há mais de uma, pergunta qual usar neste projeto:

```
Which Claude account should Ilse use in this project?
● voce@gmail.com · Pro                     ~/.claude
○ voce@empresa.com · Team (Empresa)        ~/.claude-empresa
```

A escolha fica salva por projeto em `~/.ilse/config.json` (nunca no repositório) e aparece na linha de início e nas configurações da barra. `ilse-design --account` pergunta de novo. Para adicionar uma conta, faça login uma vez com um diretório próprio: `CLAUDE_CONFIG_DIR=~/.claude-trabalho claude`.

## Na porta do seu app: plugin Vite

Com `--separate`, o proxy dá ao seu app um segundo endereço, `localhost:4700`, e o que está preso ao original fica lá: a sessão de login salva no navegador, callbacks de OAuth, links em e-mails. Com o plugin Vite a barra vem do próprio servidor de dev, e você continua no endereço de sempre.

```bash
npm install -D ilse-design
```

```ts
// vite.config.ts
import { ilse } from "ilse-design/vite";

export default defineConfig({
  plugins: [react(), ilse()],
});
```

Rode `ilse-design` como sempre: ele vê que a barra já está na página, pula o proxy e mostra o endereço do seu servidor de dev.

- Só no `vite dev` — o build de produção nunca o inclui.
- A barra vem da Ilse em execução, então sempre bate com a versão do CLI. Enquanto a Ilse não está rodando, a página carrega um script vazio e o Vite avisa uma vez; suba a Ilse e recarregue.
- `ilse({ port: 4748 })` se a Ilse estiver em outra porta (a linha de início mostra `ws://localhost:<porta>`).
- Para ligar só quando quiser, condicione: `plugins: [react(), ...(process.env.ILSE ? [ilse()] : [])]`.

**Sem instalar o pacote** — um monorepo, ou um projeto que não deve depender da Ilse — o mesmo cabe em poucas linhas no `vite.config.ts`, apontando para a Ilse em execução (porta 4747):

```ts
import type { Plugin } from "vite";

const ilseToolbar: Plugin = {
  name: "ilse-toolbar",
  apply: "serve",
  transformIndexHtml: () => [{ tag: "script", attrs: { src: "/__ilse/toolbar.js", defer: true }, injectTo: "body" }],
};

export default defineConfig({
  plugins: [react(), ilseToolbar],
  server: { proxy: { "/__ilse": "http://127.0.0.1:4747" } },
});
```

Mantenha o script no endereço do próprio app, como acima, em vez de carregar `http://localhost:4747/__ilse/toolbar.js` direto: um service worker (MSW, PWAs) pode derrubar requisições para outra porta local.

## Qualquer página local: bookmarklet ou extensão do Chrome

Sem proxy e nada no projeto, nem dependência de dev: o próprio navegador põe a barra na página, no endereço de sempre. Qualquer framework.

**Bookmarklet.** Com o `ilse-design` rodando, abra `http://localhost:4747/__ilse/bookmarklet` e arraste o botão para a barra de favoritos (`ilse-design bookmarklet` mostra o link e o código). Na página do seu app, clique no favorito. Um recarregamento completo tira a barra; clique de novo.

**Extensão do Chrome** *(experimental — ainda não está na Chrome Web Store, testada só de forma automatizada)*. Liga a barra por site e a traz de volta a cada recarregamento. Carregue uma vez:

1. Ache a pasta. Com a Ilse instalada globalmente (`npm install -g ilse-design@latest`), ela vem dentro do pacote — mostre o caminho com:
   ```bash
   echo "$(npm root -g)/ilse-design/extension"
   ```
   Ou use a pasta `extension/` de um clone deste repositório.
2. No Chrome, abra `chrome://extensions`, ligue o *Modo do desenvolvedor*, clique em *Carregar sem compactação* e escolha essa pasta.
3. Na página do seu app, com o `ilse` rodando, clique no ícone da Ilse — o selo mostra **ON**. Clique de novo para desligar.

Depois de atualizar a Ilse, clique em *Recarregar* no card da extensão em `chrome://extensions` para pegar a versão nova.

Os dois só funcionam em páginas `localhost`. Eles buscam a barra na Ilse em execução e a rodam na página sem nenhuma requisição de rede, então um service worker (MSW, PWAs) não consegue derrubá-la. Uma página com Content-Security-Policy restrita ainda pode bloqueá-los; nesse caso use o proxy, que remove esse cabeçalho.

**Menu do botão direito** (extensão do Chrome): numa página local, clique com o botão direito em qualquer elemento → **Abrir com a Ilse** abre a barra já com o card nesse elemento e liga a Ilse naquele site.

## Sem o proxy: `<Ilse />` no seu layout

Se o proxy atrapalhar e seu app não usa Vite — por exemplo, callbacks de login presos à porta de dev no Next.js:

```bash
npm install -D ilse-design
```

```tsx
// app/layout.tsx (Next.js) ou o componente raiz (Vite)
import { Ilse } from "ilse-design/react";

export default function RootLayout({ children }) {
  return (
    <html>
      <body>
        {children}
        <Ilse />
      </body>
    </html>
  );
}
```

Em produção ele não renderiza nada. Rode `ilse-design` como sempre e ele pula o proxy.

Versões antigas da Ilse sempre escreviam o `<Ilse />` no layout. Por isso, quando ela acha um que não foi marcado como escolha sua, remove e usa a barra sem mexer no projeto. Para manter o seu, rode uma vez com `--inject` (fica guardado em `.git/ilse/state.json`, fora dos arquivos do projeto).

## Compatibilidade

| Framework | Status |
|---|---|
| Next.js 13+ (App e Pages Router) | ✓ testado no 15 e no 16 |
| Vite + React | ✓ testado no Vite 7 / React 19 |
| Create React App, Remix, Astro + React | deve funcionar, não testado de novo |

| Agente | Como a Ilse usa |
|---|---|
| Claude Code | roda `claude -p` (automático) ou via MCP |
| Cursor | roda o `cursor-agent` (automático) ou via MCP |
| Codex, Gemini CLI | roda a CLI (automático), ainda não testado de ponta a ponta |
| Qualquer outro | área de transferência |
