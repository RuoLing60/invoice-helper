// 發票示意圖（二聯式／三聯式），版面依使用者提供的紙本樣式
import { UNITS, uppercaseCells } from '../core/uppercase.js';
import { formatInt, formatQty, formatPrice } from '../core/format.js';

function handHtml(value) {
  const text = String(value ?? '');
  return text
    .split(/([A-Za-z0-9]+)/)
    .map((part) => (/^[A-Za-z0-9]+$/.test(part) ? '<span class="pp-latin">' + escapeHtml(part) + '</span>' : escapeHtml(part)))
    .join('');
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function notesCell(rowSpan, note) {
  return `<td class="pp-note" rowspan="${rowSpan}">
    <div class="pp-note-inner">
      <div class="pp-note-text">${handHtml(note || '')}</div>
      <div class="pp-note-band">營業人蓋用統一發票專用章</div>
      <div class="pp-stamp">記得要蓋<br>發票用章</div>
    </div>
  </td>`;
}

function upperRow(total) {
  const cells = uppercaseCells(total) ?? Array(9).fill('');
  const body = cells
    .map((v, i) => `<span class="pp-unit">${v ? '<b>' + v + '</b>' : ''}<i>${UNITS[i]}</i></span>`)
    .join('');
  return `<tr class="pp-upper-row"><td colspan="4" class="pp-upper">
    <div class="pp-upper-label">總計新台幣<br><small>（中文大寫）</small></div>
    <div class="pp-upper-units">${body}</div>
  </td></tr>`;
}

function taxRow2() {
  return `<tr class="pp-tax-row2"><td colspan="4" class="pp-taxcell">
    <table class="pp-tax2"><tr>
      <td class="pp-tax-label">營 業 稅</td><td>應 稅</td><td class="pp-tick">✓</td><td>零 稅 率</td><td>免 稅</td>
    </tr></table>
  </td></tr>`;
}

function taxRow3(tax) {
  return `<tr class="pp-tax-row3">
    <td colspan="3" class="pp-taxcell">
      <table class="pp-tax3">
        <tr><td rowspan="2" class="pp-tax-label">營 業 稅</td><td>應 稅</td><td>零 稅 率</td><td>免 稅</td></tr>
        <tr><td class="pp-tick">✓</td><td></td><td></td></tr>
      </table>
    </td>
    <td class="pp-tax-amount">${formatInt(tax)}</td>
  </tr>`;
}

function itemRows(lines, minimum) {
  const count = Math.max(minimum, lines.length);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    const line = lines[i];
    const name = line ? String(line.name || '').trim() : '';
    out.push({
      name,
      qty: name ? formatQty(line.qty) : '',
      unitPrice: name ? formatPrice(line.unitPrice) : '',
      amount: name ? formatInt(line.amount) : '',
    });
  }
  return out;
}

function buyerLine(buyer) {
  const value = buyer ? '<span class="pp-hand">' + handHtml(buyer) + '</span>' : '';
  return '<div class="pp-buyer">買 受 人：' + value + '</div>';
}

function addrGuide() {
  return '<span class="pp-addr-guide">' +
    '<span>縣市</span><span class="stack">鄉鎮<br>市區</span><span>路街</span>' +
    '<span>段</span><span>巷</span><span>弄</span><span>號</span><span>樓</span><span>室</span>' +
    '</span>';
}

function addrLine() {
  return '<div class="pp-addr">地　　　址：' + addrGuide() + '</div>';
}

function head2(date, buyer) {
  return `<div class="pp-head">
    <div class="pp-serial">CB</div>
    <div class="pp-title">統一發票（二聯式）</div>
    <div class="pp-period"><span class="pp-blue">${date.year}</span> 年 ${date.period}</div>
    <div class="pp-date">中華民國 <span class="pp-blue">${date.year}</span> 年 <span class="pp-blue">${date.month}</span> 月 <span class="pp-blue">${date.day2}</span> 日</div>
    ${buyerLine(buyer)}
    ${addrLine()}
  </div>`;
}

