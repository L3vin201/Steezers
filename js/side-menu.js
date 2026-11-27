// Ein gemeinsames Seitenmenü für alle Ansichten ausserhalb der Fahrt.
export function initSideMenu(root) {
  const panel = root.querySelector('#side-panel');
  const trigger = root.querySelector('#side-btn');
  const home = root.querySelector('.screen--main');
  const primary = panel.querySelector('.qm__primary');

  const close = (restoreFocus = false) => {
    if (panel.hidden) return;
    panel.hidden = true;
    panel.classList.remove('is-in');
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  };

  const open = () => {
    window.dispatchEvent(new CustomEvent('steezers:popup', { detail: 'side' }));
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.classList.add('is-in');
    primary.querySelector('span').textContent = home.hidden ? 'Close menu' : 'Back to Lodge';
    trigger.setAttribute('aria-expanded', 'true');
    primary.focus({ preventScroll: true });
  };

  trigger.addEventListener('click', (event) => {
    event.stopPropagation();
    if (panel.hidden) open();
    else close(true);
  });

  window.addEventListener('steezers:popup', (event) => { if (event.detail !== 'side') close(); });
  document.addEventListener('pointerdown', (event) => {
    if (!panel.contains(event.target) && !trigger.contains(event.target)) close();
  });
  window.addEventListener('keydown', (event) => {
    if (event.code !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    close(true);
  }, true);

  return { panel, open, close };
}
