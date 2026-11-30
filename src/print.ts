/**
 * Prints one element on its own: copies it into #print-root, which is the only thing
 * shown while printing (see the @media print rules in styles.css), then cleans up.
 */
export async function printElement(el: HTMLElement | null) {
  if (!el) return;
  let root = document.getElementById('print-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'print-root';
    document.body.appendChild(root);
  }
  root.innerHTML = el.outerHTML;
  // Wait for images (the logo) so they are on the printed page.
  await Promise.all([...root.querySelectorAll('img')].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    root!.innerHTML = '';
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}
