// 發票示意圖（二聯式 / 三聯式），版面依使用者提供的紙本樣式
import { UNITS, uppercaseCells } from '../core/uppercase.js';
import { formatInt, formatQty, formatPrice } from '../core/format.js';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function notesCell(rowSpan) {
  return `<td class="pp-note" rowspan="${rowSpan}">
    <div class="pp-note-label">營業人蓋用統一發票專用章</div>
    <div class="pp-stamp">記得要蓋<br>發票用章</div>
  </td>`;
}

function upperRow(total) {
  const cells = uppercaseCells(total) ?? Array(9).fill('');
  const cellHtml = cells
    .map((v, i) => `<div class="pp-cell"><span class="u">${UNITS[i]}</span><span class="v">${v}</span></div>`)
    .join('');
  return `<tr><td colspan="4" class="pp-upper">
    <div class="pp-upper-in">
      <div class="pp-upper-label">總計新台幣<br><small>（中文大寫）</small></div>
      <div class="pp-upper-cells">${cellHtml}</div>
    </div>
  </td></tr>`;
}

function taxRow2() {
  return `<tr class="pp-row-tax"><td colspan="4" class="pp-taxcell">
    <table class="pp-tax2"><tr>
      <td class="lbl">營 業 稅</td><td>應 稅</td><td class="tick">✓</td><td>零 稅 率</td><td>免 稅</td>
    </tr></table>
  </td></tr>`;
}

function taxRow3(tax) {
  return `<tr class="pp-row-tax">
    <td colspan="3" class="pp-taxcell">
      <table class="pp-tax3">
        <tr><td rowspan="2" class="lbl">營 業 稅</td><td>應 稅</td><td>零 稅 率</td><td>免 稅</td></tr>
        <tr><td class="tick">✓</td><td></td><td></td></tr>
      </table>
    </td>
    <td class="pp-num pp-hand">${formatInt(tax)}</td>
  </tr>`;
}

function itemRows(lines, maxRows) {
  const list = lines.slice(0, maxRows).map((l) => ({
    name: l.name ?? '',
    qty: l.qty === '' || l.qty == null ? '' : formatQty(l.qty),
    unitPrice: l.unitPrice === '' || l.unitPrice == null ? '' : formatPrice(l.unitPrice),
    amount: l.amount === '' || l.amount == null ? '' : formatInt(l.amount),
  }));
  while (list.length < maxRows) list.push({ name: '', qty: '', unitPrice: '', amount: '' });
  return list;
}

function buyerText(buyer, required) {
  if (buyer) return `<span class="pp-hand">${escapeHtml(buyer)}</span>`;
  return required ? '<span class="pp-hand pp-placeholder">必填</span>' : '';
}

function taxBoxes(taxId) {
  const digits = String(taxId || '').replace(/\D/g, '').slice(0, 8).split('');
  const boxes = Array.from({ length: 8 }, (_, i) => `<span class="box">${escapeHtml(digits[i] ?? '')}</span>`).join('');
  const placeholder = digits.length ? '' : '<span class="pp-id-ph">必 填</span>';
  return `<span class="pp-taxboxes">${boxes}${placeholder}</span>`;
}

function addrGuide() {
  return '<span class="pp-addr-guide"><span>縣市</span><span class="stack">鄉鎮<br>市區</span><span>路街</span><span>段</span><span>巷</span><span>弄</span><span>號</span><span>樓</span><span>室</span></span>';
}

