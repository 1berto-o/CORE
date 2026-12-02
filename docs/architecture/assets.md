# Padrão de Assets e Identidade Visual

## 1. Estrutura definitiva

A arquitetura de recursos visuais do CORE separa **matrizes originais de design** (não servidas em runtime) e **assets padronizados de distribuição web** (fonte única servida em `/assets/`):

```text
design/brand/masters/                 # Matrizes originais RGBA em resolução nativa (não servidas em runtime)
├── core-badge-master.png             # 1024x1024 RGBA — origem do selo circular
├── core-symbol-master.png            # 1024x1024 RGBA — origem do símbolo isolado
├── core-wordmark-master.png          # 1024x1024 RGBA — origem da tipografia "CORE"
├── core-lockup-horizontal-master.png # 1456x720  RGBA — origem do lockup horizontal
├── core-lockup-vertical-master.png   # 1024x1024 RGBA — origem do lockup vertical
└── core-showcase-master.png          # 1024x1024 RGBA — origem do lockup institucional

apps/web/public/assets/
├── brand/                            # Fonte única em runtime (/assets/brand/*, cache Nginx 7d)
│   ├── core-badge.png                # 256x256  RGBA — sidebar, mobile drawer e favicon (claro/escuro)
│   ├── core-symbol.png               # 512x512  RGBA — símbolo isolado (tema escuro)
│   ├── core-symbol-light.png         # 512x512  RGBA — símbolo isolado (tema claro)
│   ├── core-wordmark.png             # 686x186  RGBA — header da sidebar/drawer (tema escuro)
│   ├── core-wordmark-light.png       # 686x186  RGBA — header da sidebar/drawer (tema claro)
│   ├── core-lockup-horizontal.png    # 1245x360 RGBA — login mobile (tema escuro)
│   ├── core-lockup-horizontal-light.png # 1245x360 RGBA — login mobile (tema claro)
│   ├── core-lockup-vertical.png      # 728x660  RGBA — login desktop (tema escuro)
│   ├── core-lockup-vertical-light.png # 728x660 RGBA — login desktop (tema claro)
│   └── core-showcase.png             # 768x768  RGBA — vitrine institucional (tema escuro)
├── icons/                            # Reservado para ícones customizados que excedam lucide-react
└── illustrations/                    # Reservado para ilustrações de onboarding/estados vazios
```

A pasta legada `imagens/` foi descontinuada e removida; os arquivos originais em JPEG permanecem recuperáveis no histórico Git (commit `c537cd48`) e as matrizes PNG RGBA intactas ficam preservadas em `design/brand/masters/`. A aplicação web (`infrastructure/docker/web.Dockerfile`) copia apenas `apps/web` e `packages`, sem depender de diretórios fora de `apps/web/public/assets/`.

## 2. Separação entre matrizes e assets de runtime

- `design/brand/masters/`: preserva as matrizes originais de alta resolução com canal alpha real para reprocessamento futuro, recortes ou geração de novas densidades. Nunca referenciar em código frontend.
- `apps/web/public/assets/brand/`: contém exclusivamente derivados otimizados, recortados com margem proporcional, limpos de halos escuros e artefatos de recorte, com permissão `0644`.
- **Proibição de duplicidade**: não manter arquivos espelhados na raiz de `apps/web/public/`. O favicon em `apps/web/index.html` referencia diretamente `/assets/brand/core-badge.png`.

## 3. Convenções de nomenclatura e formatos

- **Nomenclatura**: `kebab-case` minúsculo, sem espaços ou acentos. Recursos institucionais usam prefixo `core-` + variante (`badge`, `symbol`, `wordmark`, `lockup-horizontal`, `lockup-vertical`, `showcase`), acrescido de `-master` em `design/brand/masters/`.
- **Formatos recomendados**:
  - `SVG`: preferencial para logos, símbolos e ícones quando houver arquivo vetorial nativo real. Proibido converter raster para `.svg` renomeando extensão ou encapsulando bitmap.
  - `PNG` (RGBA 8-bit): obrigatório para logos/marcas rasterizadas com transparência real.
  - `WebP`: indicado para ilustrações ou imagens extensas quando suportado.
  - `JPEG`: restrito a fotografias opacas.

## 4. Como adicionar ou substituir recursos

1. Armazenar a matriz original em `design/brand/masters/` (ou arquivo vetorial oficial).
2. Validar transparência alpha real (`(0, 0, 0, 0)` sem fundo quadriculado/branco embutido).
3. Remover ruídos residuais e halos de borda semiautomatizada; aparar margens transparentes excessivas mantendo proporções originais.
4. Gravar o derivado otimizado em `apps/web/public/assets/brand/` com permissão `0644` (compatível com Nginx não-root).
5. Atualizar referências e validar carregamento real (`naturalWidth > 0`) via `apps/web/e2e/brand-assets.spec.ts`.

## 5. Limitações conhecidas

- **Ausência de matrizes vetoriais (`.svg`)**: todos os arquivos atuais derivam de matrizes rasterizadas.
- **Seleção automática por tema (`getBrandAssetSrc`)**: as variantes originais (`core-wordmark.png`, `core-symbol.png`, `core-lockup-horizontal.png`, `core-lockup-vertical.png`) usam elementos brancos para tema escuro; as variantes `-light.png` derivadas em `Slate-900` (`#0F172A`) + azul institucional (`#3B82F6`) garantem contraste em fundo claro via `getBrandAssetSrc(variant, resolvedTheme)` em `apps/web/src/lib/theme.tsx`. Apenas `core-badge.png` é compartilhado entre ambos os temas.

## 6. Reutilização futura e avaliação de `@core/brand`

Como atualmente apenas `apps/web` consome a identidade visual, não foi criado um pacote `@core/brand` apenas por formalidade. Quando surgirem novas aplicações (Portal do Cliente, App Mobile, Console dedicado ou serviço de e-mails), recomenda-se criar `packages/brand/` reunindo os arquivos de `apps/web/public/assets/brand/` (e metadados de largura/altura/variante), mantendo `design/brand/masters/` como origem única das matrizes.
