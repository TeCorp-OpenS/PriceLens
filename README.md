# PriceLens — preços do Path of Exile 2 no overlay

**Overlay no jogo** para consultar preços de itens do Path of Exile 2. A aba **Itens** tem um menu lateral com as categorias do **poe.ninja** — **General** (exchange: moedas, runas, fragmentos, etc.), **Equipment** (itens únicos: armas, armaduras, acessórios, frascos, charms, joias, relíquias) e **Atlas** (tablets) — mais o **Runeshape** (dataset com as 324 combinações). Copie um item no jogo (`Ctrl+C`), aperte o atalho global e veja na hora: preço no **poe.ninja**, anúncios do **trade oficial da GGG**, gráfico de histórico e as receitas Runeshape que produzem/usam aquele item. Tem também o botão **Print**: um print do monitor onde aparecem as recompensas é lido com **OCR local** e vira uma lista de preços.

> Só **tabela de preços** e contexto de receita — o app não calcula lucro nem faz ranking de "melhor combinação". No "Do print" cada recompensa aparece com o preço unitário na moeda escolhida e, quando a quantidade é **2× ou mais**, também o **total daquela linha** (quantidade × preço unitário). Não há soma entre linhas.

> **Novidades da v1.2.0:** as **skills e supports do runeshape** que aparecem no print (`Skill Level 20: Rain of Blades`, `Skill: Voltaic Barrier`, `Support: Runic Infusion`…) agora são reconhecidas e **precificadas pelo trade oficial** (menor anúncio + mediana), com fila para respeitar o limite da GGG e cache em disco de **24h** por gema. Veja [Gemas no print](#gemas-no-print).
>
> Desde a v1.1.0: busca global do poe.ninja (todos os itens do exchange + itens únicos, com menu lateral General / Equipment / Atlas) e atalho padrão do item copiado em **`Alt+C`** (não conflita com o Exiled Exchange 2). O app era antes chamado RunePricer; o código, o executável e a pasta de dados usam **PriceLens** (`pricelens`, `%APPDATA%\PriceLens`).

## Baixar e rodar (Windows, sem terminal)

1. Abra **[Releases](https://github.com/TeCorp-OpenS/PriceLens/releases)** e baixe `PriceLens-1.2.0-win-x64.zip`.
2. Extraia o ZIP em qualquer pasta (ex.: `C:\Jogos\PriceLens`) e dê dois cliques em **`PriceLens.exe`**. Não tem instalador: é só extrair e rodar.
3. O overlay abre no canto direito da tela já mostrando a tabela de preços; um ícone de lupa (**lente**) aparece na **bandeja** (ao lado do relógio).

- **Não é instalado nem altera o sistema.** O Windows pode mostrar o aviso azul do **SmartScreen** ("Windows protegeu o seu PC") porque o executável não tem assinatura digital paga: clique em **Mais informações → Executar assim mesmo**.
- **Seus dados ficam em `%APPDATA%\PriceLens`**: `config.json` (seus ajustes), `history.json` (histórico local de preços) e `window.json` (posição do overlay). Nada disso é enviado para servidores.
- Requer Windows 10/11 x64. Para o overlay aparecer sobre o jogo, use **Janela sem bordas** (Borderless / Fullscreen Windowed) — overlay transparente não aparece por cima de fullscreen exclusivo.
- O ZIP oficial **não acompanha** as amostras de print usadas no desenvolvimento; para o Print basta ter o Windows com OCR (veja [Print](#print-preços-das-recompensas-que-estão-na-tela)).

### Bandeja (ícone da lupa ao lado do relógio)

| Ação | O que acontece |
| --- | --- |
| Clique esquerdo no ícone | Mostra/esconde o overlay |
| **Mostrar overlay** | Abre o overlay na tabela de preços |
| **Do print (ler recompensas)** | Faz a leitura do print e abre a aba "Do print" |
| **Ajustes…** | Abre o overlay direto na aba de configurações |
| **Sair** | Encerra o PriceLens de verdade (libera atalhos e fecha o servidor local) |

- O overlay **não aparece na barra de tarefas**. O botão **—** ou a tecla `Esc` só escondem o overlay: o app continua rodando na bandeja, com os atalhos ativos.
- Para encerrar de vez: botão **⏻** no canto do overlay ou **Sair** no menu da bandeja.
- Na inicialização normal o overlay aparece; com o argumento `--tray` (usado pelo atalho de "Iniciar com o Windows") ele começa escondido, só na bandeja.
- Abrir o `PriceLens.exe` de novo com o app já aberto apenas traz o overlay.

### Atualizações

- Ao abrir, o app consulta **1× por dia** a última Release pública em `api.github.com/repos/TeCorp-OpenS/PriceLens/releases/latest` (se você tiver internet; é só um GET, nenhum dado seu é enviado). Se houver uma versão mais nova, aparece uma faixa discreta **"Nova versão vX.Y.Z disponível"** com o botão **Abrir Releases** (abre o GitHub no navegador) e um **×** para dispensar aquele aviso.
- Em **⚙ Ajustes → Atualizações** tem **Verificar agora**, o link **Releases** e a opção de desligar a verificação automática. Se ainda não houver Release publicada (HTTP 404) ou o GitHub estiver fora do ar, nada aparece e o app segue normal.
- O download/instalação continua manual: baixe o ZIP novo, feche o PriceLens e substitua os arquivos (seus dados em `%APPDATA%\PriceLens` continuam lá).

## Ajustes (aba ⚙ Ajustes)

| Seção | O que dá para mudar |
| --- | --- |
| **Atalhos globais** (só no overlay Electron) | Os 3 atalhos: consultar item copiado, mostrar/esconder e Do print. Clique no campo, pressione a combinação nova (`Ctrl`/`Alt` + tecla ou `F1`–`F12`) e clique em **Salvar alterações**. O app recusa atalhos repetidos/inválidos, re-registra na hora e mostra ✓ registrado / ✗ em uso em cada um. |
| **Preferências gerais** | **Liga** (ou "Liga ativa (automática)") e **Moeda** (Divine/Exalted/Chaos). Ao salvar, valem na hora na tela inteira. |
| **Trade oficial** | **Anúncios por consulta** (1–10) e **Status dos anúncios** (Online recomendado / Qualquer status). |
| **Inicialização e bandeja** | **Iniciar com o Windows**: cria/remove um atalho `PriceLens.lnk` na pasta Inicializar do usuário apontando para o `PriceLens.exe` com `--tray` (abre escondido na bandeja). Só funciona no app empacotado (ZIP). |
| **Atualizações** | Ligar/desligar a verificação automática, **Verificar agora**, versão atual e link para as Releases. |

Os ajustes são gravados em `%APPDATA%\PriceLens\config.json` (no app empacotado) ou em `config.json` na raiz do projeto (em desenvolvimento). O `config.json` que acompanha o ZIP é só o padrão de fábrica; `port`, `host`, `poesessid` e os intervalos continuam editáveis no `config.json` do usuário (veja a tabela em [Configuração](#configuração-configjson)).

## Como usar

### Atalhos globais (padrão)

| Atalho | Ação |
| --- | --- |
| `Alt+C` | Lê o item copiado no clipboard e abre o **card de preço** daquele item |
| `Ctrl+Alt+S` | **Print**: tira 1 print do monitor, lê as recompensas visíveis com OCR local e abre a aba **Do print** |
| `Ctrl+Shift+D` | Mostra/esconde o overlay (ao mostrar, abre a tabela) |
| `Esc` | Esconde o overlay (ou cancela a gravação de um atalho em Ajustes) |

Os padrões do PriceLens **não conflitam com o Exiled Exchange 2** (`Ctrl+D`, `Ctrl+Alt+D`, `Alt+W`, `Shift+Space`, `F5`, `F9`, `F2`). Os atalhos podem ser trocados em **⚙ Ajustes** (veja acima) — sem reiniciar. Passo a passo no jogo: passe o mouse sobre o item (runa, recompensa, moeda ou item único) e aperte `Ctrl+C` (o jogo copia o texto do item em inglês), depois `Alt+C`. O overlay aparece **sem roubar o foco** do jogo. Arraste pela barra do topo (**PriceLens**) para mover; a posição fica salva em `window.json`.

### Print: preços das recompensas que estão na tela

1. Deixe no monitor a lista de recompensas visível (ex.: a lista do Runeshape/Expedition no jogo, com as linhas no formato `6x Blacksmith's Whetstone`, `4x Arcanist's Etcher`…).
2. Aperte **`Ctrl+Alt+S`**, clique no botão **Print** (ao lado de "Colar") ou use **Do print** no menu da bandeja.
3. O overlay **some por um instante**, o PriceLens captura **uma vez** o monitor onde o overlay está, mostra o overlay de volta e roda o **OCR local** (leva ~1 s).
4. A aba **Do print** lista as recompensas reconhecidas na ordem em que aparecem na tela, com a quantidade (`6×`), o preço na moeda escolhida (Divine/Exalted/Chaos), selo **baixa liquidez** quando o volume é < 1 div e selo **sem preço** quando o item não tem cotação no poe.ninja. Clique em uma linha para abrir o card completo (gráfico, trade oficial, receitas).
   - **Skills e supports do Runeshape** (`Skill Level 20: Rain of Blades`, `Skill: Voltaic Barrier`, `Support: Runic Infusion`, `Support: Fist of Kalguur`…) não existem no poe.ninja: elas aparecem com o selo **gema** e são precificadas pelo **trade oficial** (menor anúncio em destaque, mediana dos mais baratos logo abaixo e selo **trade oficial**). Veja [Gemas no print](#gemas-no-print) abaixo.
5. **Total por linha (2× ou mais)**: quando a linha tem quantidade 2 ou maior, o valor em destaque é o **total daquela linha** (quantidade × preço unitário), com uma tag `TOTAL` e, logo abaixo, `6× 2,62 ex cada`. A linha de baixo do nome mostra o total nas outras moedas (`total ≈ … div · … chaos`). Linhas com `1×`, `?×` ou sem preço continuam mostrando só o preço unitário. **Não há soma entre linhas** — se o print tiver duas linhas do mesmo item (ex.: `6×` e `4× Armourer's Scrap`), cada uma mostra o próprio total.

Detalhes importantes:

- **1 ação manual = 1 captura + 1 leitura.** Cada clique em **Print** (ou "Ler de novo") e cada toque no atalho faz exatamente uma captura de tela e uma leitura de OCR. Segurar o atalho não dispara capturas repetidas. O app **não monitora a tela** em timer/loop nem lê memória/arquivos do jogo.
- **Nada sai da sua máquina.** O PNG vive só na memória (vira um arquivo temporário durante o OCR e é apagado em seguida); ele não é salvo nem enviado para servidor nenhum. Só os **nomes reconhecidos** são usados para procurar o preço no snapshot do poe.ninja que o app já carregou. O trade oficial é consultado quando você abre o card de um item e, para as **gemas** (skills/supports) do print, uma vez por gema a cada 24h (cache em disco; veja [Gemas no print](#gemas-no-print)).
- **OCR do Windows.** A leitura usa o `Windows.Media.Ocr` (nativo do Windows 10/11, via `scripts/win-ocr.ps1`), então não baixa modelo nem precisa de internet. O script prefere um pacote em inglês (`en-US`/`en-GB`); se não houver, usa o idioma do Windows (no teste com só `pt-BR` instalado, os nomes em inglês foram lidos certos). Para instalar o inglês com OCR: Configurações → Hora e idioma → Idioma e região → adicionar English (United States) → opções de idioma → *Optical character recognition*.
- **Tolerância a erros de OCR.** O texto lido é comparado com todos os nomes conhecidos (dataset + poe.ninja), aceitando pequenos erros (`Armourer’s Scrap`, `Artificers Orb`, `B1ades`). Na quantidade, `O`/`o` valem `0` e `I`/`l`/`L`/`i` valem `1` (`1Ox` ou `lOx` = `10x`). Em painéis de pergaminho (fonte com serifa), o `1x` costuma ser lido como **`IX`/`Ix`/`lX`** — o app entende como `1×` (veja o `exemplo2.png`). Linhas com `Nx` que não casam com nenhum item vão para **Linhas não reconhecidas**; linhas soltas da tela (HUD, objetivos, "GAME PAUSED") são ignoradas. As seções recolhíveis **Linhas não reconhecidas** e **Texto lido no print** mostram exatamente o que o OCR leu, para conferência.
- **Sem quantidade ou quantidade ilegível**: se a linha for só o nome de um item conhecido, ele é listado como `1×`; se o token de quantidade for ilegível (`Gx …`, `Ox …`), o item **continua aparecendo** com `?×` e o preço unitário visível (a linha não é descartada, e como a quantidade é desconhecida não há total).
- **Quando não reconhece nada**: a aba mostra "Nenhuma recompensa reconhecida neste print" e o texto lido; confira se a lista está na tela em inglês, sem nada por cima, e tente de novo.
- **Amostras reais** (usadas no desenvolvimento e nos testes, **não** versionadas): `data/samples/exemplo.png` (2560×1080, lista escura com `6x Blacksmith's Whetstone`, `6x Arcanist's Etcher`, `6x Armourer's Scrap`, `4x …`), `data/samples/exemplo2.png` (painel de pergaminho "Runeshape Combinations" com 10 recompensas, onde `1x` é lido como `IX`) e `data/samples/exemplo3.png` (painel de pergaminho com 6 runas Warding, `1x` lido como `IX`/`lx`) são os prints usados para calibrar o OCR e os testes de interpretação (os testes de `RewardText` usam as linhas reais lidas por OCR nesses prints; os PNGs ficam só localmente e não são versionados).

### Gemas no print

As recompensas `Skill Level N: X`, `Skill: X` e `Support: X` são **gemas** (skills e supports do Runeshape). O poe.ninja não tem preço para elas, então o PriceLens consulta o **trade oficial** por tipo (`type` = nome da gema):

- **Skill com nível** (`Skill Level 20: Rain of Blades`): busca com filtro `gem_level` igual ao nível lido. Se não houver anúncio nesse nível, refaz a busca sem o filtro e marca **outro nível**.
- **Skill sem nível** (`Skill: X`) e **supports** (`Support: X`): busca sem filtro de nível (supports não têm nível).
- **O que aparece**: o **menor anúncio** em destaque, a **mediana (top N)** logo abaixo, o número de anúncios online e o selo **trade oficial**. O nome usado na busca é o nome canônico do dataset (ex.: `Fist Of Kalguur`), que é a grafia que o trade aceita.
- **Fila e limite**: cada gema gasta 2 requisições (busca + anúncios) e as consultas saem uma por vez na mesma fila espaçada do trade (~6s por gema; 6 gemas ≈ 40s). A lista mostra `consultando o trade…` e preenche cada linha quando o preço chega. Em `429`, espera o `Retry-After` e tenta de novo (até 3 vezes).
- **Cache de 24h em disco** (`gem-prices.json` na pasta de dados): a mesma gema (liga + tipo + nível + status) não gera nova requisição por 24h, inclusive depois de fechar o app. No card, o botão **Atualizar** (no bloco do trade) ignora o cache e consulta de novo.
- **No card**: ao abrir uma gema pelo print (ou pela busca/tabela Runeshape), o preço do trade vira o preço principal do card, com selo **trade oficial** e o bloco do trade completo abaixo.

### Na interface

- **Liga**: seletor no topo; a liga ativa é a primeira devolvida pelo poe.ninja (ou a liga preferida definida em **Ajustes** / `defaultLeague` no `config.json`).
- **Moeda**: alterne entre **Divine / Exalted / Chaos** — os preços, volumes e gráficos são convertidos na hora pela cotação atual do poe.ninja.
- **Busca**: autocomplete com todos os itens do poe.ninja (exchange + únicos) + itens do dataset; `Enter` abre o card, `↑`/`↓` navegam.
- **Aba "Preço do item"**: preço grande + equivalências, variação de 7 dias, volume (itens do exchange) ou número de anúncios (únicos), selo **baixa liquidez** (volume < 1 div ou, em únicos, menos de 5 anúncios), gráfico, bloco do **trade oficial** (menor anúncio, mediana dos mais baratos, os anúncios mais baratos, link "Abrir no trade") e as **receitas Runeshape** (combinações que geram o item e, para insumos, em quais receitas ele é usado). Os chips das runas/recompensas são clicáveis para navegar entre itens.
- **Itens únicos**: o card mostra o tipo base e, quando o nome tem mais de uma linha no poe.ninja (variante `Normal`/`Rare`/`Magic` ou tipo base diferente, ex.: `Grand Spectrum` Emerald/Sapphire/Ruby), um **seletor de variantes** com o preço de cada uma. O preço da busca e da tabela é o da variante mais barata. O trade oficial consulta por nome + tipo base e filtra corrompido quando a linha é corrompida.
- **Aba "Do print"**: resultado do último print lido por OCR (botão **Print** ou `Ctrl+Alt+S`) — veja a seção [Print](#print-preços-das-recompensas-que-estão-na-tela). A aba lembra o último resultado; "Ler de novo" faz uma nova captura. Trocar a moeda no topo recalcula os preços da lista na hora.
- **Aba "Itens"**: menu lateral com **Runeshape** (os 263 itens do dataset: recompensas + runas de entrada, com filtros **Todos / Recompensas / Insumos / Sem preço**) e as categorias do poe.ninja em três grupos: **General** (as 15 categorias do exchange), **Equipment** (7 categorias de únicos) e **Atlas** (Unique Tablets e Precursor Tablets). Em cada categoria a tabela ordena por nome, preço, 7d e volume (ou anúncios, nos únicos), tem mini-gráfico de 7 dias e clique na linha para abrir o card do item. Digitar na busca filtra a tabela.
- **Aba "⚙ Ajustes"**: atalhos, liga/moeda preferidas, trade, iniciar com o Windows e atualizações.
- **⟳**: força uma atualização dos preços do poe.ninja agora.

> **O jogo está em inglês**: o PriceLens resolve os nomes pelo texto copiado em inglês (`Ancient Rune of Blades`, `Artificer's Orb`, `Rune of Vital Flame`…). A interface está em português (pt-BR), mas os nomes dos itens aparecem como no jogo.

> O lookup por clipboard reconhece os itens da base de preços (runas, recompensas do Runeshape, moedas, itens do exchange do ninja e itens únicos do poe.ninja). Equipamentos raros fora dessa base (ex.: uma peça de armadura rara copiada) mostram "Item não reconhecido".

## Rodar do código-fonte (desenvolvimento)

Requisitos: Node.js 20+ (testado no Node 24) e Windows.

```powershell
npm install
npm start        # overlay Electron + servidor local
```

- `npm start` sobe o servidor local em `http://127.0.0.1:3217` (se a porta estiver ocupada, usa a próxima livre) e abre o overlay no canto direito da tela.
- Em desenvolvimento os dados ficam em `data/` (perfil do Chromium em `data/electron-profile/`) e os ajustes em `config.json` na raiz do projeto.
- O botão "Iniciar com o Windows" fica desabilitado em desenvolvimento (só vale no app empacotado).
- `npm run web` sobe só o servidor; abra `http://127.0.0.1:3217` no navegador. No modo web não existe atalho global, bandeja, Print nem verificação de atualizações: use o botão **Colar** ou a busca. A aba **Ajustes** continua funcionando para liga/moeda/trade.

### Gerar o ZIP portátil (Release)

```powershell
npm run dist     # electron-builder --win zip --x64 -> dist/PriceLens-1.2.0-win-x64.zip
```

O ZIP tem o `PriceLens.exe` na raiz e os arquivos de runtime em `resources/app` (Electron + servidor + front-end + dataset + `scripts/win-ocr.ps1` + `config.json` de fábrica). Ao extrair com "Extrair tudo" o Windows cria a pasta `PriceLens-1.2.0-win-x64\` com tudo dentro. O empacotamento usa `asar: false` de propósito: o script `win-ocr.ps1` precisa ficar legível no disco para o PowerShell do Windows executar o OCR.

## Configuração (`config.json`)

O `config.json` da raiz do repositório/ZIP é o **padrão de fábrica**. No app empacotado, os ajustes do usuário ficam em **`%APPDATA%\PriceLens\config.json`** (gravado pela aba Ajustes; pode ser editado com o app fechado). Em desenvolvimento, o arquivo editável é o `config.json` da raiz. Campos do usuário têm prioridade sobre os de fábrica; variáveis de ambiente `PORT`, `POESESSID`, `PRICELENS_DATA_DIR` e `PRICELENS_CONFIG_FILE` também são respeitadas.

| Campo | Padrão | Descrição |
| --- | --- | --- |
| `port` / `host` | `3217` / `127.0.0.1` | Servidor local (só acessível da própria máquina) |
| `hotkey` | `Alt+C` | Atalho global para consultar o item copiado (não conflita com o Exiled Exchange 2) |
| `toggleHotkey` | `Control+Shift+D` | Atalho global para mostrar/esconder o overlay |
| `printHotkey` | `Control+Alt+S` | Atalho global do botão **Print** (1 toque = 1 captura + 1 OCR) |
| `defaultLeague` | `""` | Liga preferida; vazio = liga ativa (primeira da lista do ninja) |
| `currency` | `divine` | Moeda inicial (`divine`, `exalted`, `chaos`); a última escolhida na UI fica salva no perfil local |
| `pollMinutes` | `10` | De quanto em quanto tempo o overlay busca preços para acumular histórico local |
| `tradeCacheMinutes` | `10` | Cache das consultas ao trade oficial |
| `tradeMaxListings` | `8` | Quantos anúncios buscar por consulta (1–10) |
| `tradeStatus` | `online` | Status dos anúncios no trade (`online` ou `any`) |
| `tradeMinIntervalMs` | `3200` | Espaçamento mínimo entre requisições ao trade (proteção contra 429) |
| `poesessid` | `""` | Opcional: cookie `POESESSID` de login no pathofexile.com para aumentar o limite da GGG |
| `autoCheckUpdates` | `true` | Consulta a última Release no GitHub 1× por dia ao abrir (só um GET público) |

> Os atalhos podem ser trocados direto em **⚙ Ajustes** (é o jeito recomendado: valida conflito e aplica na hora). O padrão do print é **`Ctrl+Alt+S`** (e não `Ctrl+Shift+S`) porque `Ctrl+Shift+S` é usado como atalho global por vários apps de captura/edição — em um dos testes desta máquina ele estava em uso e o registro falhou. Se algum atalho padrão estiver ocupado no seu PC, o Ajustes mostra **✗ em uso** e o console do `npm start` informa qual falhou (o app tenta de novo algumas vezes antes de desistir).

## Regras da GGG e privacidade

O PriceLens foi feito para ficar dentro das regras de overlay da Grinding Gear Games para Path of Exile 2:

- **Leitura da tela só por ação manual**: cada clique em **Print**/"Ler de novo" ou toque no atalho faz **uma** captura e **uma** leitura de OCR. Não existe captura periódica, gravação de tela, monitoramento em segundo plano nem leitura de memória/arquivos do jogo. (Segurar o atalho não repete a captura.)
- **O usuário sabe o que acontece com os dados**: o print é usado apenas para extrair os nomes das recompensas visíveis; a lista de preços e o texto lido ficam só no overlay, e o PNG é descartado (memória → arquivo temporário do OCR → apagado).
- **Processamento local**: o OCR roda no Windows da própria máquina (`Windows.Media.Ocr`); nenhum print é enviado para servidores do PriceLens ou de terceiros. Os únicos dados que saem da máquina são os nomes dos itens consultados no poe.ninja, o trade oficial quando você abre um card e a checagem diária de nova versão no GitHub (opcional) — como no lookup por clipboard.
- **Sem interação com o cliente do jogo**: o app não envia teclas/cliques ao jogo, não automatiza jogadas e não se apresenta como ferramenta oficial da GGG.
- **Grátis e sem monetização**: sem anúncios, doações ou qualquer forma de cobrança. O código é aberto sob licença MIT.

## Fontes de preço

- **poe.ninja — PoE 2 Currency Exchange overview** (`/poe2/api/economy/exchange/current/overview`): 15 categorias (Currency, Runes, Fragments, Essences, Soul Cores, Uncut Gems, Lineage Support Gems, Idols, Ritual, Expedition, Delirium, Breach, Abyss, Verisium, Forgemarks). Os valores vêm em **Divine** e a cotação `1 div = X ex = Y chaos` vem de `core.rates`. O exchange atualiza em média **1x por hora**; o servidor guarda o snapshot em memória por 5 minutos e o front-end consulta a cada `pollMinutes`.
- **poe.ninja — PoE 2 itens únicos (stash)** (`/poe2/api/economy/stash/current/item/overview`): 9 categorias — Unique Weapons, Unique Armours, Unique Accessories, Unique Flasks, Unique Charms, Unique Jewels, Unique Relics (`UniqueSanctumRelics`), Unique Tablets e Precursor Tablets. Valores em **Divine** (`primaryValue`), com número de anúncios (`listingCount`), variação de 7 dias (`sparkLine.totalChange`, ignorando pontos `null`), tipo base, `variant`, `corrupted` e nível requerido. Linhas com o mesmo nome viram um item só com `lines[]` (seletor no card); o preço exibido na busca/tabela é o da linha mais barata. O poe.ninja estima esses preços a partir dos anúncios do trade oficial.
- **Trade oficial (trade2)** (`/api/trade2/search/poe2/{liga}` + `/fetch`): consultado **sob demanda** só para o item aberto no card, filtrando `status` (`online` por padrão; `any`/"Qualquer status" em Ajustes) e ordenando por preço. Os anúncios vêm em moedas diferentes (exalted, chaos, divine, regal…); o PriceLens converte todos para Divine usando a tabela de moedas do poe.ninja antes de achar o menor preço e a mediana.
- **Trade oficial para únicos**: a busca usa `name` (nome do único) + `type` (tipo base); quando a linha é corrompida, adiciona o filtro `corrupted=true`. Se o anúncio não existir no momento, o bloco mostra "Nenhum anúncio online agora" com o link "Abrir no trade".
- **Trade oficial para gemas (skills/supports do Runeshape)**: a busca usa `type` = nome da gema; para skill com nível, o filtro `misc_filters.filters.gem_level {min,max}`; se não houver anúncio no nível, refaz sem filtro (`levelFallback`). `/api/trade` aceita `kind=skill|support` e `level=N`. O resultado fica em cache no disco (`gem-prices.json`) por 24h; `refresh=1` (botão **Atualizar** no card) ignora o cache. Consultas iguais em andamento são compartilhadas (não duplicam requisições).
- **Limite da GGG**: sem login o limite é baixo (~5 requisições a cada 15s por IP). As chamadas passam por uma fila única com intervalo mínimo (`tradeMinIntervalMs`), o resultado fica em cache por 10 min e, em `429`, o app mostra o aviso, respeita o `Retry-After` e tenta de novo sozinho. Se consultar muitos itens, colete o `POESESSID` no navegador (F12 → Application → Cookies → `pathofexile.com`) e cole em `poesessid` no `config.json` do usuário.
- **Sem preço**: itens que não existem no exchange do ninja (por exemplo, runas de entrada como `Volcanic Rune`, `Fire Rune`, ou gemas em níveis específicos) aparecem como **"sem preço no poe.ninja"**. Skills e supports do Runeshape são precificados pelo **trade oficial** no print e no card. As runas de entrada não são listáveis no trade (a API responde `Unknown item base type`); o card mostra "Não listável no trade oficial". O app guarda essa resposta negativa por 1h (24h para gemas).

### Avisos sobre os preços

- O poe.ninja reflete o **Currency Exchange** (ordens executadas), não o menor anúncio do trade; a atualização é ~1x/h. Pequenas diferenças entre o preço do ninja e o trade oficial são normais.
- Não há **bid/ask** separado: o valor é uma referência de mercado, não uma garantia de execução.
- **Baixa liquidez**: itens do exchange com volume < 1 div negociado e itens únicos com menos de 5 anúncios (`listingCount`) aparecem com o selo `baixa liquidez` / `⚠` — o preço pode estar distorcido e não ser executável na prática. Ex.: `Ancient Rune of Blades` e `Ancient Rune of Animosity` costumam ter volume bem baixo.
- O trade oficial ordena por preço "cru" misturando moedas; o app recalcula tudo em Divine antes de comparar. Anúncios em moedas sem cotação no ninja são ignorados (e contados no bloco do trade).
- O bloco do trade mostra os anúncios mais baratos configurados em Ajustes (padrão 8; não é uma amostra estatística do mercado inteiro); a "mediana" é calculada sobre esses anúncios.

## Dataset Runeshape

- Fonte: [poe2db.tw — Runeshape Combinations](https://poe2db.tw/us/Runeshape_Combinations), raspado por `scripts/fetch-dataset.js` para `data/runeshape-combos.json`.
- **324 combinações**, **233 recompensas de item únicas**, **34 runas de entrada**. A tabela tem **263 itens** (recompensas + runas de entrada; alguns itens são ambos).
- Fora da tabela: **24 recompensas aleatórias** (ex.: "Unique Ring", "Very Rare Unique item"), 1 de moeda aleatória ("5x Random Currency") e 5 recompensas genéricas/especiais (ex.: Krillson's Bay Key, Verisium Pile, Uncut Spirit/Support/Skill Gem) — não têm preço de mercado único. Elas continuam aparecendo no card do item como contexto das receitas, mas não entram na tabela.
- Regenerar o dataset (requer internet): `npm run dataset`.

## Histórico e gráfico

- O servidor grava um snapshot dos preços (em Divine) em `history.json` (em `%APPDATA%\PriceLens` no app empacotado; em `data/` no desenvolvimento) no máximo a cada **30 minutos** por liga, sempre que busca dados frescos no poe.ninja (o polling do overlay, a cada 10 min, garante a coleta enquanto o app estiver aberto).
- Compactação automática: **7 dias** completos; de 7 a 30 dias, 1 ponto a cada 6h; de 30 a 90 dias, 1 ponto por dia; mais de 90 dias é descartado.
- O gráfico do card usa o **histórico local** quando há 2+ pontos; enquanto isso, mostra a **tendência de 7 dias do poe.ninja** (sparkline do exchange) como fallback. Ou seja: o histórico próprio "começa a partir de agora" e fica mais rico com o uso.
- `history.json` é dado de runtime (ignorado no git); apague o arquivo se quiser zerar o histórico.

## Estrutura

```
PriceLens/
  electron/main.js        processo principal do Electron (janela, bandeja, atalhos globais, IPC, captura do print + OCR, iniciar com o Windows, checagem de atualização, hook de captura)
  electron/preload.js     ponte segura (contextBridge) para o renderer
  server/index.js         API Express + arquivos estáticos; startServer() usado pelo Electron e pelo modo web
  server/ninja.js         cliente poe.ninja (ligas, snapshot das 15 categorias do exchange + 9 de itens únicos, cache, rates, grupos do menu lateral)
  server/trade.js         cliente do trade oficial (fila, rate-limit, cache, conversão para Divine)
  server/history.js       histórico local em JSON + compactação
  server/dataset.js       carrega o dataset e monta o índice item -> receitas
  server/config.js        config.json de fábrica + config do usuário + caminhos (%APPDATA%\PriceLens)
  server/ocr.js           OCR local do print (chama o win-ocr.ps1, PNG temporário apagado em seguida)
  shared/item-text.js     parser do texto copiado do jogo (UMD: Node + navegador)
  shared/reward-text.js   interpreta as linhas do OCR e casa os nomes com os itens conhecidos (UMD)
  public/                 front-end vanilla (index.html, styles.css, app.js, ícones; canvas sem lib de gráfico)
  build/                  ícones do app e da bandeja (icon.ico, icon.png, tray.ico) usados no Windows e no electron-builder
  data/runeshape-combos.json  dataset das 324 combinações (versionado)
  data/samples/           prints reais usados para calibrar o OCR (locais, ignorados no git)
  scripts/fetch-dataset.js    gera o dataset a partir do poe2db.tw
  scripts/ensure-electron.js  garante o binário do Electron antes do npm start
  scripts/win-ocr.ps1     OCR via Windows.Media.Ocr (saída em JSON com linhas e coordenadas)
  scripts/smoke.js        teste de fumaça com rede (poe.ninja + trade + rotas)
  tests/unit.test.js      testes unitários (node:test)
  config.json             configuração padrão de fábrica
  LICENSE                 MIT (TeCorp-OpenS) + aviso de fã / GGG
```

Em runtime (fora do git, no app empacotado dentro de `%APPDATA%\PriceLens`): `config.json`, `history.json`, `gem-prices.json` (cache de 24h das gemas do print), `window.json` e o perfil do Chromium.

## API local

| Rota | Retorno |
| --- | --- |
| `GET /api/health` | status, versão, dataset carregado, atalhos e configurações públicas |
| `GET /api/settings` | configurações editáveis atuais, padrões, caminho do `config.json` do usuário e versão |
| `PUT /api/settings` | valida e grava um subconjunto de `{ hotkey, toggleHotkey, printHotkey, defaultLeague, currency, tradeMaxListings, tradeStatus, autoCheckUpdates }` (erros vêm como `{ error, code: 'BAD_REQUEST', errors }`) |
| `GET /api/leagues` | `{ leagues: [{id,name}], defaultLeague }` |
| `GET /api/dataset` | dataset completo (324 combos) + índice `items` (nome, tipo, receitas que produz/consome) |
| `GET /api/prices?league=&refresh=1` | snapshot do ninja: `rates`, `fetchedAt`, `stale`, `failedTypes`, `items[]` (exchange: preço em Divine, volume, `change7d`, `sparkline`; únicos: `kind:'unique'`, `baseType`, `lines[]` com variante/corrompido/preço/anúncios), `groups` (menu lateral General / Equipment / Atlas) e resumo do histórico |
| `GET /api/history?league=&name=` | pontos do histórico local do item + histórico de cotações |
| `GET /api/trade?league=&name=&line=&kind=&level=&refresh=1` | anúncios do trade oficial: `tradable`, `total`, `listings[]`, `lowest`, `median`, `tradeUrl`; `line` (opcional) escolhe a variante de um item único; `kind=skill\|support` e `level=N` (opcionais) consultam uma gema do Runeshape (skill com nível filtra `gem_level`, com `levelFallback` se não houver anúncio no nível); erros vêm como `{error, code, retryAfter}` |

O print, a bandeja, os atalhos globais, "Iniciar com o Windows" e a checagem de atualização **não passam por rota HTTP**: o renderer usa `window.overlayAPI` (IPC do Electron). Para o print, o processo principal esconde o overlay, captura o monitor com `desktopCapturer`, roda o OCR local e devolve as linhas lidas; o PNG nunca é enviado ao servidor Express.

## Testes

```powershell
npm test         # testes unitários offline (dataset, parser do clipboard, RewardText do OCR, snapshot de únicos, trade de únicos, histórico, etc.)
npm run smoke    # sobe o servidor com config/dados temporários e exercita as rotas com rede real (inclui /api/settings e únicos; gasta rate-limit do trade)
```

São 28 testes unitários; cobrem também o snapshot do poe.ninja com itens únicos (agrupamento de variantes, rótulos, preço da linha mais barata), a busca de únicos no trade (`name` + `type` + filtro de corrompido), o histórico por variante, o lookup de `Rarity: Unique` no clipboard, os atalhos padrão sem conflito com o Exiled Exchange 2 e as gemas do print (linhas `Skill Level N:` / `Skill:` / `Support:`, busca por tipo com filtro de nível, fallback para qualquer nível e cache em disco de 24h com `fetch` simulado). Os de `RewardText` cobrem as linhas reais do `exemplo.png`, do `exemplo2.png` e do `exemplo3.png` (quantidades `IX`/`Ix`/`lX`/`lx`/`LX` = `1`, `1Ox`/`lOx` = `10`), erros de OCR (`Gx`, `Ox`, `B1ades`, apóstrofos curvos), linhas desconhecidas/ruído da tela, quantidade em linha separada e repetidas — usando as linhas reais lidas por OCR nesses prints (os PNGs de `data/samples/` são locais e não versionados). O OCR do Windows em si é exercitado no teste visual abaixo (`PRICELENS_CAPTURE_PRINT`).

### Teste visual do overlay (opcional, em desenvolvimento)

O Electron tem um hook de captura para conferir a aparência sem interagir com a janela:

```powershell
$env:PRICELENS_CAPTURE = "F:\Projetos IA\PriceLens\data\capture"
$env:PRICELENS_CAPTURE_NAME = "item.png"
$env:PRICELENS_CAPTURE_LOOKUP = "Item Class: Stackable Currency`nRarity: Currency`nAncient Rune of Blades`n--------`nStack Size: 1/10"
$env:PRICELENS_CAPTURE_SCROLL = "0"   # opcional: rola o card do item antes de capturar
npm start
```

Sem `PRICELENS_CAPTURE_LOOKUP` a captura sai da tabela; com o texto, o app simula o atalho de consulta. Para a tela de ajustes: `$env:PRICELENS_CAPTURE_VIEW = "settings"`. O app salva o PNG e fecha sozinho.

Para testar o fluxo de **Print** no hook visual:

```powershell
$env:PRICELENS_CAPTURE = "F:\Projetos IA\PriceLens\data\capture"
$env:PRICELENS_CAPTURE_NAME = "print.png"
$env:PRICELENS_CAPTURE_PRINT = "F:\Projetos IA\PriceLens\data\samples\exemplo.png"  # ou "screen" para capturar a tela de verdade
$env:PRICELENS_CAPTURE_PRINT_WAIT = "7000"   # opcional: espera o OCR terminar antes do PNG
$env:PRICELENS_DEBUG_PRINT_DIR = "C:\temp\prints"   # opcional: salva uma copia do PNG capturado (depuracao)
npm start
```

Com `PRICELENS_CAPTURE_PRINT` apontando para um arquivo, o app simula o atalho de print e roda o OCR de verdade nesse PNG; com `screen`, faz a captura real do monitor (escondendo o overlay) e o OCR do que estiver na tela. Limpe as variáveis (`Remove-Item Env:PRICELENS_CAPTURE*`) depois do teste.

## Solução de problemas

- **"O Windows protegeu o seu PC" (SmartScreen) ao abrir o `PriceLens.exe`**: o executável é portátil e não tem assinatura digital paga. Clique em **Mais informações → Executar assim mesmo**. Baixe sempre o ZIP pela página oficial de Releases.
- **Overlay não aparece no jogo**: use **Janela sem bordas** (Borderless Windowed) nas opções do PoE 2 e rode o jogo em "Janela" ou "Tela cheia em janela". Fullscreen exclusivo e HDR/overlays de terceiros podem esconder a janela.
- **Cliquei em — / Esc e "sumiu"**: o app continua na bandeja (ícone da lupa ao lado do relógio). Clique no ícone ou use o atalho de mostrar/esconder (`Ctrl+Shift+D` por padrão). Se o ícone estiver escondido na seta de ícones ocultos do Windows, arraste-o para a barra.
- **Atalho não funciona**: outro app pode ter registrado `Alt+C` / `Control+Shift+D` / `Control+Alt+S`. Abra **⚙ Ajustes → Atalhos globais**, veja qual está **✗ em uso** e grave outro (ex.: `Alt+Q`, `Control+Shift+F9`). Em desenvolvimento, o console do `npm start` também informa se o registro falhou. Os padrões evitam os atalhos do Exiled Exchange 2 (`Ctrl+D`, `Ctrl+Alt+D`, `Alt+W`, `Shift+Space`, `F5`, `F9`, `F2`).
- **Meu atalho `Ctrl+D` sumiu depois de atualizar**: a v1.1.0 trocou o padrão do item copiado para `Alt+C` para não conflitar com o Exiled Exchange 2. Grave o atalho que preferir em **⚙ Ajustes → Atalhos globais** (o `%APPDATA%\PriceLens\config.json` guarda o que você escolher).
- **Item único sem anúncios no trade oficial**: pode não haver anúncio online naquele momento (ou o filtro de corrompido da variante exclui todos). Tente **Status dos anúncios = Qualquer status** em Ajustes ou use **Abrir no trade**.
- **Print não reconhece nada / OCR falhou**: confira em **Do print → Texto lido no print** o que o OCR leu. Se o erro for "Nenhum pacote de OCR instalado no Windows", instale um idioma com OCR em Configurações → Hora e idioma → Idioma e região (de preferência inglês). Se o texto saiu truncado, deixe a lista de recompensas inteira visível e sem sobreposições e tente de novo.
- **Print reconheceu só alguns itens**: abra **Texto lido no print** e compare com a tela. O caso mais comum era o `1x` de painéis de pergaminho lido como `IX` — já tratado (`IX`/`Ix`/`lX` = `1×`); se aparecer outro padrão de quantidade ou nome lido errado, abra uma issue com o print. Lembre de reiniciar o app depois de atualizar o código.
- **O print saiu com o overlay na frente**: garanta que o jogo está em **Janela sem bordas**; em fullscreen exclusivo a captura pode vir preta ou com outra janela. O overlay é escondido ~0,35 s antes da captura para dar tempo de redesenhar a tela.
- **"Já existe uma leitura de print em andamento"**: aguarde o OCR terminar (leva ~1–2 s); cada ação manual só pode ter uma leitura por vez.
- **"Limite de requisições da GGG atingido"**: aguarde o contador (tenta de novo sozinho) ou configure `poesessid` no `config.json` do usuário. Em Ajustes dá para reduzir os anúncios por consulta.
- **Porta em uso**: o app escolhe automaticamente a próxima porta livre; o modo web imprime a URL usada.
- **Preços desatualizados**: o ninja atualiza ~1x/h; use ⟳ para forçar uma nova busca (respeitando o cache de 5 min do servidor e o limite de 30 min do histórico).
- **Apaguei/alterei o `config.json` errado**: no app empacotado o arquivo do usuário é `%APPDATA%\PriceLens\config.json` (o caminho aparece em **⚙ Ajustes → Arquivos e dados**); o `config.json` ao lado do `PriceLens.exe` é só o padrão de fábrica.

## Licença e avisos

- Licença **MIT** — veja [LICENSE](LICENSE). Copyright © 2026 TeCorp-OpenS.
- **Projeto de fã, gratuito e independente**, sem anúncios ou doações. Não é afiliado, patrocinado nem endossado pela Grinding Gear Games. Path of Exile 2 é marca da Grinding Gear Games.
- Os dados vêm de APIs públicas de terceiros (poe.ninja, trade oficial da GGG, poe2db) e podem mudar sem aviso; use os preços como referência, não como garantia.
- Não abuse das requisições ao trade oficial: o limite é por IP e compartilhado com o navegador.
- O print/OCR lê apenas o que está visível na tela no momento do acionamento manual, com processamento 100% local; o app não monitora a tela, não lê memória/arquivos do jogo e não automatiza nenhuma ação. Ainda assim, use por sua conta e risco e confira as regras vigentes da GGG.