function paper2({ buyer, lines, totals, date }) {
  const maxRows = 7;
  const rows = itemRows(lines, maxRows);
  const noteSpan = maxRows + 3;
  const body = rows
    .map((r, i) => {
      const show = i < lines.length && String(r.name || '').trim() !== '';
      return `<tr>
      <td class="pp-name pp-hand">${escapeHtml(i < lines.length ? r.name : '')}</td>
      <td class="pp-num pp-hand">${show ? r.qty : ''}</td>
      <td class="pp-num pp-hand">${show ? r.unitPrice : ''}</td>
      <td class="pp-num pp-hand">${show ? r.amount : ''}</td>
      ${i === 0 ? notesCell(noteSpan) : ''}
    </tr>`;
    })
    .join('');

  return `<div class="paper paper--2">
    <div class="pp-head">
      <div class="pp-serial">CB</div>
      <div class="pp-titles">
        <div class="pp-title">統一發票（二聯式）</div>
        <div class="pp-period"><span class="pp-blue">${date.year}</span> 年 ${date.period}</div>
        <div class="pp-date">中華民國 <span class="pp-blue">${date.year}</span> 年 <span class="pp-blue">${date.month}</span> 月 <span class="pp-blue">${date.day2}</span> 日</div>
      </div>
    </div>
    <div class="pp-buyer">買 受 人：${buyerText(buyer, false)}</div>
    <div class="pp-addr">地　　　址：${addrGuide()}</div>
    <table class="pp-table">
      <colgroup><col style="width:28%"><col style="width:11%"><col style="width:11%"><col style="width:16.5%"><col style="width:33.5%"></colgroup>
      <thead><tr><th>品　名</th><th>數　量</th><th>單　價</th><th>金　額</th><th>備　註</th></tr></thead>
      <tbody>
        ${body}
        <tr><td colspan="3" class="pp-sumlabel pp-total">總　　計</td><td class="pp-num pp-hand pp-total">${formatInt(totals.total)}</td></tr>
        ${upperRow(totals.total)}
        ${taxRow2()}
      </tbody>
    </table>
    <div class="pp-foot">
      <span class="pp-note-text">*應稅、零稅率、免稅之銷售額應分別開立統一發票，並應於各該欄打「✓」。</span>
      <span class="pp-copy">第 一 聯　存 根 聯</span>
    </div>
  </div>`;
}

function paper3({ buyer, taxId, lines, totals, date }) {
  const maxRows = 5;
  const rows = itemRows(lines, maxRows);
  const noteSpan = maxRows + 4;
  const body = rows
    .map((r, i) => {
      const show = i < lines.length && String(r.name || '').trim() !== '';
      return `<tr>
      <td class="pp-name pp-hand">${escapeHtml(i < lines.length ? r.name : '')}</td>
      <td class="pp-num pp-hand">${show ? r.qty : ''}</td>
      <td class="pp-num pp-hand">${show ? r.unitPrice : ''}</td>
      <td class="pp-num pp-hand">${show ? r.amount : ''}</td>
      ${i === 0 ? notesCell(noteSpan) : ''}
    </tr>`;
    })
    .join('');

  return `<div class="paper paper--3">
    <div class="pp-head">
      <div class="pp-serial">CB</div>
      <div class="pp-titles">
        <div class="pp-title">統一發票（三聯式）</div>
        <div class="pp-period"><span class="pp-blue">${date.year}</span> 年 ${date.period}</div>
      </div>
    </div>
    <div class="pp-meta">
      <div class="pp-line"><span class="pp-fixed">買 受 人：</span>${buyerText(buyer, true)}</div>
      <div class="pp-line">
        <span class="pp-fixed">統一編號：</span>${taxBoxes(taxId)}
        <span class="pp-date-right">中華民國 <span class="pp-blue">${date.year}</span> 年 <span class="pp-blue">${date.month}</span> 月 <span class="pp-blue">${date.day2}</span> 日</span>
      </div>
      <div class="pp-addr">地　　　址：${addrGuide()}<span class="pp-optional">可省略</span></div>
    </div>
    <table class="pp-table">
      <colgroup><col style="width:28%"><col style="width:11%"><col style="width:11%"><col style="width:16.5%"><col style="width:33.5%"></colgroup>
      <thead><tr><th>品　名</th><th>數　量</th><th>單　價</th><th>金　額</th><th>備　註</th></tr></thead>
      <tbody>
        ${body}
        <tr><td colspan="3" class="pp-sumlabel">銷 售 額 合 計</td><td class="pp-num pp-hand">${formatInt(totals.sales)}</td></tr>
        ${taxRow3(totals.tax)}
        <tr><td colspan="3" class="pp-sumlabel pp-total">總　　計</td><td class="pp-num pp-hand pp-total">${formatInt(totals.total)}</td></tr>
        ${upperRow(totals.total)}
      </tbody>
    </table>
    <div class="pp-foot">
      <span class="pp-note-text">*應稅、零稅率、免稅之銷售額應分別開立統一發票，並應於各該欄打「✓」。</span>
      <span class="pp-copy">第 一 聯　存 根 聯</span>
    </div>
  </div>`;
}

export function renderPaper(data) {
  return data.mode === '3' ? paper3(data) : paper2(data);
}