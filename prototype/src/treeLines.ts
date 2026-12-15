/** Линии от предков к узлу внутри ветки — по уже уложенным плиткам (координаты в
 *  собственной системе дерева: `offset*` не зависят от CSS-зума окна на ПК). */
export function drawTreeLines(tree: HTMLElement, key: 'tech' | 'hnode'): void {
  const svg = tree.querySelector('.tt-lines');
  if (!svg || !tree.clientWidth) return;
  // Плитки переносятся по ширине окна: после поворота телефона или смены размера линии
  // перерисовываются, хотя разметка та же.
  const size = `${tree.clientWidth}x${tree.clientHeight}`;
  if (tree.dataset.lines === size) return;
  tree.dataset.lines = size;
  const nodes = new Map<string, HTMLElement>();
  for (const node of tree.querySelectorAll<HTMLElement>(`.tt-item[data-${key}]`)) {
    const id = node.dataset[key];
    if (id) nodes.set(id, node);
  }
  let d = '';
  let ok = '';
  for (const node of nodes.values()) {
    for (const p of (node.dataset.pre ?? '').split(' ').filter(Boolean)) {
      const a = nodes.get(p);
      if (!a) continue;
      const x1 = a.offsetLeft + a.offsetWidth / 2;
      const y1 = a.offsetTop + a.offsetHeight;
      const x2 = node.offsetLeft + node.offsetWidth / 2;
      const y2 = node.offsetTop;
      const my = (y1 + y2) / 2;
      const path = `M${x1} ${y1}C${x1} ${my} ${x2} ${my} ${x2} ${y2}`;
      if (a.classList.contains('st-done')) ok += path;
      else d += path;
    }
  }
  svg.innerHTML = `<path d="${d}"/><path class="ok" d="${ok}"/>`;
}
