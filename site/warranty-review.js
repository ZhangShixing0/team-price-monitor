const review = document.getElementById('warranty-review');
const glance = document.getElementById('review-glance');
const progress = document.getElementById('review-progress');
const content = document.getElementById('review-content');
const dataUrl = new URL('./reviews/plus-warranty.json', import.meta.url);
const dayFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function link(text, address) {
  const url = new URL(address);
  if (url.protocol !== 'https:') throw new Error('无效来源链接');
  const anchor = node('a', text);
  anchor.href = url.href;
  anchor.rel = 'noreferrer';
  return anchor;
}

function hasPrice(fen) {
  return Number.isSafeInteger(fen) && fen >= 0;
}

function money(fen) {
  return '¥' + (fen / 100).toFixed(2).replace(/\.00$/, '');
}

function observedPrice(row) {
  return row.currency === 'CNY' && hasPrice(row.priceFen) ? money(row.priceFen) : '本轮未能核实';
}

function priceRange(prices) {
  if (prices.length < 2 || !prices.every(hasPrice)) return null;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return {low, high, spread: high - low};
}

function bullets(label, values) {
  if (!values?.length) return null;
  const item = node('div', '', 'review-notes');
  const list = node('ul');
  for (const value of values) list.append(node('li', value));
  item.append(node('h4', label), list);
  return item;
}

function addNotes(parent, common, unknown) {
  const sections = [bullets('共同条件', common), bullets('仍未确认', unknown)].filter(Boolean);
  if (!sections.length) return;
  const group = node('div', '', 'review-facts');
  group.append(...sections);
  parent.append(group);
}

function offerDetails(row) {
  const details = node('details', '', 'review-store-details');
  details.append(node('summary', '商品与核对依据'));
  const block = node('div');
  block.append(node('p', row.title));
  if (row.warranty) block.append(node('p', row.warranty));
  if (row.detail) block.append(node('p', row.detail));
  if (row.subscriptionTerm) block.append(node('p', '商品所述订阅期限：' + row.subscriptionTerm));
  if (Number.isSafeInteger(row.minQuantity) && row.minQuantity > 0) {
    block.append(node('p', '起购量：' + row.minQuantity + ' 件'));
  }
  if (row.checkedAt) block.append(node('p', '本轮查看时间：' + timeFormat.format(new Date(row.checkedAt)) + '（北京时间）'));
  block.append(link('打开原店商品', row.sourceUrl));
  details.append(block);
  return details;
}

function offersTable(offers, history, historyDate, latestFirst) {
  const table = node('table', '', 'review-table');
  table.setAttribute('aria-label', '五家店逐店报价与核对依据');
  const head = table.createTHead().insertRow();
  const dates = latestFirst ? ['本轮标价', historyDate + ' 标价'] : [historyDate + ' 标价', '本轮标价'];
  for (const name of ['店铺', ...dates]) {
    const th = node('th', name);
    th.scope = 'col';
    head.append(th);
  }
  const body = table.createTBody();
  for (const offer of offers) {
    const tr = body.insertRow();
    const shop = node('th');
    shop.scope = 'row';
    shop.append(node('span', offer.shop), offerDetails(offer));
    const current = node('td');
    current.dataset.label = '本轮标价';
    current.append(node('span', observedPrice(offer), 'review-money'));
    const stock = {in_stock: '查看时有货', out_of_stock: '查看时已售罄'}[offer.stock];
    if (stock) current.append(node('small', stock));
    if (offer.comparison === 'changed') current.append(node('small', '条件已变更，单独列价'));
    else if (offer.comparison !== 'matched' && hasPrice(offer.priceFen)) current.append(node('small', '质保或比价条件待核'));
    const previous = node('td');
    previous.dataset.label = historyDate + ' 标价';
    previous.append(node('span', money(history.get(offer.sourceUrl)), 'review-money'));
    tr.append(shop, ...(latestFirst ? [current, previous] : [previous, current]));
  }
  return table;
}

