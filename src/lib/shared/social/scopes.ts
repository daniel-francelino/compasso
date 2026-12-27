export const INSTAGRAM_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "instagram_manage_insights",
] as const;

export const instagramScopeLabels: Record<(typeof INSTAGRAM_SCOPES)[number], string> = {
  instagram_basic: "Ler dados do perfil",
  instagram_content_publish: "Publicar conteúdos",
  instagram_manage_insights: "Ler métricas",
};