function head3(date, buyer) {
  const boxes = Array.from({ length: 8 }, () => '<span class="box"></span>').join('');
  return `<div class="pp-head">
    <div class="pp-serial">CB</div>
    <div class="pp-title">統一發票（三聯式）</div>
    <div class="pp-period"><span class="pp-blue">${date.year}</span> 年 ${date.period}</div>
    ${buyerLine(buyer)}
    <div class="pp-taxline"><span>統一編號：</span><span class="pp-taxboxes">${boxes}</span></div>
    <div class="pp-date">中華民國 <span class="pp-blue">${date.year}</span> 年 <span class="pp-blue">${date.month}</span> 月 <span class="pp-blue">${date.day2}</span> 日</div>
    ${addrLine()}
  </div>`;
}

function foot() {
  return `<div class="pp-foot">
    <span class="pp-foot-note">*應稅、零稅率、免稅之銷售額應分別開立統一發票，並應於各該欄打「✓」。</span>
    <span class="pp-copy">第 一 聯　存 根 聯</span>
  </div>`;
}

function tableHead() {
  return '<thead><tr><th>品　名</th><th>數　量</th><th>單　價</th><th>金　額</th><th>備　註</th></tr></thead>';
}

function colgroup() {
  return '<colgroup><col style="width:197px"><col style="width:78px"><col style="width:78px"><col style="width:117px"><col style="width:236px"></colgroup>';
}

function paper2({ buyer, note, lines, totals, date }) {
  const rows = itemRows(lines, 7);
  const noteSpan = rows.length + 3;
  const body = rows
    .map((r, i) => `<tr>
      <td class="pp-name pp-hand">${handHtml(r.name)}</td>
      <td class="pp-num">${r.qty}</td>
      <td class="pp-num">${r.unitPrice}</td>
      <td class="pp-num">${r.amount}</td>
      ${i === 0 ? notesCell(noteSpan, note) : ''}
    </tr>`)
    .join('');

  return `<div class="paper paper--2">
    ${head2(date, buyer)}
    <table class="pp-table">
      ${colgroup()}
      ${tableHead()}
      <tbody>
        ${body}
        <tr class="pp-total"><td colspan="3" class="pp-sumlabel">總　　計</td><td class="pp-num pp-total-num">${formatInt(totals.total)}</td></tr>
        ${upperRow(totals.total)}
        ${taxRow2()}
      </tbody>
    </table>
    ${foot()}
  </div>`;
}

function paper3({ buyer, note, lines, totals, date }) {
  const rows = itemRows(lines, 5);
  const noteSpan = rows.length + 4;
  const body = rows
    .map((r, i) => `<tr>
      <td class="pp-name pp-hand">${handHtml(r.name)}</td>
      <td class="pp-num">${r.qty}</td>
      <td class="pp-num">${r.unitPrice}</td>
      <td class="pp-num">${r.amount}</td>
      ${i === 0 ? notesCell(noteSpan, note) : ''}
    </tr>`)
    .join('');

  return `<div class="paper paper--3">
    ${head3(date, buyer)}
    <table class="pp-table">
      ${colgroup()}
      ${tableHead()}
      <tbody>
        ${body}
        <tr class="pp-sales"><td colspan="3" class="pp-sumlabel">銷 售 額 合 計</td><td class="pp-num">${formatInt(totals.sales)}</td></tr>
        ${taxRow3(totals.tax)}
        <tr class="pp-total"><td colspan="3" class="pp-sumlabel">總　　計</td><td class="pp-num pp-total-num">${formatInt(totals.total)}</td></tr>
        ${upperRow(totals.total)}
      </tbody>
    </table>
    ${foot()}
  </div>`;
}

export function renderPaper(data) {
  return data.mode === '3' ? paper3(data) : paper2(data);
}