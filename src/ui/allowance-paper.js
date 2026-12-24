// 折讓證明單預覽：依圖一格式重畫；賣方／買方欄位保留標籤但全部留白
import { escapeHtml } from './paper.js';
import { formatInt, formatQty } from '../core/format.js';
import { wholeYuan } from '../core/allowance.js';

function rowHasContent(row) {
  if (!row) return false;
  if (String(row.model || '').trim() || String(row.name || '').trim()) return true;
  if (wholeYuan(row.excl) || wholeYuan(row.tax) || wholeYuan(row.gross)) return true;
  const qty = Number(row.qty);
  return Number.isFinite(qty) && qty !== 1;
}

function typeOptions(current) {
  const value = String(current || '');
  const options = [['', ''], ['二', '二'], ['三', '三']];
  return options.map(([v, label]) => '<option value="' + v + '"' + (v === value ? ' selected' : '') + '>' + label + '</option>').join('');
}

function sellerBox() {
  return (
    '<table class="al-seller-table">' +
    '<tr><td class="al-seller-side" rowspan="3">原<br>開<br>立<br>發<br>票<br>單<br>位</td>' +
    '<td class="al-seller-label">名　稱</td><td class="al-seller-value"></td></tr>' +
    '<tr><td class="al-seller-label">營利事業<br>統一編號</td><td class="al-seller-value"></td></tr>' +
    '<tr><td class="al-seller-label">營業所在<br>地　址</td><td class="al-seller-value"></td></tr>' +
    '</table>'
  );
}

function buyerBlock(buyerName = '') {
  return (
    '<div class="al-buyer-block">' +
    '<div class="al-buyer-line"><span>原進貨營業人（或買受人）名稱：</span><span class="al-buyer-name">' + escapeHtml(buyerName) + '</span></div>' +
    '<div class="al-buyer-line"><span>營利事業統一編號：</span><i></i></div>' +
    '<div class="al-buyer-line"><span>聯絡地址：</span><i></i></div>' +
    '<div class="al-sign">（蓋章或簽名）</div>' +
    '</div>'
  );
}

export function renderAllowancePaper({ rows = [], dateText = '', totals = { excl: 0, tax: 0 }, buyer = '' } = {}) {
  const count = Math.max(5, rows.length);
  const body = [];
  for (let i = 0; i < count; i += 1) {
    const row = rows[i];
    if (!row) {
      body.push('<tr class="al-row al-blank"><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>');
      continue;
    }
    const has = rowHasContent(row);
    const name = String(row.name || '').trim();
    body.push(
      '<tr class="al-row" data-al-key="' + escapeHtml(row.key) + '">' +
      '<td class="al-type-cell"><select class="al-inline al-inv-type" data-al-type aria-label="聯式">' + typeOptions(row.invType) + '</select></td>' +
      '<td class="al-inv-date-cell"><input class="al-inline al-inv-date" data-al-inv-date type="text" value="' + escapeHtml(row.invDate || '') + '" aria-label="發票開立日期" autocomplete="off"></td>' +
      '<td class="al-inv-number-cell"><input class="al-inline al-inv-number" data-al-inv-number type="text" value="' + escapeHtml(row.invNumber || '') + '" aria-label="發票號碼" autocomplete="off"></td>' +
      '<td class="al-name-cell">' + escapeHtml(name) + '</td>' +
      '<td class="al-num">' + (has ? formatQty(row.qty) : '') + '</td>' +
      '<td class="al-num"></td>' +
      '<td class="al-num">' + (has ? formatInt(row.excl) : '') + '</td>' +
      '<td class="al-num">' + (has ? formatInt(row.tax) : '') + '</td>' +
      '<td class="al-check">' + (has ? '✓' : '') + '</td>' +
      '<td class="al-check"></td><td class="al-check"></td>' +
      '</tr>'
    );
  }

  return (
    '<div class="paper paper--allowance">' +
    '<div class="al-top">' + sellerBox() +
    '<div class="al-heading"><div class="al-title">營業人銷貨退回進貨退出或折讓證明單</div>' +
    '<div class="al-date-line">折讓單日期：<input class="al-date-input" data-al-date type="text" value="' + escapeHtml(dateText) + '" aria-label="折讓單日期" autocomplete="off"></div></div>' +
    '</div>' +
    '<div class="al-body"><div class="al-table-wrap"><table class="al-table">' +
    '<colgroup><col class="al-c-type"><col class="al-c-date"><col class="al-c-number"><col class="al-c-name"><col class="al-c-qty"><col class="al-c-price"><col class="al-c-amount"><col class="al-c-tax"><col class="al-c-check"><col class="al-c-check"><col class="al-c-check"></colgroup>' +
    '<thead><tr class="al-group-row"><th colspan="3">開立發票</th><th colspan="5">退貨或折讓內容</th><th colspan="3">備　註<br><small>（打✓處）</small></th></tr>' +
    '<tr class="al-sub-row"><th>聯<br>式</th><th>發票開立日期</th><th>發票號碼</th><th>品　名</th><th>數　量</th><th>單　價</th><th>金　額<br><small>（不含稅額）</small></th><th>營業稅額</th><th><span class="al-vertical">應稅</span></th><th><span class="al-vertical">零稅率</span></th><th><span class="al-vertical">免稅</span></th></tr></thead>' +
    '<tbody>' + body.join('') +
    '<tr class="al-total-row"><td colspan="3"></td><td colspan="3" class="al-total-label">合　　計</td><td class="al-num">' + formatInt(totals.excl) + '</td><td class="al-num">' + formatInt(totals.tax) + '</td><td colspan="3"></td></tr>' +
    '</tbody></table></div>' +
    '<div class="al-copy-note">第一聯：交付原銷貨人作為銷項稅額之扣減憑證</div></div>' +
    buyerBlock(buyer) +
    '<div class="al-footer">本證明單所列銷貨退回、進貨退出或折讓，確屬事實，特此證明。</div>' +
    '</div>'
  );
}