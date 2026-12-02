// 右下角提示與復原按鈕

export function toast(message, { actionLabel, onAction, duration = 6000 } = {}) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = 'toast';
  const text = document.createElement('span');
  text.textContent = message;
  el.appendChild(text);
  let timer;
  const close = () => {
    clearTimeout(timer);
    el.remove();
  };
  if (actionLabel && onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      close();
      onAction();
    });
    el.appendChild(btn);
  }
  root.appendChild(el);
  timer = setTimeout(close, duration);
  return close;
}

export function confirmDialog({ title = '確認', message = '', okText = '確定', cancelText = '取消', danger = false } = {}) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = `
      <div class="modal" style="width:min(440px,100%)" role="dialog" aria-modal="true">
        <div class="modal-head"><h3></h3><button class="modal-close" type="button" aria-label="關閉">×</button></div>
        <div style="padding:18px 20px 8px;font-size:13px;color:#44546c;line-height:1.7" class="msg"></div>
        <div style="display:flex;justify-content:flex-end;gap:8px;padding:12px 20px 18px">
          <button class="btn cancel" type="button"></button>
          <button class="btn primary ok" type="button"></button>
        </div>
      </div>`;
    wrap.querySelector('h3').textContent = title;
    wrap.querySelector('.msg').textContent = message;
    wrap.querySelector('.cancel').textContent = cancelText;
    wrap.querySelector('.ok').textContent = okText;
    if (danger) wrap.querySelector('.ok').classList.add('danger');
    const done = (v) => {
      wrap.remove();
      document.removeEventListener('keydown', onKey);
      resolve(v);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') done(false);
    };
    wrap.querySelector('.cancel').addEventListener('click', () => done(false));
    wrap.querySelector('.ok').addEventListener('click', () => done(true));
    wrap.querySelector('.modal-close').addEventListener('click', () => done(false));
    wrap.addEventListener('mousedown', (e) => {
      if (e.target === wrap) done(false);
    });
    document.addEventListener('keydown', onKey);
    root.appendChild(wrap);
    wrap.querySelector('.ok').focus();
  });
}
