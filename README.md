<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/docs/hero-light.svg">
    <img src="assets/docs/hero.svg" alt="Carteira Pix Bot — sua carteira Pix no Discord" width="900">
  </picture>
</p>

<h1 align="center">Carteira Pix Bot</h1>

<p align="center">Sua carteira Pix, dentro do Discord.<br>Depósitos com QR Code, saques, extrato e notificações em uma interface privada.</p>

<p align="center">
  <img src="assets/docs/badge-license.svg" alt="Licença declarada: MIT">
  <img src="assets/docs/badge-version.svg" alt="Versão 1.0.0">
  <img src="assets/docs/badge-language.svg" alt="TypeScript">
  <img src="assets/docs/badge-database.svg" alt="MongoDB com transações">
</p>

<p align="center">
  <a href="#instalação">Instalação</a> ·
  <a href="#configuração">Configuração</a> ·
  <a href="#prévias">Prévias</a> ·
  <a href="#arquitetura">Arquitetura</a> ·
  <a href="#http-e-webhooks">Webhooks</a> ·
  <a href="#operação-e-conciliação">Operação</a>
</p>

## O que o bot faz

- Cria carteiras vinculadas ao usuário do Discord, com chave Pix e consentimento.
- Gera cobranças Pix com QR Code e código copia e cola.
- Personaliza o QR com degradê, logo integrada e módulos arredondados, pontilhados ou quadrados.
- Permite enviar Pix, sacar para uma chave salva e consultar o histórico.
- Oferece saque automático por preferência da carteira, sujeito a saldo e limites.
- Confirma depósitos por webhook assinado e consulta periódica ao provedor.
- Envia avisos de recebimento por DM e/ou webhook do Discord, conforme a configuração da carteira.

Os painéis usam Components V2 do discord.js e respostas efêmeras. Notificações por DM ou webhook são envios separados, controlados pelas preferências do usuário.

<picture>
  <source media="(prefers-color-scheme: light)" srcset="assets/docs/stack-light.svg">
  <img src="assets/docs/stack.svg" alt="Stack: Node.js, TypeScript, discord.js, MongoDB, Express e ZPay" width="760">
</picture>

## Prévias

<p align="center">
  <img src="previews/recibo.png" alt="Recibo demonstrativo do Carteira Pix Bot com fundo preto, valor em degradê prata e logo Pix branca" width="760">
</p>

<p align="center">
  <a href="previews/pagamento.png">Prévia do pagamento</a> ·
  <a href="previews/qrcode-rounded.png">QR arredondado</a> ·
  <a href="previews/qrcode-dots.png">QR pontilhado</a> ·
  <a href="previews/qrcode-square.png">QR quadrado</a>
</p>

