export const BLOG_PATH = '/recursos/blog';
export const BLOG_TITLE = 'Blog da GastroNexa: gestão e tecnologia para restaurantes';
export const BLOG_DESCRIPTION =
  'Guias práticos para organizar pedidos, cardápios digitais, delivery, atendimento e gestão de restaurantes.';

export type BlogArticle = {
  slug: string;
  category: string;
  title: string;
  description: string;
  solutionSlug: string;
  intro: string;
  sections: [string, string][];
  checklist: string[];
};

// Editorial content is first-party, not loaded from tenant or customer data.
export const BLOG_ARTICLES: BlogArticle[] = [
  {
    slug: 'como-criar-cardapio-digital-qr-code',
    category: 'Cardápio digital',
    title: 'Como criar um cardápio digital com QR Code',
    description:
      'Aprenda a organizar produtos, publicar seu cardápio digital, testar códigos QR e receber pedidos pelo celular sem complicar a rotina do salão.',
    solutionSlug: 'cardapio-digital',
    intro:
      'Um cardápio digital útil não é apenas uma foto do menu impresso. Ele deve ajudar o cliente a escolher e a equipe a receber o pedido correto. Comece com uma versão pequena, teste no salão e amplie quando o fluxo estiver funcionando.',
    sections: [
      [
        '1. Organize o catálogo antes de publicar',
        'Separe entradas, pratos, bebidas e sobremesas em categorias. Para cada item, registre nome, preço, descrição e opções de personalização. Use fotos que representem a porção servida. Diferencie adicionais pagos de escolhas gratuitas, como retirar cebola. Se um item acabar, retire sua disponibilidade em vez de receber pedidos que não consegue atender.',
      ],
      [
        '2. Escolha entre consulta e pedido digital',
        'Um menu de consulta mostra os produtos; um cardápio com pedidos permite montar um carrinho e enviar a solicitação à operação. Defina se o cliente fará o pedido sozinho, se o garçom continuará registrando tudo ou se ambos os fluxos serão usados. Para mesas, o código deve identificar a mesa correta sem expor dados de outros clientes.',
      ],
      [
        '3. Prepare e teste o QR Code',
        'Imprima uma amostra com contraste alto e espaço livre ao redor do código. Teste em celulares diferentes, com pouca luz e pela rede móvel, antes de colocar em todas as mesas. Use um endereço estável para não precisar reimprimir códigos a cada alteração de preço. Mantenha uma alternativa de atendimento para quem não consegue escanear.',
      ],
      [
        '4. Valide o caminho completo do pedido',
        'Simule um prato com adicional, uma bebida indisponível e uma alteração de quantidade. Confira os valores apresentados, a identificação da mesa e a chegada à cozinha. Depois, simule o cancelamento e confira o procedimento de pagamento. A equipe precisa saber quem acompanha cada etapa.',
      ],
      [
        '5. Acompanhe o uso na primeira semana',
        'Anote dúvidas repetidas dos clientes, tempo de atendimento e pedidos que exigiram correção. Atualize descrições e fotos conforme as dúvidas reais. Se o código não abrir rapidamente, revise a conexão e o tamanho das imagens. O objetivo é facilitar o pedido, não obrigar todos os clientes a usar o celular.',
      ],
    ],
    checklist: [
      'Catálogo com preços e adicionais conferidos',
      'QR Code testado em celulares reais',
      'Pedido de teste recebido pela cozinha',
      'Alternativa de atendimento disponível',
    ],
  },
  {
    slug: 'como-montar-delivery-proprio',
    category: 'Delivery',
    title: 'Como montar um delivery próprio para seu restaurante',
    description:
      'Planeje um canal de delivery próprio: custos, área de entrega, cardápio, pagamentos, operação da cozinha e divulgação direta aos clientes.',
    solutionSlug: 'delivery-proprio',
    intro:
      'Ter um canal próprio de delivery permite desenvolver uma relação direta com os clientes. Isso não significa que o canal será gratuito ou que você precisa abandonar marketplaces. Comece calculando o custo por pedido e a capacidade de entrega do seu restaurante.',
    sections: [
      [
        '1. Calcule a margem antes de definir preços',
        'Considere ingredientes, embalagem, taxas de pagamento, entrega, descontos e a parcela de custos operacionais. Em um exemplo hipotético, um pedido de R$ 50 com R$ 18 de ingredientes, R$ 3 de embalagem, R$ 2 de pagamento e R$ 8 de entrega deixa R$ 19 antes dos demais custos. Se o restaurante absorver um cupom de R$ 5, restam R$ 14. Use seus próprios números para definir preço e pedido mínimo.',
      ],
      [
        '2. Delimite a área de atendimento',
        'Comece por bairros que sua equipe consegue atender com regularidade. Considere trânsito, horário de pico, disponibilidade de entregadores e qualidade do alimento após o transporte. Defina taxa, prazo estimado e regras para endereços fora da cobertura. Evite prometer um prazo que a cozinha e os entregadores não podem cumprir.',
      ],
      [
        '3. Monte um cardápio adequado para entrega',
        'Priorize produtos que viajam bem e embalagens que evitam vazamentos. Descreva tamanho, acompanhamentos e adicionais para reduzir dúvidas. Se os preços do salão e do delivery forem diferentes, deixe o valor do canal claro antes da confirmação. Revise disponibilidade e horário de pedidos todos os dias.',
      ],
      [
        '4. Organize pagamento, preparo e saída',
        'Determine quem confirma o pedido, quem inicia o preparo e quem confere a embalagem. Verifique a confirmação do pagamento pelo canal oficial; uma imagem de comprovante não substitui a confirmação financeira. Registre pedidos cancelados e defina como o cliente poderá entrar em contato em caso de atraso.',
      ],
      [
        '5. Divulgue e acompanhe o canal próprio',
        'Coloque o link do cardápio nas redes sociais, nas embalagens e no WhatsApp comercial, respeitando as preferências de comunicação. Acompanhe pedidos concluídos, cancelamentos, custo de entrega e margem por canal. Use esses indicadores para decidir se vale ampliar a área ou ajustar o menu.',
      ],
    ],
    checklist: [
      'Margem calculada com custos reais',
      'Área, taxa e horário definidos',
      'Fluxo de pagamento e entrega testado',
      'Link do cardápio divulgado',
    ],
  },
  {
    slug: 'como-automatizar-pedidos-whatsapp-ia',
    category: 'WhatsApp e IA',
    title: 'Como automatizar pedidos pelo WhatsApp com IA',
    description:
      'Entenda como organizar um atendimento automatizado no WhatsApp com cardápio atualizado, confirmação de pedido, pagamento e transferência para a equipe.',
    solutionSlug: 'whatsapp-ia',
    intro:
      'A automação do WhatsApp pode reduzir perguntas repetidas e facilitar o recebimento de pedidos. O atendimento precisa, porém, usar informações reais da loja e reconhecer quando é necessário chamar uma pessoa. Um bot que inventa preços ou promete um pagamento não confirmado cria novos problemas.',
    sections: [
      [
        '1. Defina o que o atendimento pode responder',
        'Liste as perguntas mais comuns: horário, endereço, cardápio, preço e modalidades de atendimento. Use o catálogo e as configurações do estabelecimento como fonte. Se o cliente perguntar por um produto que não existe, ofereça o cardápio ou peça esclarecimento em vez de inventar uma opção.',
      ],
      [
        '2. Colete apenas os dados necessários',
        'Para um pedido, confirme itens, quantidades, adicionais e modalidade de atendimento. Solicite endereço somente quando necessário para entrega. Se uma mensagem estiver incompleta, faça uma pergunta objetiva. Evite pedir senhas, códigos bancários ou dados que não sejam necessários para concluir a operação.',
      ],
      [
        '3. Confirme o pedido antes de registrar',
        'Apresente um resumo com produtos, valores e entrega, quando aplicável. Peça confirmação explícita antes de registrar. O sistema deve consultar disponibilidade e regras comerciais no backend, não depender da interpretação da IA. Mensagens repetidas não devem gerar novos pedidos automaticamente.',
      ],
      [
        '4. Separe pedido de pagamento',
        'Quando o pagamento for via Pix, apresente instruções geradas pelo sistema e confira o estado pela integração de pagamento. Não trate um comprovante enviado no chat como prova definitiva. Se houver falha ou dúvida, informe a situação e encaminhe para a equipe, sem prometer que o pedido já foi pago.',
      ],
      [
        '5. Planeje a intervenção humana',
        'Defina quando o atendente assume a conversa: reclamações, pedidos especiais, endereço fora da área ou falhas de pagamento. Teste com mensagens curtas, erros de digitação e pedidos ambíguos antes de liberar a automação. Acompanhe conversas que precisaram de correção para ajustar o fluxo.',
      ],
    ],
    checklist: [
      'Catálogo e horários atualizados',
      'Resumo do pedido confirmado pelo cliente',
      'Pagamento verificado pelo sistema',
      'Atendimento humano disponível',
    ],
  },
  {
    slug: 'como-organizar-pedidos-pizzaria',
    category: 'Pizzarias',
    title: 'Como organizar os pedidos de uma pizzaria',
    description:
      'Estruture tamanhos, sabores, bordas, adicionais, fila de preparo e entregas para evitar erros nos pedidos de pizza durante horários de pico.',
    solutionSlug: 'sistema-para-pizzarias',
    intro:
      'Em uma pizzaria, o mesmo sabor pode ter vários tamanhos e preços. Pedidos com metade de cada sabor, borda e adicionais podem tornar a conferência difícil. O primeiro passo é criar regras claras de montagem antes de organizar a fila da cozinha.',
    sections: [
      [
        '1. Padronize tamanhos e preços',
        'Defina quais tamanhos existem e quantos sabores cada um aceita. Se a loja usa pizza meio a meio, determine como o preço é calculado e informe essa regra ao cliente antes da confirmação. Cadastre bordas e adicionais separadamente, com limites e valores consistentes. Não deixe a cozinha decidir preços durante o preparo.',
      ],
      [
        '2. Registre o pedido de forma estruturada',
        'Use campos distintos para tamanho, sabores, borda, adicionais e observações. Um exemplo de conferência: pizza grande, dois sabores, borda de queijo, sem cebola no primeiro sabor. Essa descrição deve chegar à produção sem depender de uma mensagem solta. Quando houver dúvida sobre uma combinação, confirme antes de iniciar.',
      ],
      [
        '3. Organize a fila conforme a capacidade',
        'Determine a capacidade do forno, o tempo de montagem e quem acompanha a saída. Em horários de pico, atualize a previsão de preparo de acordo com os pedidos em andamento. Separe a identificação de mesa, retirada e entrega sem perder a ordem e a rastreabilidade.',
      ],
      [
        '4. Faça uma conferência na expedição',
        'Identifique as caixas com o número do pedido. Confira sabores, quantidade de pizzas, bebidas e adicionais antes de entregar. Registre quando o pedido sai para entrega ou fica disponível no balcão. Tenha um procedimento para erros de produção e cancelamentos.',
      ],
      [
        '5. Use indicadores para melhorar a rotina',
        'Registre os horários de maior demanda, os itens que atrasam a produção e as ocorrências de pedido incorreto. Compare as mesmas faixas de horário ao longo de algumas semanas. Ajuste catálogo, equipe e previsão de entrega com base nos dados, sem tentar aumentar pedidos além da capacidade disponível.',
      ],
    ],
    checklist: [
      'Regras de sabores e preços definidas',
      'Bordas e adicionais organizados',
      'Fila e responsáveis definidos',
      'Conferência antes da saída',
    ],
  },
  {
    slug: 'como-gerenciar-hamburgueria',
    category: 'Hamburguerias',
    title: 'Como gerenciar uma hamburgueria com mais controle',
    description:
      'Aprenda a organizar fichas de produtos, combos, adicionais, estoque, produção e indicadores de margem em uma hamburgueria.',
    solutionSlug: 'sistema-para-hamburguerias',
    intro:
      'Uma hamburgueria precisa controlar a variedade de combinações sem deixar que a personalização atrase a chapa. A gestão começa no catálogo, passa pelo estoque e termina na conferência do pedido e na avaliação da margem.',
    sections: [
      [
        '1. Crie fichas de montagem',
        'Registre os componentes de cada hambúrguer, como pão, carne, queijo, molho e acompanhamentos. Defina o que pode ser removido ou adicionado. Para os combos, especifique porção e bebida incluídas e quais trocas têm cobrança extra. Uma ficha consistente facilita a produção e o treinamento.',
      ],
      [
        '2. Relacione preço e custo',
        'Calcule a quantidade de cada insumo utilizado e o custo da embalagem. Um hambúrguer vendido por R$ 28 com R$ 11 de ingredientes e embalagem deixa R$ 17 antes das taxas e demais despesas. Esse exemplo não é uma margem recomendada; calcule os valores da sua loja, incluindo desperdícios e custos de cada canal.',
      ],
      [
        '3. Organize a disponibilidade',
        'Revise o estoque de itens críticos antes de abrir. Se faltar um ingrediente, defina quais produtos ou adicionais ficam indisponíveis. Controle perdas e faça conferências físicas periódicas. Não aceite um pedido apenas porque o produto aparece no catálogo se a cozinha não consegue prepará-lo.',
      ],
      [
        '4. Separe produção e conferência',
        'Defina uma sequência entre chapa, montagem, embalagem e expedição. As alterações solicitadas pelo cliente precisam ficar visíveis em cada etapa necessária. Confira itens e bebidas pelo número do pedido, não apenas pelo nome do cliente. Use status de preparo e saída para manter o atendimento informado.',
      ],
      [
        '5. Acompanhe os resultados',
        'Compare pedidos concluídos, tempo de preparo, cancelamentos e custo dos produtos. Revise os combos com pouca margem e os adicionais que mais geram confusão. Faça alterações pequenas e acompanhe o efeito antes de mudar o cardápio inteiro.',
      ],
    ],
    checklist: [
      'Fichas de montagem e combos definidos',
      'Custos e taxas calculados',
      'Insumos críticos conferidos',
      'Conferência de embalagem definida',
    ],
  },
  {
    slug: 'como-reduzir-erros-pedidos-restaurante',
    category: 'Gestão de restaurantes',
    title: 'Como reduzir erros nos pedidos de um restaurante',
    description:
      'Conheça práticas de organização de pedidos, conferência, permissões da equipe e acompanhamento de falhas para melhorar a operação do restaurante.',
    solutionSlug: 'sistema-para-restaurantes',
    intro:
      'Um pedido incorreto pode surgir na escolha do cliente, na transcrição, na cozinha ou na entrega. Para reduzir erros, identifique onde eles começam. Um sistema de pedidos ajuda quando existe um processo claro para toda a equipe, e não apenas uma nova tela para registrar vendas.',
    sections: [
      [
        '1. Identifique a origem das falhas',
        'Durante alguns dias, registre erros por categoria: item trocado, adicional ausente, mesa errada, pagamento não confirmado ou entrega incorreta. Anote a etapa em que o problema foi detectado e a correção necessária. Não use esse registro para expor clientes ou culpar funcionários; ele serve para encontrar padrões.',
      ],
      [
        '2. Use uma identificação única por pedido',
        'Todos os setores precisam trabalhar com a mesma referência de pedido. Garçom, cozinha e expedição devem consultar itens e observações consistentes. Evite transcrever informações entre aplicativos ou papéis sem conferência. Se houver alteração após o início do preparo, defina quem pode autorizá-la e como a cozinha será avisada.',
      ],
      [
        '3. Valide disponibilidade e valores',
        'Antes de confirmar, verifique se produtos e adicionais estão disponíveis e se os preços correspondem ao catálogo. A confirmação deve ocorrer no servidor, especialmente quando vários clientes pedem ao mesmo tempo. Defina como tratar pagamentos pendentes, cancelamentos e duplicidades para não cobrar ou preparar o mesmo pedido duas vezes.',
      ],
      [
        '4. Distribua responsabilidades',
        'O atendente registra e acompanha solicitações; a cozinha controla o preparo; a expedição confere a saída. A administração define permissões e analisa ocorrências. Cada função deve acessar apenas o que precisa para trabalhar. Em caso de erro, registre a correção de maneira que o histórico permaneça compreensível.',
      ],
      [
        '5. Meça e revise o processo',
        'Divida a quantidade de pedidos com erro pelo total de pedidos concluídos no mesmo período. Por exemplo, 8 erros em 200 pedidos correspondem a 4%, considerando um erro contabilizado por pedido. Compare períodos equivalentes e investigue os motivos. Priorize uma melhoria por vez, como conferir adicionais ou organizar a passagem da cozinha para a entrega.',
      ],
    ],
    checklist: [
      'Tipos de erro registrados',
      'Identificação única em todas as etapas',
      'Valores e disponibilidade conferidos',
      'Indicadores revisados com a equipe',
    ],
  },
];

export function blogArticlePath(slug: string) {
  return BLOG_PATH + '/' + slug;
}

export function commercialBlogPaths() {
  return [BLOG_PATH, ...BLOG_ARTICLES.map((article) => blogArticlePath(article.slug))];
}
