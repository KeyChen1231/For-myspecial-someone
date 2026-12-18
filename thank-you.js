document.querySelectorAll('.tabs a').forEach((link, index, links) => {
  link.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    links[(index + step + links.length) % links.length].focus();
  });
});

const envelope = document.querySelector('#envelope-card');
const letter = document.querySelector('#letter-content');
document.querySelector('.open-letter').addEventListener('click', () => {
  envelope.classList.add('opening');
  window.setTimeout(() => {
    envelope.hidden = true;
    letter.hidden = false;
    letter.classList.add('letter-revealed');
    letter.focus({ preventScroll: true });
  }, 950);
});
