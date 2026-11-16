---
sections: [Linha de base, Orçamento]
gates: [performance]
roles: [performance, testes]
research: false
---

# Performance

Em `## Linha de base`, fixe métricas, entradas e ambiente para repetir a medição. Em `## Orçamento`, indique os limites aceitáveis e as unidades.
O `verify` da última fase roda a medição no mesmo cenário e falha se o orçamento estourar. Declare o portão `performance` nessa fase.
