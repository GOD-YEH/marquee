// Scroll bars. The ones that float over the page (a Mac without a mouse, a phone) are the system's own
// and show only while it scrolls. Where they take room of their own (Windows, Linux, a Mac with a
// mouse), Marquee draws them slim: `slim-bars` in styles.css.

/** Keeps the page told which kind this device has. Plugging in a mouse changes it on a Mac. */
export function watchScrollbars() {
  const box = document.createElement('div');
  box.style.cssText = 'position: absolute; top: 0; left: 0; visibility: hidden; pointer-events: none';
  // In a shadow tree, out of reach of the page's own scroll bar styles.
  const probe = box.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));
  probe.style.cssText = 'width: 50px; height: 50px; overflow: scroll';
  document.body.appendChild(box);
  const look = () => document.documentElement.classList.toggle('slim-bars', probe.offsetWidth > probe.clientWidth);
  look();
  new ResizeObserver(look).observe(probe);
}
