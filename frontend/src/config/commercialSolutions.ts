export type CommercialSolution = {
  slug: string;
  label: string;
  title: string;
  description: string;
  intro: string;
  image: string;
  width: number;
  height: number;
  alt: string;
  demo: string;
  features: [string, string][];
  steps: [string, string][];
  faq: [string, string][];
};

export const COMMERCIAL_SOLUTIONS: CommercialSolution[] = [
  {
    slug: 'sistema-para-restaurantes',
    label: 'Sistema para restaurantes',
    title: 'Sistema de gestão para restaurantes',
    description:
      'Organize pedidos, cardápio digital, salão, cozinha, delivery e pagamentos com a GastroNexa. Conheça a plataforma e solicite seu teste grátis.',
    intro:
      'Quando pedidos chegam pelo salão, pelo balcão e pelo delivery ao mesmo tempo, anotar tudo em lugares diferentes dificulta o acompanhamento. A GastroNexa conecta essas etapas em uma plataforma de gestão para o seu restaurante.',
    image: 'painel-administracao.webp',
    width: 1050,
    height: 596,
    alt: 'Painel de demonstração da administração com indicadores de vendas',
    demo: '/#plataforma',
    features: [
      [
        'Pedidos em um só lugar',
        'Acompanhe os pedidos de cada canal, veja os itens e acompanhe as mudanças de status durante o preparo e a entrega.',
      ],
      [
        'Operação organizada por função',
        'Atendentes, garçons, cozinha e entregadores têm áreas próprias de trabalho; o administrador gerencia as permissões da equipe.',
      ],
      [
        'Visão da gestão',
        'Consulte informações de vendas, estoque e pagamentos conforme os recursos habilitados. Use esses dados para revisar produtos, horários e desempenho.',
      ],
    ],
    steps: [
      [
        'Configure a operação',
        'Cadastre categorias, produtos, equipe, horários e as modalidades de atendimento que seu estabelecimento utiliza.',
      ],
      [
        'Receba e prepare',
        'O cliente faz o pedido pelo cardápio ou a equipe registra a solicitação. A operação acompanha o andamento.',
      ],
      [
        'Acompanhe os resultados',
        'Confira os pedidos concluídos e os indicadores disponíveis para planejar a próxima rotina.',
      ],
    ],
    faq: [
      [
        'É preciso instalar aplicativo para pedir?',
        'Não. O cliente pode acessar o cardápio pelo navegador usando o link ou QR Code.',
      ],
      [
        'Posso atender no salão e no delivery?',
        'Sim, conforme as modalidades habilitadas e os recursos do plano contratado.',
      ],
      [
        'Como começo a usar?',
        'Escolha um plano e solicite o teste grátis. A equipe analisa o cadastro antes da liberação do acesso.',
      ],
    ],
  },
  {
    slug: 'cardapio-digital',
    label: 'Cardápio digital com QR Code',
    title: 'Cardápio digital com QR Code para restaurantes',
    description:
      'Crie um cardápio digital com fotos, categorias, adicionais e pedidos pelo celular. Conheça os cardápios demonstrativos da GastroNexa.',
    intro:
      'Um cardápio digital vai além de mostrar uma lista de preços: ele ajuda o cliente a escolher, personalizar e revisar o pedido. Com a GastroNexa, seu restaurante apresenta os produtos em um endereço próprio da loja, acessível pelo celular.',
    image: 'salvia-trattoria-480.webp',
    width: 480,
    height: 986,
    alt: 'Vitrine demonstrativa de restaurante com cardápio digital no celular',
    demo: '/#vitrines',
    features: [
      [
        'Link e QR Code',
        'Divulgue o endereço do cardápio no WhatsApp, nas redes sociais ou no salão. O cliente abre o navegador sem instalar aplicativo.',
      ],
      [
        'Produtos e adicionais',
        'Organize categorias, fotos, descrições, preços e opções de personalização. O cliente confere os itens antes de enviar.',
      ],
      [
        'Da escolha ao pedido',
        'O carrinho reúne os itens e os valores; as modalidades de atendimento e pagamento seguem a configuração de cada restaurante.',
      ],
    ],
    steps: [
      [
        'Monte o cardápio',
        'Cadastre os produtos e organize as categorias, opções e disponibilidade.',
      ],
      [
        'Divulgue o acesso',
        'Compartilhe o link com seus clientes ou disponibilize os códigos de mesa.',
      ],
      [
        'Receba o pedido',
        'A equipe acompanha a solicitação na operação, sem precisar transcrever um cardápio em PDF.',
      ],
    ],
    faq: [
      [
        'O cliente precisa baixar um aplicativo?',
        'Não. O cardápio funciona diretamente pelo navegador.',
      ],
      [
        'Posso alterar os produtos depois?',
        'Sim. O administrador pode atualizar o catálogo e suas configurações pelo painel.',
      ],
      [
        'Posso testar antes de contratar?',
        'As vitrines públicas usam dados fictícios para demonstrar a experiência de compra. O teste do seu restaurante depende da aprovação do cadastro.',
      ],
    ],
  },
  {
    slug: 'delivery-proprio',
    label: 'Delivery próprio',
    title: 'Sistema de delivery próprio para restaurantes',
    description:
      'Receba pedidos de delivery e retirada pelo cardápio digital da sua loja. Organize preparo, pagamento e acompanhamento da entrega com a GastroNexa.',
    intro:
      'O delivery próprio é um canal de venda do restaurante: o cliente acessa o cardápio da loja, escolhe os produtos e acompanha o pedido. É uma forma de construir relacionamento direto sem depender exclusivamente de marketplaces.',
    image: 'painel-entrega.webp',
    width: 800,
    height: 700,
    alt: 'Painel demonstrativo de entrega com pedido disponível para retirada',
    demo: '/#vitrines',
    features: [
      [
        'Canal de pedidos da loja',
        'Compartilhe o cardápio com sua marca. O cliente escolhe entrega ou retirada quando essas opções estão habilitadas.',
      ],
      [
        'Endereço e pagamento',
        'O checkout reúne o endereço, os valores e os meios de pagamento disponíveis; a cobrança segue as configurações e validações do servidor.',
      ],
      [
        'Acompanhamento da entrega',
        'A equipe acompanha os status do pedido. O rastreamento pode mostrar o progresso e a localização autorizada do entregador durante uma entrega ativa.',
      ],
    ],
    steps: [
      [
        'Defina a área de atendimento',
        'Configure os horários, as modalidades e as regras de entrega aplicáveis ao restaurante.',
      ],
      [
        'Receba e produza',
        'Os pedidos entram na operação e podem ser acompanhados desde o preparo.',
      ],
      [
        'Organize a saída',
        'A equipe atualiza os status e o cliente acompanha o andamento pelo sistema.',
      ],
    ],
    faq: [
      [
        'Preciso abandonar os marketplaces?',
        'Não. O delivery próprio pode ser um canal adicional; avalie os custos, a logística e o alcance de cada canal.',
      ],
      [
        'A entrega é feita pela GastroNexa?',
        'O software organiza os pedidos e o acompanhamento. A disponibilidade de entregadores e eventuais integrações depende da operação e das configurações contratadas.',
      ],
      [
        'Quais pagamentos são aceitos?',
        'As opções apresentadas dependem dos meios habilitados e das integrações configuradas pelo restaurante.',
      ],
    ],
  },
  {
    slug: 'whatsapp-ia',
    label: 'WhatsApp com IA',
    title: 'Atendimento com IA no WhatsApp para restaurantes',
    description:
      'Conheça a automação de atendimento por WhatsApp da GastroNexa, com orientação ao cardápio, pedidos e possibilidade de atendimento manual.',
    intro:
      'No horário de pico, responder perguntas repetidas e organizar conversas pode tomar tempo da equipe. O atendimento por inteligência artificial da GastroNexa foi desenvolvido para auxiliar esse processo no WhatsApp conectado do restaurante, sem eliminar o controle humano.',
    image: 'painel-atendimento.webp',
    width: 1050,
    height: 647,
    alt: 'Exemplo do painel de atendimento da plataforma',
    demo: '/#apresentacao',
    features: [
      [
        'Atendimento contextual',
        'A automação pode orientar o cliente sobre o cardápio e informações da operação, conforme os recursos e dados configurados para aquele restaurante.',
      ],
      [
        'Fluxo de pedidos',
        'A conversa pode auxiliar a montagem de pedidos e a conferência dos dados necessários. Disponibilidade e regras de pagamento continuam sendo verificadas pelo sistema.',
      ],
      [
        'Controle pela equipe',
        'O administrador dispõe de controles para atendimento manual e devolução da conversa à IA. Cada restaurante tem sua própria configuração.',
      ],
    ],
    steps: [
      [
        'Verifique a disponibilidade',
        'Confirme o plano, o canal WhatsApp compatível e as condições de ativação com a equipe comercial.',
      ],
      [
        'Configure o atendimento',
        'Organize o cardápio e as informações do restaurante antes de habilitar a automação.',
      ],
      [
        'Acompanhe as conversas',
        'Revise o atendimento e assuma manualmente quando necessário.',
      ],
    ],
    faq: [
      [
        'A IA substitui toda a equipe?',
        'Não. Ela auxilia o atendimento; a equipe pode acompanhar e assumir as conversas quando necessário.',
      ],
      [
        'A função depende de configuração?',
        'Sim. A disponibilidade depende do plano, do canal conectado e da configuração do restaurante.',
      ],
      [
        'Posso conhecer o fluxo antes de ativar?',
        'Solicite uma demonstração comercial para verificar as funcionalidades disponíveis e as condições de uso.',
      ],
    ],
  },
  {
    slug: 'sistema-para-pizzarias',
    label: 'Sistema para pizzarias',
    title: 'Sistema para pizzarias com cardápio digital e delivery',
    description:
      'Organize o catálogo de pizzas, adicionais, pedidos e entrega com a GastroNexa. Experimente o cardápio demonstrativo da pizzaria Forno Alto.',
    intro:
      'Uma pizzaria precisa organizar sabores, tamanhos, complementos e observações enquanto recebe pedidos em horários concentrados. A GastroNexa permite estruturar o cardápio e acompanhar a produção e o atendimento em um fluxo digital.',
    image: 'forno-alto-480.webp',
    width: 480,
    height: 986,
    alt: 'Cardápio fictício da pizzaria Forno Alto',
    demo: '/vitrine-demo.html#forno-alto',
    features: [
      [
        'Catálogo de pizzas organizado',
        'Apresente sabores, preços e imagens em categorias que ajudem o cliente a encontrar o que procura. Configure as opções de personalização disponíveis.',
      ],
      [
        'Observações no pedido',
        'O cliente seleciona as opções oferecidas e registra observações; a equipe recebe os detalhes para conferir o preparo.',
      ],
      [
        'Retirada, entrega e salão',
        'Escolha as modalidades de atendimento que fazem sentido para sua pizzaria e acompanhe os pedidos pelo painel.',
      ],
    ],
    steps: [
      [
        'Cadastre sabores e opções',
        'Organize os produtos, tamanhos e adicionais que sua pizzaria realmente oferece.',
      ],
      [
        'Compartilhe sua vitrine',
        'Divulgue o link da loja e os meios de atendimento habilitados.',
      ],
      [
        'Acompanhe a produção',
        'Confira as solicitações, observações e status antes de entregar ou disponibilizar para retirada.',
      ],
    ],
    faq: [
      [
        'Posso ver um exemplo de pizzaria?',
        'Sim. A vitrine Forno Alto permite experimentar o fluxo de compra com produtos e dados fictícios.',
      ],
      [
        'Posso cadastrar adicionais e observações?',
        'Sim, o catálogo oferece opções de personalização e observações de acordo com o cadastro dos produtos.',
      ],
      [
        'O cliente consegue pedir para retirar?',
        'Sim, quando a modalidade de retirada estiver habilitada no restaurante.',
      ],
    ],
  },
  {
    slug: 'sistema-para-hamburguerias',
    label: 'Sistema para hamburguerias',
    title: 'Sistema para hamburguerias com pedidos online',
    description:
      'Organize hambúrgueres, combos, adicionais e pedidos do salão e delivery. Experimente a vitrine demonstrativa da GastroNexa para hamburguerias.',
    intro:
      'Uma hamburgueria precisa que cada pedido chegue com a composição correta: o hambúrguer escolhido, os adicionais, bebidas e observações. Um cardápio digital integrado ajuda a organizar esse fluxo desde a escolha até o atendimento.',
    image: 'braseiro-burger-480.webp',
    width: 480,
    height: 986,
    alt: 'Cardápio fictício da hamburgueria Braseiro Burger',
    demo: '/vitrine-demo.html#braseiro-burger',
    features: [
      [
        'Combos e adicionais',
        'Organize burgers, porções, bebidas e combinações com fotos e descrições. Configure os grupos de complementos conforme seu catálogo.',
      ],
      [
        'Revisão antes do preparo',
        'O cliente visualiza os itens no carrinho e pode conferir as opções escolhidas. A operação recebe os detalhes associados ao pedido.',
      ],
      [
        'Atendimento em vários canais',
        'Acompanhe as solicitações do salão, retirada e delivery de acordo com os módulos e configurações do estabelecimento.',
      ],
    ],
    steps: [
      [
        'Organize o catálogo',
        'Separe os burgers, combos, porções e bebidas em categorias claras.',
      ],
      [
        'Receba pedidos personalizados',
        'O cliente seleciona os produtos e as opções disponíveis antes de confirmar.',
      ],
      [
        'Acompanhe a fila',
        'A equipe confere os itens, atualiza o status e organiza a retirada ou a entrega.',
      ],
    ],
    faq: [
      [
        'Existe uma demonstração de hamburgueria?',
        'Sim. O Braseiro Burger é uma vitrine fictícia que apresenta a navegação, o carrinho e a personalização dos produtos.',
      ],
      [
        'Posso oferecer combos?',
        'Sim. O catálogo permite cadastrar combinações e adicionais conforme as configurações disponíveis.',
      ],
      [
        'Preciso ter delivery?',
        'Não necessariamente. As modalidades de atendimento devem refletir a operação real da hamburgueria.',
      ],
    ],
  },
];
