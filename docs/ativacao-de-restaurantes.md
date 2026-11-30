# Teste grátis para restaurantes na GastroNexa

## Do cadastro ao acesso

O botão **Solicitar teste grátis** na seção das quatro vitrines leva ao cadastro. O visitante pode experimentar um pedido nas lojas de demonstração ou seguir direto para o formulário.

| Plano | Duração do teste |
| --- | --- |
| Entrada | 7 dias úteis |
| Avançado | 15 dias úteis |

O teste começa no instante em que o superadministrador aprova a abertura. A contagem considera segunda a sexta no fuso de São Paulo, pulando sábados e domingos. O prazo fica registrado com o plano escolhido e a data de término aparece no acompanhamento após a aprovação.

1. O proprietário informa os dados do restaurante, escolhe o ramo da loja e o plano, confere o preço mensal para depois do teste e confirma o e-mail. Pode usar o cardápio da categoria ou enviar fotos já no cadastro para revisar os produtos com IA.
2. Ao solicitar o teste, o dono recebe um protocolo. A solicitação entra na fila do superadministrador sem exigir cartão, Pix ou pagamento inicial. O proprietário acompanha a decisão em `/ativar/restaurante?acompanhar=1` com o e-mail verificado.
3. A aprovação cria o restaurante, seu administrador, o catálogo e a assinatura em teste. A loja recebe foto de perfil, capa e banners de acordo com uma das onze categorias. O dono pode trocar as imagens no painel e assistir à apresentação na Central de ajuda. Em caso de recusa, o acompanhamento mostra o motivo e o cadastro grátis termina sem cobrança.
4. A cobrança posterior segue o ciclo de mensalidades do painel. O dono pode escolher Pix ou autorizar a renovação automática no cartão. Se o cartão for recusado, pode pagar a fatura aberta por Pix.

## Cardápio e avisos

A foto do cardápio é opcional. O formulário aceita JPG, PNG e WebP de até 5 MB por arquivo. O proprietário pode aproveitar a foto de um prato, revisar os recortes de uma página do cardápio ou pedir uma imagem ilustrativa gerada a partir do nome e da descrição. As imagens revisadas e selecionadas ficam vinculadas à solicitação até a decisão. A foto de perfil e os banners iniciais vêm de uma biblioteca por categoria.

O dono pode autorizar mensagens de WhatsApp no cadastro. Após aprovação, a mensagem traz o cardápio público, a entrada da equipe e o acompanhamento pelo qual o dono confirma o e-mail para entrar no painel privado. O lembrete de mensalidade usa a mesma autorização e verifica se a fatura continua em aberto antes do envio.

## Cadastros do fluxo anterior

A migração preserva os cadastros e as transações anteriores. Quem ainda aguardava pagamento pode solicitar a conversão para o teste grátis pelo acompanhamento. Um pagamento confirmado em um checkout antigo depois dessa conversão é encaminhado para reembolso na transação original. Quem já tinha um pagamento confirmado continua com a primeira mensalidade reconhecida na aprovação ou com a devolução integral em caso de recusa. O webhook assinado e a consulta ao Mercado Pago continuam validando as transações antigas.

## Validação

No backend, `node scripts/runTenantE2E.mjs --restaurant-trials-only` usa um PostgreSQL descartável e provedores externos simulados. O grupo verifica os dois planos, início do teste na aprovação, recusa, autorização do superadministrador, cardápio e isolamento das fotos, cadastros anteriores e reembolsos. No frontend, os cenários Playwright estão em `e2e/marketing-landing.spec.ts`, `e2e/restaurant-trial.spec.ts` e `e2e/admin-welcome-video.spec.ts`.
