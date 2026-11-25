// Die Lodge und die mobile Navigation benutzen dasselbe linke Menü.
export function initSideMenu(root) {
  const panel = root.querySelector('#side-panel');
  const triggers = [root.querySelector('#side-btn'), root.querySelector('#mnav')];
  const primary = panel.querySelector('.qm__primary');
  let trigger;

  const close = (restoreFocus = false) => {
    if (panel.hidden) return;
    panel.hidden = true;
    panel.classList.remove('is-in');
    for (const button of triggers) button.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  };

  const open = (button = triggers[0]) => {
    trigger = button;
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'side' }));
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.classList.add('is-in');
    primary.querySelector('span').textContent = triggers[0].offsetParent ? 'Back to Lodge' : 'Close menu';
    trigger.setAttribute('aria-expanded', 'true');
    primary.focus({ preventScroll: true });
  };

  for (const button of triggers) {
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      if (panel.hidden) open(button);
      else close(true);
    });
  }

  window.addEventListener('steezers:popup', (event) => { if (event.detail !== 'side') close(); });
  document.addEventListener('pointerdown', (event) => {
    if (!panel.contains(event.target) && !triggers.some((button) => button.contains(event.target))) close();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close(true);
  }, true);

  return { panel, open, close };
}
