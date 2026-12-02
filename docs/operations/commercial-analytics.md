# Google Analytics comercial

- Fluxo GA4: `G-XWQS254MB2` (ID público, não é segredo).
- Escopo: hosts oficiais HTTPS e rotas comerciais enumeradas; não inclui painéis, cardápios,
  domínios próprios de restaurantes, prévias incorporadas ou consultas de acompanhamento.
- Consent Mode básico: script de terceiros bloqueado até autorização; publicidade e personalização
  desativadas; escolha revogável. Cookies de medição configurados para 90 dias.
- Parâmetros de URLs desconhecidos bloqueiam a medição. O contexto de eventos usa somente a rota
  permitida e a origem do referenciador, sem query strings, valores de formulários ou IDs de clientes.
- Eventos: `page_view`, `trial_cta_click`, `demo_click`, `generate_lead` (tipo `contact` ou
  `trial`). O último é disparado após confirmação da API; criar um rascunho ou solicitar código
  não equivale a enviar o pedido para análise. Solicitações retomadas na tela de acompanhamento
  não são medidas. Não é um relatório financeiro nem substitui registros do backend.

## Antes de homologar em produção

1. No fluxo GA4, mantenha Métrica otimizada e coleta de dados fornecidos pelo usuário desativadas;
   não vincule Google Ads nem habilite sinais do Google para esta finalidade.
2. Valide a CSP do Caddy: somente as páginas comerciais devem permitir os endpoints GA4. A
   configuração do gateway é um arquivo montado no host; confirme que o Caddy efetivamente
   recebeu a versão revisada e foi recarregado pelo procedimento autorizado de infraestrutura.
   Não substitua a política global por uma CSP permissiva.
3. Após o deploy, abra uma página comercial em navegação privada. Antes de consentir, nenhuma
   requisição à tag GA4 deve ocorrer. Recuse, navegue novamente e confirme que não há requisições.
4. Aceite e verifique page_view no relatório Em tempo real/DebugView. Revogue nas preferências
   e confirme que os eventos cessam. Verifique também cardápios e painéis: não devem carregar a tag.
5. Valide a conversão em ambiente de teste controlado; não cadastre restaurantes fictícios em
   produção somente para testar o Analytics. Marque `generate_lead` como evento principal
   no GA4. Não atribua receita fictícia a leads.

A autorização técnica não substitui revisão da política de privacidade e das configurações da
propriedade. Bloqueadores de anúncios, recusa e restrições de armazenamento podem reduzir os totais.
