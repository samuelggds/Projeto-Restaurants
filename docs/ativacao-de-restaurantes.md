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

As fotos são opcionais. O proprietário pode fotografar a frente e o verso do cardápio, acrescentar páginas ou anexar a foto de um prato. O formulário aceita JPG, PNG e WebP de até 5 MB por arquivo. A leitura começa depois da confirmação do e-mail e reúne os produtos em uma única lista para revisão.

As imagens enviadas servem para identificar os produtos e ler seus dados. A partir do nome e da descrição de cada item identificado, o modelo de imagens configurado no GastroNexa cria uma foto ilustrativa. O dono pode corrigir os dados e usar **Refazer foto com IA** para pedir uma nova versão do prato. Se a geração falhar, pode tentar novamente ou concluir o cadastro com o produto sem foto. Preços ilegíveis ficam em branco para preenchimento. Se uma página estiver cortada ou desfocada, é possível acrescentar outra foto. O dono também pode escolher o cardápio modelo quando preferir começar sem importar produtos.

Ao solicitar o teste, os produtos revisados e suas imagens ficam vinculados ao cadastro. Na aprovação, eles passam a fazer parte do catálogo da loja. A foto de perfil e os banners iniciais vêm da biblioteca da categoria escolhida.

O endereço público usa o nome da loja, por exemplo `/north-hamburgueria`. Se outra loja já usar o nome, a próxima recebe um sufixo curto como `-2`. Os links antigos que continham o identificador do cadastro encaminham ao novo endereço e preservam o destino, inclusive cardápios, mesas e entrada da equipe.

O dono pode autorizar mensagens de WhatsApp no cadastro. A mensagem de boas-vindas reúne três links, cada um com seu ícone e uma orientação de uso. O dono pode divulgar o cardápio aos clientes, compartilhar a entrada da equipe com os funcionários e guardar o link do proprietário. Nesse último, confirma o e-mail cadastrado para abrir o painel privado.

Após confirmar o e-mail no acompanhamento de uma abertura aprovada, o proprietário pode escolher **Copiar link permanente**. O mesmo endereço privado abre a tela de login daquele restaurante em outro computador ou celular, por tempo indeterminado. O proprietário entra com suas credenciais e a verificação de segurança configurada. O superadministrador só precisa substituir ou revogar o link se quiser invalidar o endereço atual.

O lembrete de mensalidade usa a mesma autorização do WhatsApp e verifica se a fatura continua em aberto antes do envio.

## Cadastros do fluxo anterior

A migração preserva os cadastros e as transações anteriores. Quem ainda aguardava pagamento pode solicitar a conversão para o teste grátis pelo acompanhamento. Um pagamento confirmado em um checkout antigo depois dessa conversão é encaminhado para reembolso na transação original. Quem já tinha um pagamento confirmado continua com a primeira mensalidade reconhecida na aprovação ou com a devolução integral em caso de recusa. O webhook assinado e a consulta ao Mercado Pago continuam validando as transações antigas.

## Validação

No backend, `node scripts/runTenantE2E.mjs --restaurant-trials-only` usa um PostgreSQL descartável e provedores externos simulados. O grupo verifica os dois planos, início do teste na aprovação, recusa, autorização do superadministrador, cardápio e isolamento das fotos, cadastros anteriores e reembolsos. No frontend, os cenários Playwright estão em `e2e/marketing-landing.spec.ts`, `e2e/restaurant-trial.spec.ts` e `e2e/admin-welcome-video.spec.ts`.
