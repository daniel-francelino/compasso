export const LegalPageKey = {
  Privacy: "privacy",
  Terms: "terms",
  DataDeletion: "dataDeletion",
} as const;
export type LegalPageKey = (typeof LegalPageKey)[keyof typeof LegalPageKey];

export type LegalSection = { title: string; paragraphs?: string[]; items?: string[] };

export type LegalDocument = {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
};

export type LegalPageContent = { pt: LegalDocument; en: LegalDocument };

export const company = {
  name: "BEENK SERVICOS DIGITAIS LTDA",
  taxId: "61.733.827/0001-07",
  address:
    "Avenida Marquês de São Vicente, 405, conj. 1804, Várzea da Barra Funda, São Paulo/SP, 01139-001, Brasil",
  phone: "+55 51 99752-0778",
  site: "https://beenk.com.br/",
  email: "vasconcelos.ray28@gmail.com",
  appUrl: "https://rayanavasconcelos.vercel.app",
} as const;

const contactPt = [
  `${company.name}, CNPJ ${company.taxId}`,
  company.address,
  `E-mail: ${company.email}`,
  `Telefone: ${company.phone}`,
  `Site: ${company.site}`,
];

const contactEn = [
  `${company.name}, Brazilian company registry (CNPJ) ${company.taxId}`,
  company.address,
  `Email: ${company.email}`,
  `Phone: ${company.phone}`,
  `Website: ${company.site}`,
];

const privacy: LegalPageContent = {
  pt: {
    title: "Política de Privacidade",
    updated: "Atualizada em 27 de dezembro de 2026",
    intro: `Esta política explica quais dados são tratados no sistema disponível em ${company.appUrl}, operado por ${company.name}, para planejar, aprovar, publicar e medir conteúdos de redes sociais.`,
    sections: [
      {
        title: "Dados recebidos do Instagram",
        paragraphs: [
          "Quando uma conta profissional do Instagram é conectada, com a autorização de quem a administra, recebemos pela API oficial da Meta:",
        ],
        items: [
          "Identificador, nome de usuário, nome e número de seguidores da conta.",
          "Um token de acesso, que permite publicar e ler métricas sem conhecer a senha da conta.",
          "Lista de publicações e stories: identificador, link, tipo, data e um trecho da legenda.",
          "Métricas da conta, das publicações e dos stories, como alcance, visualizações, interações e cliques.",
          "Dados agregados do público (país, cidade, faixa etária e gênero), que não identificam pessoas.",
        ],
      },
      {
        title: "Para que usamos",
        items: [
          "Publicar, no horário combinado, apenas os conteúdos aprovados.",
          "Mostrar resultados e montar relatórios para a equipe e para o cliente dono da conta.",
        ],
        paragraphs: [
          "Não vendemos esses dados, não os usamos para publicidade e não lemos mensagens privadas.",
        ],
      },
      {
        title: "Outros dados tratados",
        items: [
          "Cadastro de quem usa o sistema: nome, e-mail e permissões.",
          "Conteúdos, arquivos, comentários, aprovações e avaliações enviados pelos usuários.",
          "Mensagens enviadas pelo formulário de contato do site.",
          "Logins de contas de um cliente que a equipe optar por guardar, com a senha criptografada.",
          "Cookies necessários para manter o acesso e proteger o formulário contra abuso.",
        ],
      },
      {
        title: "Como protegemos e por quanto tempo guardamos",
        items: [
          "O token do Instagram é guardado criptografado (AES-256-GCM), nunca é exibido e é apagado quando o canal é desconectado.",
          "As métricas e a lista de publicações continuam guardadas após a desconexão, até o fim do contrato ou até um pedido de exclusão.",
          "O acesso aos dados é restrito por perfil de permissão e por marca, com registro das ações sensíveis.",
        ],
      },
      {
        title: "Com quem os dados são compartilhados",
        paragraphs: [
          "Apenas com fornecedores necessários para o sistema funcionar: Supabase (banco de dados e acesso), Cloudflare (arquivos e proteção do formulário), Vercel (hospedagem), Resend (e-mails) e Meta (publicação e métricas). Alguns processam dados fora do Brasil.",
        ],
      },
      {
        title: "Seus direitos",
        paragraphs: [
          "Pela Lei Geral de Proteção de Dados (Lei 13.709/2018), você pode pedir confirmação, acesso, correção, portabilidade e exclusão dos seus dados, além de revogar a autorização. Veja as instruções em /exclusao-de-dados.",
        ],
      },
      { title: "Contato", items: contactPt },
    ],
  },
  en: {
    title: "Privacy Policy",
    updated: "Last updated December 27, 2026",
    intro: `This policy explains what data is processed by the system at ${company.appUrl}, operated by ${company.name}, to plan, approve, publish and measure social media content.`,
    sections: [
      {
        title: "Data received from Instagram",
        paragraphs: [
          "When an Instagram professional account is connected, authorized by the person who manages it, we receive through Meta's official API:",
        ],
        items: [
          "Account identifier, username, name and follower count.",
          "An access token, which allows publishing and reading insights without knowing the account password.",
          "List of posts and stories: identifier, link, type, date and a caption excerpt.",
          "Account, post and story insights, such as reach, views, interactions and taps.",
          "Aggregated audience data (country, city, age range and gender), which does not identify people.",
        ],
      },
      {
        title: "How we use it",
        items: [
          "To publish approved content only, at the agreed time.",
          "To show results and build reports for the team and for the client who owns the account.",
        ],
        paragraphs: [
          "We do not sell this data, do not use it for advertising and do not read private messages.",
        ],
      },
      {
        title: "Other data we process",
        items: [
          "User registration: name, email and permissions.",
          "Content, files, comments, approvals and ratings sent by users.",
          "Messages sent through the website contact form.",
          "Logins of a client's accounts that the team chooses to store, with the password encrypted.",
          "Cookies required to keep you signed in and to protect the form against abuse.",
        ],
      },
      {
        title: "Security and retention",
        items: [
          "The Instagram token is stored encrypted (AES-256-GCM), is never displayed and is deleted when the channel is disconnected.",
          "Insights and the list of posts remain stored after disconnection, until the contract ends or a deletion is requested.",
          "Access is restricted by permission profile and by brand, and sensitive actions are logged.",
        ],
      },
      {
        title: "Who we share data with",
        paragraphs: [
          "Only with the providers needed to run the system: Supabase (database and sign-in), Cloudflare (files and form protection), Vercel (hosting), Resend (email) and Meta (publishing and insights). Some process data outside Brazil.",
        ],
      },
      {
        title: "Your rights",
        paragraphs: [
          "Under the Brazilian General Data Protection Law (Law 13,709/2018) you may request confirmation, access, correction, portability and deletion of your data, and revoke authorization. See /exclusao-de-dados.",
        ],
      },
      { title: "Contact", items: contactEn },
    ],
  },
};

