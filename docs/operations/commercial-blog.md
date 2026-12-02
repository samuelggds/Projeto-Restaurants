# Blog comercial da GastroNexa

O índice e os seis guias são gerados como HTML estático no build do frontend. O prefixo
`/recursos/blog` usa a área `recursos`, já reservada pelo gerador de slugs de restaurantes.
O Nginx publica apenas documentos conhecidos nos hosts oficiais; domínios próprios de
restaurantes preservam o roteamento existente. URLs desconhecidas dentro do blog retornam 404.

## Publicação e manutenção

- Revisar o conteúdo editorial e os exemplos antes da aprovação; não tratá-los como
  resultados reais de clientes. A publicação não depende de um CMS nem de um banco de dados.
- O catálogo fica em `frontend/src/config/commercialBlog.ts`. As URLs devem permanecer
  estáveis. O sitemap é gerado junto com os documentos; não editar o XML de distribuição à mão.
- Para novos artigos, incluir a rota exata no Nginx e nos dois matchers CSP do Caddy,
  atualizar a versão do arquivo de analytics do blog e os testes correspondentes. Não usar
  uma permissão CSP genérica para qualquer caminho ou domínio de restaurante.
- O controller de analytics do blog é gerado da implementação comercial existente e usa
  a mesma preferência de consentimento, sem carregar a tag em páginas não autorizadas.
- Após CI e deploy, conferir status HTTP 200, canonical, sitemap (14 URLs), leitura sem JS,
  404 para artigo inexistente e isolamento de domínios. Conferir também os headers do Caddy
  e a igualdade do hash do arquivo montado.
- O Search Console já tem o sitemap cadastrado. Verificar o novo processamento e inspecionar
  o índice do blog; rastreamento e posições não são garantidos. Não gerar leads fictícios
  em produção. Validar eventos reais ou em ambiente isolado.
