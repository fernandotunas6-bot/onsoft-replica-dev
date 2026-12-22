/** O iframe do GIS fica ~20 px mais largo do que a largura pedida. */
const GIS_IFRAME_EXTRA_PX = 20;

/**
 * Largura a pedir ao Google para o botão. Antes media-se o contentor ainda escondido
 * (`clientWidth` 0), caía-se nos 360 por omissão e o iframe de 380 px alargava a página
 * para 428 px em todos os telemóveis testados (análise 23, P2-7). Agora conta a largura
 * do contentor visível, nunca mais do que o ecrã menos as margens, e o GIS entre 200 e 400.
 */
export function googleButtonWidth(containerWidth: number, viewportWidth: number): number {
  const limits = [viewportWidth - 48];
  if (containerWidth > 0) limits.push(containerWidth);
  const available = Math.floor(Math.min(...limits)) - GIS_IFRAME_EXTRA_PX;
  return Math.max(200, Math.min(400, available));
}