const terms: LegalPageContent = {
  pt: {
    title: "Termos de Serviço",
    updated: "Atualizados em 27 de dezembro de 2026",
    intro: `Estes termos regem o uso do sistema disponível em ${company.appUrl}, operado por ${company.name}. Ao usar o sistema, você concorda com eles.`,
    sections: [
      {
        title: "O serviço",
        paragraphs: [
          "O sistema organiza conteúdos de redes sociais, registra aprovações, publica no Instagram o que foi aprovado e apresenta métricas. O acesso é restrito a pessoas convidadas ou aprovadas.",
        ],
      },
      {
        title: "Responsabilidades de quem usa",
        items: [
          "Manter a confidencialidade do próprio acesso.",
          "Conectar apenas contas que tem autorização para administrar.",
          "Enviar apenas conteúdos sobre os quais tem os direitos necessários.",
          "Cumprir os termos e as políticas do Instagram e da Meta.",
        ],
      },
      {
        title: "Disponibilidade e limites",
        paragraphs: [
          "A publicação e as métricas dependem de serviços de terceiros, inclusive da Meta, que podem falhar, mudar ou impor limites. Quando uma publicação falha, o sistema informa para que ela possa ser refeita ou publicada manualmente. Não garantimos resultados de alcance ou engajamento.",
        ],
      },
      {
        title: "Encerramento",
        paragraphs: [
          "Você pode desconectar o Instagram a qualquer momento. O acesso pode ser suspenso em caso de uso indevido ou fim do contrato.",
        ],
      },
      {
        title: "Lei e foro",
        paragraphs: [
          "Aplica-se a lei brasileira. Fica eleito o foro da comarca de São Paulo/SP, salvo quando a lei garantir outro foro ao consumidor.",
        ],
      },
      { title: "Contato", items: contactPt },
    ],
  },
  en: {
    title: "Terms of Service",
    updated: "Last updated December 27, 2026",
    intro: `These terms govern the use of the system at ${company.appUrl}, operated by ${company.name}. By using the system you agree to them.`,
    sections: [
      {
        title: "The service",
        paragraphs: [
          "The system organizes social media content, records approvals, publishes approved content to Instagram and shows insights. Access is restricted to invited or approved people.",
        ],
      },
      {
        title: "User responsibilities",
        items: [
          "Keep your own access confidential.",
          "Connect only accounts you are authorized to manage.",
          "Send only content you hold the necessary rights to.",
          "Comply with the terms and policies of Instagram and Meta.",
        ],
      },
      {
        title: "Availability and limits",
        paragraphs: [
          "Publishing and insights depend on third-party services, including Meta, which may fail, change or impose limits. When a publication fails, the system reports it so it can be retried or published manually. We do not guarantee reach or engagement results.",
        ],
      },
      {
        title: "Termination",
        paragraphs: [
          "You may disconnect Instagram at any time. Access may be suspended in case of misuse or end of contract.",
        ],
      },
      {
        title: "Governing law",
        paragraphs: [
          "Brazilian law applies. The courts of São Paulo/SP have jurisdiction, unless the law grants a consumer another venue.",
        ],
      },
      { title: "Contact", items: contactEn },
    ],
  },
};

