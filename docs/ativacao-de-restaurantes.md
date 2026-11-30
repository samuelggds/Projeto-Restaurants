# Abertura de restaurantes na GastroNexa

## Da vitrine ao primeiro pedido

1. O visitante pode simular um pedido nas quatro vitrines ou usar **Cadastrar meu restaurante** diretamente na seção de cardápios. No cadastro, ele escolhe o ramo da própria loja entre onze categorias.
2. O proprietário informa os dados do restaurante e confirma o e-mail. Pode usar o cardápio inicial da categoria ou enviar fotos já no formulário de cadastro. Ao usar a IA, revisa os produtos, os preços e as imagens antes de salvar. Uma foto ilustrativa pode ser gerada a partir do nome e da descrição do prato.
3. O cliente escolhe um dos planos à venda. A plataforma salva o cadastro, o cardápio e o valor da primeira mensalidade. O checkout do Mercado Pago recebe esse valor e permite pagar por Pix ou cartão segundo a disponibilidade do provedor.
4. Depois que o pagamento é confirmado, aparece **Solicitar abertura do sistema**. O cliente acompanha a decisão em `/ativar/restaurante?acompanhar=1` após confirmar o e-mail. Fechar o navegador ou retornar do checkout preserva a solicitação.
5. O superadministrador analisa as solicitações enviadas. A aprovação cria o restaurante, o administrador, a vitrine, a assinatura ativa e a primeira fatura já paga. O período da assinatura começa na aprovação. O cadastro público dispensa dias de teste.
6. O dono acessa o painel pelo acompanhamento, pode assistir à apresentação inicial e revê-la pela Central de ajuda. Antes de receber pedidos, confere no painel o endereço, os horários e as modalidades de atendimento.

## Cardápio e identidade visual

A escolha da vitrine de exemplo identifica a demonstração visitada. A categoria selecionada pelo proprietário define os produtos sugeridos, a foto de perfil, a capa e os dois banners iniciais. Essas imagens vêm de uma biblioteca por categoria. O proprietário pode substituí-las no painel. Quem revisa os próprios produtos já recebe esse catálogo na aprovação.

A área de fotos aceita JPG, PNG e WebP de até 5 MB por arquivo. O proprietário pode usar a foto de um produto, aproveitar recortes identificados em um cardápio ou pedir a geração de imagens dos pratos. A sessão de preparo vale por 90 minutos. As imagens selecionadas no cadastro ficam vinculadas à solicitação até a decisão. Os rascunhos sem vínculo expiram em duas horas.

## Confirmação e devolução do pagamento

O backend cria o checkout usando o plano e o valor registrados. O webhook em `POST /restaurant-trials/payment-webhook` valida a assinatura do Mercado Pago e consulta o pagamento com as credenciais da plataforma. A confirmação exige a mesma transação, solicitação, moeda e valor. Em produção, a transação deve ser real. Os parâmetros de retorno do navegador servem apenas para navegação.

A recusa registra o motivo e agenda o reembolso integral da transação original. O cliente acompanha a devolução pelo mesmo cadastro. O sistema só mostra o reembolso como concluído depois de verificar o valor integral no Mercado Pago. O processo periódico repete tentativas com falha e usa uma chave de idempotência específica do pagamento.

## Configuração e testes

O fluxo depende do SMTP da plataforma para verificar o e-mail e de `PLATFORM_MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET` (ou a configuração de rotação `MP_WEBHOOK_SECRETS`), `FRONTEND_URL` e `BACKEND_URL` para o checkout e o webhook. As URLs públicas de produção precisam usar HTTPS. As migrações do cadastro e do tutorial devem ser aplicadas antes de publicar a aplicação.

Para validar o backend com PostgreSQL descartável, execute `node scripts/runTenantE2E.mjs --restaurant-trials-only` no diretório backend. Os cenários de navegador ficam em `frontend/e2e/marketing-landing.spec.ts`, `frontend/e2e/restaurant-trial.spec.ts` e `frontend/e2e/admin-welcome-video.spec.ts`. Os testes financeiros simulam as respostas do Mercado Pago.
