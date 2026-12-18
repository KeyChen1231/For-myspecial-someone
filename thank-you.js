document.querySelectorAll('.tabs a').forEach((link, index, links) => {
  link.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    links[(index + step + links.length) % links.length].focus();
  });
});

try {
  if (sessionStorage.getItem('notePageArrival') === 'yes') {
    sessionStorage.removeItem('notePageArrival');
    const heartLayer = document.createElement('div');
    heartLayer.className = 'arrival-hearts';
    heartLayer.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < 100; index += 1) {
      const heart = document.createElement('span');
      heart.className = 'arrival-heart';
      heart.textContent = Math.random() > 0.75 ? '♡' : '♥';
      const column = index % 10;
      const row = Math.floor(index / 10);
      heart.style.left = `${column * 10 + 3 + Math.random() * 4}%`;
      heart.style.top = `${row * 10 + 2 + Math.random() * 5}%`;
      heart.style.fontSize = `${16 + Math.random() * 15}px`;
      heart.style.setProperty('--pop-delay', `${index * 0.007}s`);
      heart.style.setProperty('--exit-delay', `${Math.random() * 0.08}s`);
      heartLayer.append(heart);
    }
    document.body.append(heartLayer);
    document.body.classList.add('page-arriving');
    window.setTimeout(() => heartLayer.classList.add('hearts-out'), 1650);
    window.setTimeout(() => {
      document.body.classList.remove('page-arriving');
      heartLayer.remove();
    }, 2380);
  }
} catch (_) {}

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
