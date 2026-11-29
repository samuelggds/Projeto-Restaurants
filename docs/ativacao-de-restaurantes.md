# Ativação de restaurantes no site oficial da GastroNexa

As quatro vitrines demonstram um pedido completo com dados fictícios. O botão **Ativar meu restaurante** leva ao cadastro do proprietário. O mesmo cadastro abre diretamente pela landing. A vitrine visitada contextualiza a tela. O dono escolhe explicitamente o ramo da sua loja entre as onze categorias disponíveis.

## Cadastro e abertura da loja

- O Super Admin controla o acesso em **Configurações → Assinaturas**. Para oferecer ativação imediata, habilite **Permitir auto cadastro** e desmarque **Exigir aprovação manual**. Com aprovação manual ou cadastro desabilitado, o site oferece contato com a equipe.
- O proprietário confirma o e-mail com um código enviado pelo SMTP da plataforma. A criação ocorre em uma transação, inclui um administrador da própria loja e um período de teste sem débito inicial. A entrada posterior usa o portal privado e respeita a política de autenticação em duas etapas.
- O plano fornece o valor e a duração do teste. O cadastro conta dias de segunda a sexta no fuso de São Paulo. A tolerância após uma fatura vencer segue a política de cobrança separada.
- O formulário de nome e e-mail também oferece a montagem opcional do cardápio. O dono pode escolher fotos do cardápio ou de um prato, digitar os produtos ou começar com o modelo do ramo. A confirmação do e-mail libera os recursos de IA.
- Antes de ativar, o dono confere os nomes, descrições, categorias, preços e fotos. Ele pode pedir uma foto ilustrativa com base no nome e na descrição de um prato. Um item também pode entrar sem foto. Ao ativar com itens revisados, a loja já recebe esses produtos com os valores confirmados. Quem escolhe o modelo recebe os pratos e preços sugeridos do seu ramo.
- No próprio site, o dono autenticado pode fotografar os produtos ou o cardápio impresso. A análise usa os créditos disponíveis e apresenta um rascunho. A foto de produto é aproveitada diretamente. Em uma página de cardápio, cada foto é recortada quando a IA identifica sua associação ao prato. O dono pode trocar a imagem, completar campos e confirmar o que entra no catálogo.
- A loja começa fechada. O dono confere o endereço, a retirada, a entrega e a taxa antes de autorizar a abertura para pedidos. O cardápio público é o do novo restaurante.

## Fotos no cadastro

A câmera e a galeria aceitam JPG, PNG e WebP de até 5 MB por arquivo. A leitura de uma página aproveita a foto do prato quando consegue associá-la ao produto. Para itens sem foto, o dono pode solicitar uma imagem individual ou gerar em sequência as que faltam. A geração usa o nome e a descrição revisados com o GPT-Image-2.6 Sunburst em qualidade alta, a 1024 × 1024 pixels. Os produtos de marcas reconhecidas usam foto própria ou oficial.

A sessão de preparo vale por 90 minutos. Cada e-mail pode solicitar até seis leituras e 24 gerações em 24 horas. Os limites compartilhados da plataforma são 240 leituras e 120 gerações nesse período. A ativação aceita até 100 produtos revisados. As fotos temporárias ficam vinculadas ao e-mail verificado, expiram em duas horas e um processo periódico remove os arquivos vencidos. A ativação copia as imagens selecionadas para os produtos da loja.

## Verificações do fluxo

- Exercitar a chamada da landing e das quatro vitrines em tela pequena e grande, incluindo a alternativa quando a demonstração abre em outra aba.
- No cadastro, visitar a pizzaria e escolher hamburgueria. Conferir que o tipo é obrigatório, que a loja criada tem o catálogo correspondente e que repetir a ativação retorna a mesma loja.
- Verificar autenticação do proprietário, comportamento com aprovação manual, limites de tentativas e separação entre restaurantes.
- No primeiro formulário, selecionar uma foto e confirmar o e-mail. Conferir um preço ausente, editar o prato e gerar uma foto pela descrição antes de ativar. Conferir o catálogo recebido logo após a ativação. Repetir o cadastro sem foto para verificar o modelo do ramo.
- Executar os testes HTTP e PostgreSQL do cadastro e o cenário Playwright em `frontend/e2e/restaurant-trial.spec.ts`. O teste de navegador usa respostas de serviços substituídas. O teste PostgreSQL usa o servidor e o fluxo de login com o transporte SMTP substituído.
