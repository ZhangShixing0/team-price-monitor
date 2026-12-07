const byId = id => document.getElementById(id);
const dayFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric',
});
const shortDate = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric',
});

function hasPrice(row) {
  return row?.currency === 'CNY' && Number.isSafeInteger(row.priceFen) && row.priceFen >= 0;
}

function money(fen) {
  return '¥' + (fen / 100).toFixed(2).replace(/\.00$/, '');
}

function link(label, address) {
  const url = new URL(address);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('无效的核对来源');
  const anchor = document.createElement('a');
  anchor.href = url.href;
  anchor.rel = 'noreferrer';
  anchor.textContent = label;
  return anchor;
}

function paragraph(text) {
  const p = document.createElement('p');
  p.textContent = text;
  return p;
}

function prepare(review) {
  const {history, offers, contrast} = review;
  if (review.schemaVersion !== 1 || history?.offers?.length !== 5 || offers?.length !== 5 ||
      !contrast || !history.contrast) throw new Error('核对记录不完整');
  const shops = [...history.offers].sort((left, right) => left.priceFen - right.priceFen);
  const login = history.contrast;
  const latestByUrl = new Map([...offers, contrast].map(row => [row.sourceUrl, row]));
  const products = [...shops, login];
  const days = shops[0].warrantyDays;
  if (new Set(products.map(row => row.sourceUrl)).size !== 6 || latestByUrl.size !== 6 ||
      !products.every(row => hasPrice(row) && row.minQuantity === 1 && latestByUrl.has(row.sourceUrl)) ||
      !Number.isSafeInteger(days) || days < 1 ||
      !shops.every(row => row.warrantyScope === 'subscription_interruption' && row.warrantyDays === days) ||
      login.sourceUrl !== contrast.sourceUrl || login.warrantyScope !== 'first_login_only' ||
      !Number.isSafeInteger(login.firstLoginMinutes) || login.firstLoginMinutes < 1) {
    throw new Error('两种质保的记录无法分别核实');
  }
  return {shops, login, latestByUrl};
}

function renderReview(review) {
  const {history} = review;
  const {shops, login, latestByUrl} = prepare(review);
  const historicalDate = dayFormat.format(new Date(history.date));
  const checkedOn = shortDate.format(new Date(review.reviewedAt));
  const low = shops[0].priceFen;
  const high = shops.at(-1).priceFen;
  const currentPrices = [...latestByUrl.values()].filter(hasPrice).length;
  byId('review-date').textContent = '历史价格 · ' + historicalDate;
  byId('review-status').textContent = currentPrices === 0
    ? checkedOn + '复核，六条商品的现价均待核实。'
    : checkedOn + '复核，' + currentPrices + '/6 条有可核实的本轮标价，详见核对口径。';
  byId('subscription-window').textContent = '下单后 ' + shops[0].warrantyDays + ' 天内';
  byId('login-window').textContent = '下单后 ' + login.firstLoginMinutes + ' 分钟内';
  byId('subscription-range').textContent = low === high ? money(low) : money(low) + '–' + money(high);
  byId('login-price').textContent = money(login.priceFen);
  byId('subscription-note').textContent = '五家都写明带账单，订阅的具体到期日未确认。';
  byId('login-note').textContent = '这条月卡只保首次登录。';
  byId('review-result-date').textContent = shortDate.format(new Date(history.date)) + ' · 单件历史标价';

  const choices = byId('review-choices');
  function showGroup() {
    const isLogin = choices.querySelector('input:checked').value === 'login';
    const rows = isLogin ? [login] : shops;
    byId('review-result-title').textContent = isLogin ? '首登质保 · 1 条报价' : '订阅中断质保 · 5 家店';
    byId('review-offers').replaceChildren(...rows.map(row => {
      const item = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = row.shop;
      const price = document.createElement('strong');
      price.textContent = money(row.priceFen);
      item.append(name, price);
      return item;
    }));
    const takeaway = document.createElement('strong');
    takeaway.textContent = isLogin ? '这一组只有一条报价。' : '同组相差 ' + money(high - low) + '。';
    byId('review-foot').replaceChildren(takeaway, isLogin
      ? '月卡是商品标示的期限，质保只覆盖首次登录。'
      : '首登质保的月卡单独比较。');

    const terms = isLogin
      ? [history.contrastWarranty, review.contrast.reason]
      : [...history.commonConditions, ...history.unknownConditions];
    const sources = document.createElement('ul');
    for (const row of rows) {
      const current = latestByUrl.get(row.sourceUrl);
      const item = document.createElement('li');
      item.append(link(row.shop + ' · 原店商品', row.sourceUrl));
      if (hasPrice(current)) item.append(' · 本轮标价 ' + money(current.priceFen));
      if (current.warranty) item.append(' · ' + current.warranty);
      sources.append(item);
    }
    const historyLink = paragraph('');
    historyLink.append(link('查看当次核对记录', history.sourceUrl));
    byId('review-evidence').replaceChildren(...terms.map(paragraph), ...review.unknownConditions.map(paragraph), sources, historyLink);
  }
  choices.addEventListener('change', showGroup);
  showGroup();
  byId('review-progress').hidden = true;
  byId('review-panel').hidden = false;
  choices.disabled = false;
}

const initialUrl = new URL(location.href);
function restoreCatalogEntry() {
  if (location.href !== initialUrl.href || document.activeElement !== document.body) return;
  const filters = ['brand', 'plan', 'q', 'stock', 'sort', 'change'];
  if (initialUrl.hash === '#filters' || initialUrl.hash === '#quotes') {
    document.querySelector(initialUrl.hash)?.scrollIntoView();
  } else if (!initialUrl.hash && window.scrollY < 2 && filters.some(key => initialUrl.searchParams.has(key))) {
    byId('filters').scrollIntoView();
  }
}

try {
  const response = await fetch(new URL('./reviews/plus-warranty.json', import.meta.url), {credentials:'omit'});
  if (!response.ok) throw new Error('读取失败');
  renderReview(await response.json());
} catch {
  byId('review-progress').textContent = '五店核对记录暂时未能载入。请重试或打开公开核对数据。';
}
const catalog = byId('quotes');
if (catalog.dataset.ready) restoreCatalogEntry();
else catalog.addEventListener('catalog-ready', restoreCatalogEntry, {once: true});
