# Track

A assinatura do BuilderDev: uma trilha segmentada com um segmento por fase do plano.

- `c` concluída (neutro escuro), `e` entregue e esperando você (laranja com halo), `a` a IA está executando (azul com varredura), sem classe pendente, `b` bloqueada (hachura em `line2`).
- `.lg` (10px) no destaque e no cabeçalho do plano; padrão (8px) em tabelas.
- `.track-lbl` logo abaixo, com `F1…Fn` em mono; o rótulo da fase que espera você fica em `human-ink`.
- Fornecer: um `<i>` por fase, na ordem do plano. A trilha estica para a largura do contêiner.
