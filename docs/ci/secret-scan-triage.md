# Triagem da varredura histórica de segredos

## Evidência revisada

A execução agendada `Security Hardening` nº `34929332633` analisou todo o histórico com Gitleaks em modo redigido e reportou 45 ocorrências da regra `generic-api-key`. Os valores não são reproduzidos aqui e não devem ser copiados para issues, PRs ou documentação.

A revisão dos metadados do SARIF mostrou que as 45 ocorrências estão limitadas a três categorias deliberadamente sintéticas: fixtures de CI descartável, arquivos de teste/E2E e arquivos `.env.*.example`. Não foi criada exceção por diretório, extensão, arquivo `.env` ou faixa do histórico.

Cada ocorrência aceita está registrada em `.gitleaksignore` pelo fingerprint exato `commit:path:rule:line`. Assim, uma ocorrência nova, mesmo no mesmo arquivo, continua bloqueando o gate. A lista deve ser revista até 2026-12-15 e sempre que o scanner mudar de versão ou regra.

## Política de classificação

Em 2026-10-07, foram revisados mais dois fingerprints do commit `51783dad61e9dc70090c7d22f65b7f9f3f8f7661`, nos testes `PrintAgentRunner.test.ts` e `LocalConfigStore.test.ts`. Ambos usam a mesma credencial artificial de pareamento, cujo sufixo é uma sequência do alfabeto e números, em testes locais com transporte simulado. As exceções registram somente esses fingerprints históricos; valores novos continuam sujeitos à varredura.

- **Fixture/teste sintético:** pode receber exceção somente após confirmar que pertence a teste, E2E ou CI descartável e não corresponde a credencial emitida por um provedor.
- **Exemplo de configuração:** pode receber exceção somente quando o valor é explicitamente demonstrativo e o arquivo não é fonte de configuração de produção.
- **Indeterminado ou potencialmente real:** não recebe exceção. Deve ser tratado como incidente, com revogação/rotação no provedor apropriado e registro da pendência. A rotação não é feita por automação deste repositório.
- **Histórico Git:** não deve ser reescrito sem autorização específica. Uma exceção histórica não declara uma credencial real como segura; ela só registra uma classificação fundamentada para um finding já revisado.

## Controles preservados

A varredura de PRs, pushes e a varredura histórica agendada continuam ativas. `fetch-depth: 0` é preservado para a execução histórica. O CI também executa um canário isolado que cria um repositório temporário fora do projeto e exige que o Gitleaks detecte um segredo sintético conhecido. O canário nunca é commitado no histórico do GastroNexa.

## Procedimento para um finding novo

1. Não publique o valor em logs adicionais, comentários ou documentação.
2. Registre regra, arquivo, commit e fingerprint redigido.
3. Determine se é fixture comprovadamente sintética, exemplo ou credencial potencialmente real.
4. Para credencial potencialmente real, revogue/rotacione no provedor antes de considerar qualquer exceção.
5. Somente findings comprovadamente sintéticos podem ser adicionados à `.gitleaksignore`, sempre por fingerprint exato e com revisão futura definida.

## Revisão de 2026-11-29 — PR #480

A execução `46291710677` reportou uma ocorrência `generic-api-key` no teste unitário `restaurantWhatsappAiSecurity.test.ts`, linha 63 do commit `aca9d395d78da1848ae00b028ee88e369ca3897c`. A inspeção do código confirmou que se trata de uma revisão fictícia de carrinho usada exclusivamente para validar a gramática de comandos, não de uma credencial de autenticação nem de um segredo emitido por provedor. A fixture agora é criada em tempo de execução pelo gerador de revisões existente. Somente o fingerprint histórico exato foi registrado em `.gitleaksignore`, sem exclusão de arquivos, regras ou diretórios. A revisão da exceção permanece prevista até 2026-12-15. O scanner e o canário de detecção permanecem inalterados.

## Revisão de 2026-11-29 — PR #482

A execução `46306655277` (job `141483437221`) sinalizou uma ocorrência `generic-api-key` na linha 7 de `restaurantWhatsappAiCheckoutPolicy.test.ts`, commit `9e0020001701970c07196cdf0507fa899e235bf2`. A inspeção confirmou uma revisão de carrinho artificial, usada exclusivamente pelo teste do parser e nunca emitida por um provedor ou usada como credencial de autenticação. O teste passa a gerar revisões em tempo de execução com o gerador existente; a segunda revisão do teste de idempotência é derivada para ser necessariamente diferente. A única exceção adicionada é o fingerprint histórico exato, pois o scanner também examina commits anteriores. Nenhuma regra, diretório, arquivo ou faixa de histórico foi excluída. Revisão da exceção prevista até 2026-12-15. Scanner e canário de detecção preservados.
