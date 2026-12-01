---
name: verbis-frontend-ui
description: Padrões de UI/UX, identidade visual da marca Verbis, acessibilidade clínica e responsividade total (mobile, tablet e desktop) para desenvolvimento frontend em React, TypeScript e Tailwind CSS.
---

# Diretrizes de Frontend & UI/UX — Verbis

Sempre que criar ou editar componentes, páginas ou estilos em `frontend/`, aplique rigorosamente estas regras:

## 1. Identidade Visual & Tipografia
- **Fontes:** `Plus Jakarta Sans` (títulos, cabeçalhos e marca) e `Inter` (corpo, formulários e leitura clínica).
- **Cores da Marca:**
  - Primária (Verbis Deep Navy): `#0B3B60` (hover `#082C49`)
  - Destaque Voz/IA (Verbis Teal): `#0D9488` e `#0284C7`
  - Fundo da aplicação: `#F8FAFC` | Cards: `#FFFFFF` com borda `#E2E8F0`
- **Semântica Clínica (Guardrail & Auditoria):**
  - Verificado / Aprovado / LGPD: Esmeralda (`#059669`, fundo `#ECFDF5`, borda `#A7F3D0`)
  - Lacunas / Atenção / Pendente: Âmbar (`#D97706`, fundo `#FFFBEB`, borda `#FDE68A`)
  - Gravação Ativa / Bloqueado pelo Agente 4: Carmesim (`#DC2626`, fundo `#FEF2F2`, borda `#FECACA`)

## 2. Responsividade Mobile-First (360px até 1920px+)
- **Zero rolagem horizontal:** Nunca permita overflow lateral (`overflow-x-hidden` no container raiz).
- **Alvos de toque:** Todos os botões, checkboxes e controles interativos devem ter altura mínima de `48px` (`min-h-[48px]`).
- **Inputs sem zoom no iOS:** Campos `<input>`, `<textarea>` e `<select>` devem usar `text-base` (`16px`).
- **Grid adaptativo:** Coluna única no mobile (`grid-cols-1`), 2 colunas no tablet (`md:grid-cols-2`) e layout de 12 colunas em monitores largos (`lg:grid-cols-12` dentro de `max-w-7xl mx-auto`).

## 3. Ergonomia Clínica (Human-in-the-Loop)
- **A IA sugere, o médico decide:** Nunca marque sugestões clínicas como aprovadas automaticamente; exiba controles claros para o médico aceitar, rejeitar ou editar cada item.
- **Transparência de evidência:** Toda sugestão clínica deve exibir visualmente a fonte (`PCDT`, `SIGTAP`, `TUSS`, `ROI_ANS`, `NICE`) e o código de referência em badge legível.
- **Estados explícitos:** Sempre implemente estados visuais claros para *loading* (skeleton ou progresso por agente), *erro amigável* e *lista vazia*.