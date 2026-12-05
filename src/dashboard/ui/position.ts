/** Atualiza posição dinâmica em regra da folha local, sem atributos style no DOM. */
export function positionOverlay(id: string, left: number, top: number): void {
  if (!['cmenu', 'rail-tip'].includes(id) || !Number.isFinite(left) || !Number.isFinite(top)) return;
  const sheet = Array.from(document.styleSheets).find((entry) => entry.href && new URL(entry.href).origin === location.origin && new URL(entry.href).pathname.endsWith('/styles.css'));
  if (!sheet) return;
  const selector = `#${id}`;
  let rule = Array.from(sheet.cssRules).find((entry): entry is CSSStyleRule => entry instanceof CSSStyleRule && entry.selectorText === `${selector}[data-positioned]`);
  if (!rule) {
    const index = sheet.insertRule(`${selector}[data-positioned] {}`, sheet.cssRules.length);
    rule = sheet.cssRules[index] as CSSStyleRule;
  }
  rule.style.left = `${Math.round(left)}px`;
  rule.style.top = `${Math.round(top)}px`;
  document.getElementById(id)?.setAttribute('data-positioned', '');
}