function render(data) {
  const {offers, contrast, history} = data;
  if (data.schemaVersion !== 1 || !Array.isArray(offers) || offers.length !== 5 || !contrast || !history) {
    throw new Error('五店核对记录不完整');
  }
  const historicPrices = new Map(history.offers.map(row => [row.sourceUrl, row.priceFen]));
  const uniqueOffers = new Set(offers.map(row => row.sourceUrl));
  const previous = priceRange(offers.map(row => historicPrices.get(row.sourceUrl)));
  if (historicPrices.size !== 5 || uniqueOffers.size !== 5 || !previous || uniqueOffers.has(contrast.sourceUrl)) {
    throw new Error('历史对照缺少独立商品记录');
  }
  const currentDate = dayFormat.format(new Date(data.reviewedAt));
  const historyDate = dayFormat.format(new Date(history.date));
  const matchedOffers = offers.filter(row => row.comparison === 'matched' && row.currency === 'CNY' &&
    hasPrice(row.priceFen) && Number.isSafeInteger(row.minQuantity) && row.minQuantity > 0);
  const oneQuantity = new Set(matchedOffers.map(row => row.minQuantity)).size === 1;
  const latest = matchedOffers.length === 5 && oneQuantity ? priceRange(matchedOffers.map(row => row.priceFen)) : null;
  const summaryRange = latest || previous;
  const rangeDate = latest ? currentDate : historyDate;
  glance.textContent = rangeDate + ' · 五家标价差 ' + money(summaryRange.spread);

  const current = node('section', '', 'review-section');
  current.append(node('h3', '本轮复核 · ' + currentDate));
  if (latest) {
    current.append(node('p', '同起购量的五家标价为 ' + money(latest.low) + ' 至 ' + money(latest.high) +
      '，相差 ' + money(latest.spread) + '。'));
  } else if (matchedOffers.length) {
    current.append(node('p', '本轮有 ' + matchedOffers.length + ' 家同时核实了标价、质保和起购量，暂不能计算本轮五店同条件价差。'));
  } else if (data.unknownConditions?.length === 1) {
    current.append(node('p', data.unknownConditions[0] + '本轮五店价差待核。'));
  } else {
    current.append(node('p', '本轮未能确认五家在相同条件下的标价，本轮五店价差待核。'));
  }
  const combinedStatus = !matchedOffers.length && data.unknownConditions?.length === 1;
  addNotes(current, data.commonConditions, combinedStatus ? [] : data.unknownConditions);
  current.append(offersTable(offers, historicPrices, historyDate, Boolean(latest)));

  const earlier = node('section', '', 'review-section');
  earlier.append(node('h3', '上次五店对照 · ' + historyDate));
  const range = node('p', '当次标价 ' + money(previous.low) + ' 至 ' + money(previous.high) + '，五家相差 ', 'review-range');
  range.append(node('strong', money(previous.spread)), '。');
  earlier.append(range);
  if (!latest && history.contrastWarranty) {
    const comparison = node('p', '单列的首登商品' +
      (hasPrice(history.contrastPriceFen) ? '当时标价 ' + money(history.contrastPriceFen) : '') + '。' + history.contrastWarranty);
    earlier.append(comparison);
  }
  addNotes(earlier, history.commonConditions, history.unknownConditions);
  if (history.sourceUrl) earlier.append(link('查看当次五店核对记录', history.sourceUrl));

  const apart = node('section', '', 'review-contrast');
  apart.append(node('h3', '单列对照 · 首次登录质保'));
  apart.append(node('p', contrast.shop + ' · ' + contrast.title));
  apart.append(node('p', '本轮标价：' + observedPrice(contrast) + '。' +
    (hasPrice(history.contrastPriceFen) ? historyDate + ' 标价：' + money(history.contrastPriceFen) + '。' : '')));
  if (history.contrastWarranty) apart.append(node('p', historyDate + ' 的原店说明：' + history.contrastWarranty));
  apart.append(node('p', contrast.reason), offerDetails(contrast));
  content.replaceChildren(...(latest ? [current, earlier, apart] : [earlier, current, apart]));
}

function openLinkedReview() {
  if (location.hash === '#warranty-review') review.open = true;
}

openLinkedReview();
window.addEventListener('hashchange', openLinkedReview);
try {
  const response = await fetch(dataUrl, {credentials: 'omit'});
  if (!response.ok) throw new Error('公开核对数据暂不可用');
  render(await response.json());
  progress.hidden = true;
} catch {
  progress.textContent = '暂时无法读取五店核对记录。可以刷新页面重试，或打开下方的公开数据。';
}
