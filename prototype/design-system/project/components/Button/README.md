# Button

Botão tátil em quatro papéis: `go` (laranja, a decisão que você deve tomar), `pri` (tinta, ação final sem estado), `sec` (contorno) e `ghost` (texto).

- **go** só aparece onde algo espera por você: aprovar uma fase. No máximo um por tela, e ele leva o atalho (`Ctrl ⏎`) num `.kbd` interno.
- **pri** é para ações finais que não carregam estado: Sincronizar, Salvar, Continuar.
- **sec** e **ghost** acompanham: Devolver, Abrir no editor, Cancelar.
- Desabilitado vira rebaixado (`sunken` + `inset`) e fica ao lado de um texto que diz o que falta ("3 de 4 verificados"). Nunca desabilite sem explicar.
- `.sm` (28px) em linhas de tabela e configurações; padrão 34px.
- Rótulo começa com verbo, em caixa de frase.
- Contraste: o rótulo de `go` usa `on-human`; no tema claro fica em 3.5:1. Mantenha o rótulo curto e em peso 500.
