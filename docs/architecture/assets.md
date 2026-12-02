# Padrão de Assets e Identidade Visual

## 1. Estrutura definitiva

A fonte única de verdade em runtime para a aplicação web fica em `apps/web/public/assets/`, atendida diretamente pelo servidor HTTP (Vite em desenvolvimento e location `/assets/` com cache de 7 dias no Nginx).

```text
imagens/                              # Matrizes originais transparentes (raw design masters, não servidas em runtime)
apps/web/public/assets/
├── brand/                            # Identidade visual oficial do CORE ERP
│   ├── core-badge.png                # Selo circular (256x256 RGBA) — sidebar, mobile header e favicon (fundo claro/escuro)
│   ├── core-symbol.png               # Símbolo isolado (512x512 RGBA) — marca reduzida (fundo escuro)
│   ├── core-wordmark.png             # Tipografia "CORE" (686x186 RGBA) — header da sidebar/drawer (fundo escuro)
│   ├── core-lockup-horizontal.png    # Símbolo + "CORE" horizontal (1245x360 RGBA) — login mobile (fundo escuro)
│   ├── core-lockup-vertical.png      # Símbolo + "CORE" vertical (728x660 RGBA) — login desktop (fundo escuro)
│   └── core-showcase.png             # Lockup institucional (768x768 RGBA) — vitrine/apresentação (fundo escuro)
├── icons/                            # Reservado para ícones customizados que excedam lucide-react
└── illustrations/                    # Reservado para ilustrações de onboarding/estados vazios
```

Diretórios sem arquivos (`icons/`, `illustrations/`) não são versionados vazios no Git e devem ser criados apenas quando receberem o primeiro recurso validado.

## 2. Separação entre matrizes e runtime

- `imagens/`: preserva as matrizes originais em alta resolução entregues após remoção de fundo (e versões anteriores em `.jpeg` permanecem recuperáveis no histórico Git, commit `c537cd48`). **Nunca** referenciar `imagens/` diretamente na interface web.
- `apps/web/public/assets/brand/`: contém exclusivamente os derivados padronizados, recortados com margem proporcional, limpos de artefatos de fundo e otimizados para entrega web com permissão `0644`.
- **Proibição de duplicidade**: não manter arquivos espelhados na raiz de `apps/web/public/` (ex.: `favicon.jpeg` ou `wordmark.jpeg`). O `<link rel="icon">` em `apps/web/index.html` aponta diretamente para `/assets/brand/core-badge.png`.

## 3. Nomenclatura e formatos

- **Nomenclatura**: `kebab-case` minúsculo, sem espaços ou acentos. Recursos da marca utilizam o prefixo `core-` seguido da variante (`badge`, `symbol`, `wordmark`, `lockup-horizontal`, `lockup-vertical`, `showcase`) e, quando aplicável, do sufixo de tema (`-dark`, `-light`).
- **Formatos**:
  - `SVG`: preferencial para logos, símbolos e ícones quando houver arquivo vetorial nativo real. Proibido converter raster para SVG apenas alterando extensão ou encapsulando bitmap sem vetorização legítima.
  - `PNG` (RGBA 8-bit): obrigatório para logos e marcas rasterizadas que exijam transparência real.
  - `WebP`: recomendado para ilustrações e imagens rasterizadas extensas sem necessidade de compatibilidade legada.
  - `JPEG`: restrito a fotografias opacas que não exijam canal alpha.

## 4. Regras de inclusão, substituição e qualidade

Ao adicionar ou substituir qualquer asset em `apps/web/public/assets/`:

1. Preservar o arquivo matriz original em `imagens/` (ou fonte vetorial oficial quando disponível).
2. Confirmar transparência alpha real (sem fundo branco ou quadriculado incorporado).
3. Remover ruídos isolados residuais e halos escuros nas bordas semiautomatizadas antes de publicar.
4. Aparar margens transparentes excessivas preservando proporções, cores e respiro visual consistentes.
5. Garantir permissão de leitura (`0644`) para compatibilidade com containers `nginx` não-root.
6. Atualizar todas as referências e validar carregamento real (`naturalWidth > 0`) sem respostas 404.

## 5. Limitações conhecidas

- **Ausência de matrizes vetoriais (`.svg`)**: todos os recursos atuais da marca são rasterizados (`PNG` RGBA derivados das matrizes fornecidas). Enquanto não houver entrega de vetores nativos pelo design, os `PNG` permanecem como formato canônico.
- **Compatibilidade com fundo claro**: `core-wordmark.png`, `core-symbol.png`, `core-lockup-horizontal.png`, `core-lockup-vertical.png` e `core-showcase.png` utilizam tipografia/segmentos brancos e destinam-se exclusivamente às superfícies escuras do tema atual do CORE (`#0f1419`, `#161d25`). Apenas `core-badge.png` possui contraste próprio tanto em fundos claros quanto escuros (motivo pelo qual é utilizado também como favicon do navegador). Caso seja introduzido tema claro no futuro, será necessário exportar variantes `*-dark-ink` a partir da fonte de design.

## 6. Reutilização futura e avaliação de `@core/brand`

Nesta etapa, o CORE possui apenas uma aplicação frontend (`apps/web`), mantendo os assets em `apps/web/public/assets/brand/` sem criar pacote adicional para evitar complexidade prematura.

Quando surgirem aplicações adicionais (ex.: Portal do Cliente, App Mobile, Console Administrativo separado ou templates de e-mail transacional hospedados), recomenda-se extrair um pacote `@core/brand` em `packages/brand/` exportando os arquivos canônicos e metadados tipados (caminhos, dimensões e variantes claro/escuro), copiados no build de cada app.