const dataDeletion: LegalPageContent = {
  pt: {
    title: "Exclusão de Dados",
    updated: "Atualizada em 27 de dezembro de 2026",
    intro:
      "Veja como interromper o acesso à sua conta do Instagram e como pedir a exclusão dos dados.",
    sections: [
      {
        title: "Pedir a exclusão",
        items: [
          `Envie um e-mail para ${company.email} com o assunto “Exclusão de dados”.`,
          "Informe o nome de usuário do Instagram e, se tiver, o e-mail do seu cadastro.",
          "Podemos pedir uma confirmação de que a conta é sua.",
          "A exclusão do token, das métricas, da lista de publicações e do cadastro é feita em até 15 dias, e você recebe a confirmação.",
        ],
        paragraphs: [
          "Dados que a lei obriga a manter, como registros de auditoria, podem permanecer pelo prazo legal.",
        ],
      },
      {
        title: "Interromper o acesso por conta própria",
        items: [
          "No sistema, abra a marca, depois Canais, Conexão e Desconectar. O token é apagado.",
          "No Facebook, em Configurações, Integrações comerciais, remova o aplicativo para revogar a autorização na Meta.",
        ],
        paragraphs: [
          "Desconectar não apaga as métricas já coletadas. Para isso, envie o pedido acima.",
        ],
      },
      { title: "Contato", items: contactPt },
    ],
  },
  en: {
    title: "Data Deletion",
    updated: "Last updated December 27, 2026",
    intro: "How to stop access to your Instagram account and how to request data deletion.",
    sections: [
      {
        title: "Request deletion",
        items: [
          `Send an email to ${company.email} with the subject “Data deletion”.`,
          "Include your Instagram username and, if you have one, the email of your account.",
          "We may ask you to confirm the account is yours.",
          "The token, insights, list of posts and registration are deleted within 15 days, and you receive a confirmation.",
        ],
        paragraphs: [
          "Data the law requires us to keep, such as audit records, may remain for the legal period.",
        ],
      },
      {
        title: "Stop access yourself",
        items: [
          "In the system, open the brand, then Canais, Conexão and Desconectar. The token is deleted.",
          "On Facebook, under Settings, Business integrations, remove the app to revoke the authorization at Meta.",
        ],
        paragraphs: [
          "Disconnecting does not delete insights already collected. Send the request above for that.",
        ],
      },
      { title: "Contact", items: contactEn },
    ],
  },
};

export const legalPages: Record<LegalPageKey, LegalPageContent> = {
  [LegalPageKey.Privacy]: privacy,
  [LegalPageKey.Terms]: terms,
  [LegalPageKey.DataDeletion]: dataDeletion,
};

export const legalLinks: { to: string; label: string }[] = [
  { to: "/privacidade", label: "Política de Privacidade" },
  { to: "/termos", label: "Termos de Serviço" },
  { to: "/exclusao-de-dados", label: "Exclusão de Dados" },
];
