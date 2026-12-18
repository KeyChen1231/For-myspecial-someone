(() => {
  // Two accepted passcodes, both entered as MMDDYY:
  // 102526 = 10/25/26, 102626 = 10/26/26
  const passcodes = ['102526', '102626'];
  const passcodeLength = 6;
  const entered = [];
  const wrongMessages = [
    'Di mo alam kailan tayo nagkakilala? 😠',
    'Di mo ba ako love? 😢',
    'Hala, nakalimutan mo na ba? 🥺',
    'Hulaan mo ulit, please 😤',
    'Ay, mali na naman! 😔',
    'Isip ka pa nang konti 💭',
    'Hindi mo na maalala yung date natin? 😿'
  ];
  let messageQueue = [];
  let lastWrongMessage = '';
  let unlocking = false;
  const dots = document.querySelector('#dots');
  const error = document.querySelector('#error');

  function renderDots() {
    dots.replaceChildren(...Array.from({ length: passcodeLength }, (_, index) => {
      const dot = document.createElement('span');
      dot.className = `dot${index < entered.length ? ' filled' : ''}`;
      dot.setAttribute('aria-hidden', 'true');
      return dot;
    }));
    dots.setAttribute('aria-label', `${entered.length} of ${passcodeLength} digits entered`);
  }

  function addDigit(digit) {
    if (unlocking) return;
    if (entered.length >= passcodeLength) return;
    error.textContent = '';
    entered.push(digit);
    renderDots();
    if (entered.length === passcodeLength) {
      if (passcodes.includes(entered.join(''))) {
        unlocking = true;
        try { sessionStorage.setItem('notePageArrival', 'yes'); } catch (_) {}
        window.location.href = 'apology.html';
      } else {
        if (messageQueue.length === 0) {
          messageQueue = [...wrongMessages].sort(() => Math.random() - 0.5);
          if (messageQueue[0] === lastWrongMessage) {
            [messageQueue[0], messageQueue[1]] = [messageQueue[1], messageQueue[0]];
          }
        }
        lastWrongMessage = messageQueue.shift();
        error.textContent = lastWrongMessage;
        window.setTimeout(() => { entered.length = 0; renderDots(); }, 1500);
      }
    }
  }

  document.querySelectorAll('[data-digit]').forEach((button) => {
    button.addEventListener('click', () => addDigit(button.dataset.digit));
  });
  document.querySelector('#delete').addEventListener('click', () => {
    if (entered.length) entered.pop();
    error.textContent = '';
    renderDots();
  });
  document.querySelector('#clear').addEventListener('click', () => {
    entered.length = 0;
    error.textContent = '';
    renderDots();
  });
  document.addEventListener('keydown', (event) => {
    if (/^\d$/.test(event.key)) addDigit(event.key);
    else if (event.key === 'Backspace') document.querySelector('#delete').click();
    else if (event.key === 'Escape') document.querySelector('#clear').click();
  });
  renderDots();
})();