As imagens usam dados fictícios, sem valor financeiro. Cores, estilo e tamanho da logo podem ser ajustados pelo `.env`, conforme a seção [QR Code e recibo](#qr-code-e-recibo).

## Instalação

Use **Node.js 22.12 ou superior** e npm, uma aplicação no Discord Developer Portal, credenciais ZPay e **MongoDB com suporte a transações**. Para o banco, use Atlas ou um replica set; MongoDB standalone é recusado na inicialização financeira.

Convide a aplicação com os escopos `bot` e `applications.commands`. O cliente utiliza o intent `Guilds`; envio de anexos e uso de emojis devem ser permitidos nos locais em que esses recursos forem usados.

Na pasta do projeto:

```sh
npm ci
```

Copie o arquivo de exemplo e preencha suas credenciais localmente:

```powershell
# PowerShell
Copy-Item .env.example .env
```

```sh
# Linux / macOS
cp .env.example .env
```

Prepare `DISCORD_TOKEN`, `CLIENT_ID`, `MONGODB_URI` e as variáveis ZPay descritas abaixo. Em seguida:

```sh
npm run build
npm run register
npm start
```

`npm run register` compila antes de registrar os comandos. Com `GUILD_ID`, o registro é específico daquela guild; sem ele, é global e a propagação pode demorar. O bot também tenta atualizar os comandos quando recebe o evento de pronto do Discord.

O HTTP inicia após o login do bot. Com os padrões de configuração, consulte `http://127.0.0.1:3452/`. A porta `3452` é a porta interna do processo; para receber callbacks externos, configure uma URL HTTPS no provedor e encaminhe o caminho do webhook para essa porta.

### MongoDB local com replica set

Para desenvolvimento, uma instância local também precisa ser inicializada como replica set. Exemplo, com MongoDB e `mongosh` instalados, usando um diretório de banco próprio:

```sh
mongod --replSet rs0 --bind_ip 127.0.0.1 --port 27017 --dbpath ./mongo-dev
```

Em outro terminal, inicialize o conjunto uma única vez:

```sh
mongosh --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27017"}]})'
```

Crie `mongo-dev` antes de iniciar o servidor e mantenha os dados locais fora do controle de versão. Use uma URI compatível com o conjunto, por exemplo `mongodb://127.0.0.1:27017/aetherpay?replicaSet=rs0`. Para Atlas, use a URI fornecida pelo cluster e configure o acesso de rede e o usuário do banco.

## Comandos no Discord

| Comando | Função |
|:--|:--|
| `/carteira` | Abre o painel; permite criar carteira, gerar Pix, enviar, sacar, trocar chave, ver histórico e ajustar preferências. |
| `/pix valor:25.00` | Gera uma cobrança de R$ 25,00 para uma carteira existente, respeitando os limites do provedor. |
| `/historico` | Mostra as últimas 15 transações da carteira. |

Saldo, saque e envio são ações do painel `/carteira`. Os tipos de chave aceitos são CPF, CNPJ, e-mail, telefone e chave aleatória.

## Configuração

As variáveis são carregadas por `src/config/env.ts`, via dotenv. Nunca publique o arquivo `.env`, URIs com credenciais ou tokens de webhook do Discord.

### Discord e provedor

| Variável | Padrão | Uso |
|:--|:--|:--|
| `DISCORD_TOKEN` | — | Obrigatória na inicialização e no registro dos comandos. Token do bot. |
| `CLIENT_ID` | — | Obrigatória. ID da aplicação Discord. |
| `GUILD_ID` | vazio | Opcional. Guild para registro rápido de comandos. |
| `PAYMENT_PROVIDER` | `zpay` | Provedor selecionado; somente ZPay está implementado. |
| `ZPAY_CLIENT_ID` | vazio | Credencial necessária para operar pagamentos e saques. |
| `ZPAY_CLIENT_SECRET` | vazio | Segredo necessário para operar pagamentos e saques. |
| `ZPAY_API_URL` | `https://zpaysolution.com/api/v1` | URL completa do SDK ZPay, incluindo `/api/v1`. |
| `ZPAY_ACCOUNT_TYPE` | `white` | Modelo de estimativa de tarifa: `white` ou `black`, conforme a conta. |
| `ZPAY_WEBHOOK_SECRET` | vazio | Segredo HMAC das notificações recebidas da ZPay. Sem ele, o POST retorna `503`. |

Use `ZPAY_CLIENT_ID` e `ZPAY_CLIENT_SECRET`; as antigas variáveis `ZPAY_API_KEY` e `ZPAY_WALLET_ID` não configuram o provider atual. O segredo de assinatura é `ZPAY_WEBHOOK_SECRET`.

### Banco, rede e apresentação

| Variável | Padrão | Uso |
|:--|:--|:--|
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/aetherpay` | Conexão com Atlas ou replica set. A URI padrão pressupõe um servidor local já configurado com transações. |
| `MONGODB_OFFLINE` | `false` | `true` habilita apenas navegação sem banco; operações financeiras ficam indisponíveis. |
| `PORT` | `3452` | Porta HTTP do Express. |
| `WEBHOOK_PATH` | `/webhook/zpay` | Caminho do POST de eventos do provedor. |
| `WITHDRAW_MIN_CENTS` | `1000` | Saque mínimo em centavos; o limite do provider também se aplica. |
| `AUTO_WITHDRAW_THRESHOLD_CENTS` | `2000` | Limiar em centavos do saque automático, combinado com os mínimos de saque e do provider. |
| `EMOJI_COLOR` | `#FFFFFF` | Cor utilizada na preparação dos emojis. |
| `BRAND_COLOR` | `#FFFFFF` | Cor de destaque da interface do bot. |

**Modo offline não movimenta dinheiro e não usa arquivo como fallback financeiro.** A criação e atualização de carteiras, depósitos e saques exigem banco disponível. Cache e armazenamento temporário em memória não substituem a persistência no MongoDB.

### Valores, limites e tarifas

Os valores financeiros são tratados como inteiros em **centavos**. No adapter ZPay, cobranças têm mínimo de R$ 5,00 e máximo de R$ 200,00; o total com repasse de tarifa também deve caber nesse teto. O saque padrão mínimo é R$ 10,00, sujeito ao mínimo do provider.

As estimativas de tarifa estão implementadas em `src/services/providers/zpay.ts`: no modelo `white`, R$ 0,50 até R$ 100,00 e R$ 0,50 + 1% acima disso; no modelo `black`, R$ 1,50 + 6%, com arredondamento para cima da parcela percentual em centavos. Confira as condições da sua conta ZPay antes de operar. Essas fórmulas não são configuradas por variáveis `PROVIDER_FEE_*`.

O polling verifica pagamentos pendentes a cada 30 segundos e a rotina de saque automático roda a cada 60 segundos. Cobranças expiradas são consultadas novamente a cada cinco minutos, durante sete dias, para recuperar confirmações tardias mesmo sem webhook. O prazo local padrão de uma cobrança é 15 minutos quando o provedor não retorna expiração. Os intervalos principais estão em `src/config/appConfig.ts`, não em variáveis de ambiente.

## Arquitetura

```mermaid
flowchart TD
    U[Usuário no Discord] -->|Slash commands, botões e modais| D[discord.js / Components V2]
    D --> W[walletService]
    W -->|Carteira, reserva e histórico| M[(MongoDB / replica set ou Atlas)]
    W --> P[Adapter ZPay / SDK]
    P -->|HTTPS / cobrança e saque| Z[ZPay]
    Z -->|Webhook com HMAC-SHA256| E[Express / POST WEBHOOK_PATH]
    E -->|Depósitos| S[paymentSettlement]
    E -->|Resultado de saque| M
    R[Polling de pagamentos / 30 s] -->|Consulta status| P
    R --> S
    S -->|Liquidação em transação| M
    S --> N[notifyPix]
    N -->|DM ou webhook Discord| U
    A[Saque automático / 60 s] -->|Saldo e preferências| M
    A --> W
```

**Depósitos.** A cobrança gerada é registrada em `PendingPayment`, e o bruto entra no saldo pendente. Webhook e polling usam a mesma função de liquidação, `settlePayment`: a mudança de status, a baixa da reserva e o crédito líquido são feitos na mesma transação MongoDB. Confirmações repetidas não devem duplicar o crédito. O polling consulta o provedor antes de expirar uma cobrança localmente.

**Saques.** Antes de chamar a ZPay, o serviço desconta o saldo disponível e grava uma transação `processing` na mesma transação de banco. O `operationId` persistido é enviado ao provider como `idempotencyKey`. Uma resposta confirmada atualiza o `refId` com o identificador externo; resultados incertos preservam a reserva para conciliação.

**Banco.** `withDBTransaction` exige conexão apta a transações e usa leitura `snapshot` e escrita `majority`. A aplicação falha de forma fechada em MongoDB standalone; não executa o mesmo trabalho fora de uma transação como alternativa.

## HTTP e webhooks

O Express chama `app.listen(PORT)` sem host explícito; a escuta depende do sistema e pode abranger todas as interfaces. Aplique o controle de acesso e o encaminhamento HTTPS na infraestrutura de hospedagem.

| Método | Rota padrão | Comportamento |
|:--|:--|:--|
| `GET` | `/` | Responde JSON com `status`, `name` e `provider`. É uma resposta de identificação do serviço, não um teste completo do banco ou da ZPay. |
| `POST` | `/webhook/zpay` | Recebe eventos de pagamentos e saques. O caminho pode ser alterado por `WEBHOOK_PATH`. |

O POST recebe JSON de até **1 MB**, no envelope `{ event, data }`. Conforme o [contrato oficial da ZPay](https://zpaysolution.com/docs/#webhooks), o header `x-zpay-timestamp` contém o horário Unix em segundos, com tolerância de cinco minutos. A assinatura é um HMAC-SHA256 de **`timestamp.corpo_bruto`** usando `ZPAY_WEBHOOK_SECRET`, informado em `x-zpay-signature` ou `x-signature`, como hexadecimal de 64 caracteres, com prefixo `sha256=` opcional. JSON, tipos de evento, identificadores e valores passam por validação, além do limitador por IP. Eventos com `livemode: false` são ignorados.

Eventos reconhecidos pelo adapter incluem confirmações, expirações e falhas de pagamento (`payment.*`), além de conclusão ou falha de saque (`withdrawal.*` e aliases `cashout.*`). Eventos não reconhecidos são ignorados com confirmação de recebimento.

Respostas relevantes:

- `200`: recebimento processado ou evento ignorado.
- `400`: JSON, payload ou evento inválido.
- `401`: assinatura ausente ou inválida.
- `413`: corpo acima do limite.
- `429`: limite de requisições atingido.
- `503`: segredo ausente ou pagamento/saque ainda não registrado para correlação; o provedor pode repetir o evento.
- `500`: falha de processamento ou persistência.

O callback da ZPay é distinto do webhook de notificação do Discord salvo nas preferências da carteira. O primeiro atualiza o estado financeiro; o segundo apenas envia o aviso ao canal escolhido.

## Operação e conciliação

Um timeout, erro de rede ou resposta ambígua no envio de saque pode acontecer depois de o provedor aceitar a operação. Nessa situação, o registro fica como `unknown` e **o saldo permanece reservado**. Se a atualização do status também falhar, o registro pode continuar em `processing` e deve ser investigado da mesma forma.

1. Guarde a referência `operationId` exibida no erro e localize a transação correspondente no MongoDB.
2. Consulte a ZPay com a mesma referência de idempotência e, quando disponível, o `refId` externo. Confirme o resultado antes de qualquer ajuste.
3. Se o provider confirmar o envio, concilie o identificador externo e o estado final. Se confirmar que não houve envio, devolva a reserva uma única vez, de forma transacional, junto com a mudança de status.
4. Enquanto houver incerteza, mantenha a reserva. **Não reenvie automaticamente o saque nem crie outra chave de idempotência para tentar a mesma operação.**

O polling deste projeto consulta **pagamentos**, não realiza conciliação automática de saques `unknown`. Webhooks de saque dependem da correlação pelo identificador externo. Quando essa correlação não existe, é necessária intervenção operacional; não há endpoint administrativo de conciliação implementado.

Notificações ocorrem depois da liquidação financeira. Uma falha na DM ou no webhook Discord não desfaz o crédito já confirmado.

## Scripts

| Comando | Resultado |
|:--|:--|
| `npm ci` | Instala exatamente as dependências do lockfile. |
| `npm run build` | Compila TypeScript para `dist/`. |
| `npm run clean` | Remove somente os arquivos compilados de `dist/`; o build já executa essa limpeza. |
| `npm run typecheck` | Verifica os tipos sem gerar arquivos. |
| `npm run register` | Compila e registra os comandos slash no Discord. |
| `npm start` | Executa `dist/index.js`; requer build prévio. |
| `npm run dev` | Compila e inicia o bot; não é um watcher. |

Use `npm run typecheck` e `npm run build` para verificar os tipos e a compilação. O registro dos comandos e a inicialização acessam serviços reais com as credenciais locais.

### QR Code e recibo

As imagens em `previews/` foram geradas com o mesmo gerador de QR de `/pix` e dos modais e o mesmo renderizador do recibo enviado nas notificações. O conteúdo é de demonstração, sem valor financeiro.

Mantenha `public/logo.png` e `public/fonts/` na distribuição. A logo é normalizada em memória para o Canvas e aparece no centro do QR e no recibo. A fonte Inter inclui os pesos locais 500, 600, 700 e 800 e sua licença em `public/fonts/`.

O tema padrão combina branco, prata e preto, com um degradê fixo inspirado na logo monocromática. O QR usa tons escuros do mesmo tema sobre branco; a logo recebe o mesmo degradê dos módulos, sem placa ou caixa central. A margem branca externa é necessária para leitura.

Configure no `.env` e reinicie o bot após alterar:

```dotenv
RENDER_GRADIENT="#ffffff,#c8cdd4,#757d88"
RENDER_BACKGROUND="#08090c"
QR_GRADIENT="#111318,#555c66,#15171b"
QR_STYLE=rounded
QR_LOGO_PATH=public/logo.png
QR_LOGO_SCALE=0.14
```

`RENDER_GRADIENT` controla os destaques do recibo e da prévia de cobrança. `QR_GRADIENT` controla os módulos e a silhueta da logo; aceita de duas a cinco cores com contraste mínimo de 4,5:1 sobre branco. Use aspas em valores com `#` para o dotenv não interpretar a cor como comentário. `QR_STYLE` aceita `rounded` (cantos arredondados e módulos conectados), `dots` (pontos) ou `square` (quadrados). `QR_LOGO_PATH` aceita caminho local absoluto ou relativo à pasta do projeto. `QR_LOGO_SCALE` aceita valores entre `0.06` e `0.20`.

O gerador valida a decodificação antes de retornar o PNG. Se necessário, reduz a logo mantendo o estilo escolhido; se nenhuma tentativa for legível, retorna erro. Os exemplos salvos incluem `qrcode-rounded.png`, `qrcode-dots.png` e `qrcode-square.png`, além de `qrcode.png`. Alterações no `.env` afetam as próximas imagens geradas pelo bot; os exemplos salvos permanecem estáticos.

A validação local confirma que o QR preserva o texto recebido da provedora. Os previews usam dados de demonstração sem valor financeiro; a aceitação em aplicativos bancários precisa ser conferida com um BR Code real da ZPay.

## Estrutura

```text
src/
├── commands/             # /carteira, /pix e /historico
├── components/           # Telas da carteira e Components V2
├── config/               # Leitura de ambiente, marca e intervalos
├── database/
│   ├── index.ts          # Conexão e transações MongoDB
│   └── models/           # Wallet, PendingPayment e Transaction
├── events/               # Despacho de interações do Discord
├── interactions/         # Botões, menus e modais
├── rotines/              # Polling de pagamentos e saque automático
├── scripts/              # Registro dos comandos slash
├── services/
│   ├── providers/        # Contrato de provider e adapter ZPay
│   ├── walletService.ts  # Carteiras, cobranças e reservas de saque
│   ├── paymentSettlement.ts # Liquidação compartilhada
│   └── notifyPix.ts      # Avisos e cards de recebimento
├── utils/                # Validação, QR Code, formatação e logging
└── webhooks/             # Servidor Express e verificação da assinatura
public/                  # Recursos visuais usados pelo bot
previews/                # Exemplos de pagamento, QR Code e recibo
assets/docs/             # SVGs locais do README
```

## Licença

O `package.json` declara a licença **MIT**. Não há um arquivo `LICENSE` separado neste checkout; confira a distribuição e os termos aplicáveis antes de redistribuir.

---

readkit.project/v1
