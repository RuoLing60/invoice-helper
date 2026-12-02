// 可搜尋的下拉選單（醫院、品項共用）
let seq = 0;

export class Combo {
  constructor({ input, list, getOptions, renderOption, onPick, emptyText = '沒有資料', openAllOnFocus = true, minChars = 0, getFooter = null, onFooter = null }) {
    this.input = input;
    this.list = list;
    this.getOptions = getOptions;
    this.renderOption = renderOption;
    this.onPick = onPick;
    this.emptyText = emptyText;
    this.openAllOnFocus = openAllOnFocus;
    this.minChars = minChars;
    this.getFooter = getFooter;
    this.onFooter = onFooter;
    this.id = 'combo-' + (++seq);
    this.options = [];
    this.active = -1;
    this.isOpen = false;
    this.query = '';

    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', this.list.id || (this.list.id = this.id + '-list'));
    input.setAttribute('aria-expanded', 'false');

    input.addEventListener('focus', () => {
      if (input.value.trim().length < this.minChars) return;
      this.open(this.openAllOnFocus ? '' : input.value);
    });
    input.addEventListener('input', () => {
      if (input.value.trim().length < this.minChars) {
        this.close();
        return;
      }
      this.open(input.value);
    });
    input.addEventListener('keydown', (e) => this.onKeyDown(e));
    input.addEventListener('blur', () => setTimeout(() => this.close(), 140));

    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const foot = e.target.closest('[data-footer]');
      if (foot) {
        e.preventDefault();
        this.close();
        this.onFooter?.(this.query);
        return;
      }
      const item = e.target.closest('[data-index]');
      if (!item) return;
      e.preventDefault();
      this.choose(Number(item.dataset.index));
    });

    this.onDocDown = (e) => {
      if (!this.isOpen) return;
      if (e.target === input || list.contains(e.target)) return;
      this.close();
    };
    document.addEventListener('mousedown', this.onDocDown);
  }

  destroy() {
    document.removeEventListener('mousedown', this.onDocDown);
  }

  open(query) {
    this.query = query;
    this.options = this.getOptions(query) || [];
    if (this.options.length === 0 && !this.getFooter?.(query)) {
      const empty = typeof this.emptyText === 'function' ? this.emptyText() : this.emptyText;
      this.list.innerHTML = `<div class="combo-empty">${empty}</div>`;
    } else {
      const items = this.options
        .map((item, i) => `<div class="combo-item" role="option" id="${this.id}-opt-${i}" data-index="${i}">${this.renderOption(item)}</div>`)
        .join('');
      const foot = this.getFooter?.(query);
      this.list.innerHTML = items + (foot ? `<div class="combo-foot" data-footer="1">${foot}</div>` : '');
    }
    this.list.hidden = false;
    this.isOpen = true;
    this.input.setAttribute('aria-expanded', 'true');
    this.active = this.options.length ? 0 : -1;
    this.paintActive();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.list.hidden = true;
    this.input.setAttribute('aria-expanded', 'false');
    this.input.removeAttribute('aria-activedescendant');
  }

  move(dir) {
    if (!this.isOpen) {
      this.open(this.input.value);
      return;
    }
    if (!this.options.length) return;
    this.active = (this.active + dir + this.options.length) % this.options.length;
    this.paintActive();
    const el = this.list.querySelector(`[data-index="${this.active}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }

  paintActive() {
    this.list.querySelectorAll('.combo-item').forEach((el) => {
      const on = Number(el.dataset.index) === this.active;
      el.classList.toggle('active', on);
      if (on) this.input.setAttribute('aria-activedescendant', el.id);
    });
  }

  choose(index) {
    const item = this.options[index];
    if (!item) return;
    this.close();
    this.onPick(item);
  }

  onKeyDown(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.move(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.move(-1);
    } else if (e.key === 'Enter') {
      if (this.isOpen && this.active >= 0) {
        e.preventDefault();
        this.choose(this.active);
      }
    } else if (e.key === 'Escape') {
      if (this.isOpen) {
        e.preventDefault();
        this.close();
      }
    } else if (e.key === 'Tab') {
      this.close();
    }
  }
}