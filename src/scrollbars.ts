// Scroll bars. The ones that float over the page (a Mac without a mouse, a phone) are the system's own
// and are left alone. Where they take room of their own (Windows, Linux, a Mac with a mouse), the page's
// is drawn here instead: it floats over the page too, so pictures reach the window's edge, and shows
// while the page scrolls or the pointer is on it (styles.css, "Scroll bars").

/** How long it stays after the page last moved, and the least it's tall. */
const STAY_MS = 1100;
const LEAST = 48;

const root = document.documentElement;

/** Keeps the page's scroll bar as this device wants it. Plugging in a mouse changes that on a Mac. */
export function watchScrollbars() {
  const box = document.createElement('div');
  box.style.cssText = 'position: absolute; top: 0; left: 0; visibility: hidden; pointer-events: none';
  // In a shadow tree, out of reach of the page's own scroll bar styles.
  const probe = box.attachShadow({ mode: 'open' }).appendChild(document.createElement('div'));
  probe.style.cssText = 'width: 50px; height: 50px; overflow: scroll';
  document.body.appendChild(box);
  let remove: (() => void) | undefined;
  const look = () => {
    const takesRoom = probe.offsetWidth > probe.clientWidth;
    if (takesRoom === !!remove) return;
    root.classList.toggle('own-bar', takesRoom);
    if (takesRoom) remove = drawBar();
    else {
      remove?.();
      remove = undefined;
    }
  };
  look();
  new ResizeObserver(look).observe(probe);
}

/** Draws the page's scroll bar and keeps it in step. Returns how to take it away again. */
function drawBar() {
  const bar = document.createElement('div');
  bar.className = 'page-bar';
  bar.setAttribute('aria-hidden', 'true');
  const thumb = bar.appendChild(document.createElement('i'));
  document.body.appendChild(bar);

  let [all, view, track, size] = [0, 0, 0, 0];
  let timer = 0;
  const place = () => (thumb.style.transform = `translateY(${all > view ? (window.scrollY / (all - view)) * (track - size) : 0}px)`);
  const measure = () => {
    view = window.innerHeight;
    all = root.scrollHeight;
    bar.hidden = all <= view + 1;
    track = bar.clientHeight;
    size = Math.min(track, Math.max(LEAST, (track * view) / all));
    thumb.style.height = `${size}px`;
    place();
  };
  const show = () => {
    bar.classList.add('on');
    window.clearTimeout(timer);
    timer = window.setTimeout(() => bar.classList.remove('on'), STAY_MS);
  };
  const onScroll = () => {
    place();
    show();
  };

  // Drag the thumb; a press beside it goes there.
  let grip: number | undefined;
  const goTo = (y: number) => window.scrollTo({ top: ((y - (grip ?? 0)) / Math.max(1, track - size)) * (all - view), behavior: 'instant' });
  bar.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    const y = e.clientY - bar.getBoundingClientRect().top;
    const on = thumb.getBoundingClientRect();
    grip = e.clientY >= on.top && e.clientY <= on.bottom ? e.clientY - on.top : size / 2;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('held');
    goTo(y);
  });
  bar.addEventListener('pointermove', (e) => {
    if (grip !== undefined) goTo(e.clientY - bar.getBoundingClientRect().top);
  });
  const release = () => {
    grip = undefined;
    bar.classList.remove('held');
    show();
  };
  bar.addEventListener('pointerup', release);
  bar.addEventListener('pointercancel', release);

  const watch = new ResizeObserver(measure);
  watch.observe(root);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  measure();
  return () => {
    watch.disconnect();
    window.clearTimeout(timer);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', measure);
    bar.remove();
  };
}
