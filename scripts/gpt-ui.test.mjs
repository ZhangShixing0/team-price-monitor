import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { normalizeProducts, teamMultiplier, availablePlans, groupQuotes, rankedQuotes, groupsOnPage, quoteSpecLabel, hasChange } from '../site/catalog-view.mjs';

test('五店质保核对沿用原商品，差价排除首登商品，受验证阻挡的本轮标价留空', async () => {
  const review = JSON.parse(await readFile(new URL('../site/reviews/plus-warranty.json', import.meta.url), 'utf8'));
  const { history, contrast } = review;
  const snapshotName = new URL(history.snapshotUrl).pathname.split('/').pop();
  assert.match(snapshotName, /^[a-f0-9]{64}\.json$/);
  const archive = JSON.parse(await readFile(new URL('../public-archive/snapshots/' + snapshotName, import.meta.url), 'utf8'));
  const byUrl = new Map(archive.products.map(row => [row.itemUrl, row]));
  const itemUrls = history.offers.map(row => row.sourceUrl);
  assert.equal(itemUrls.length, 5);
  assert.equal(new Set(itemUrls).size, 5);
  assert.deepEqual(review.offers.map(row => row.sourceUrl).sort(), [...itemUrls].sort());
  assert.equal(contrast.sourceUrl, history.contrast.sourceUrl);
  assert.ok(!itemUrls.includes(contrast.sourceUrl));
  for (const row of [...history.offers, history.contrast]) {
    const original = byUrl.get(row.sourceUrl);
    assert.ok(original, row.sourceUrl);
    assert.equal(original.goodsKey, new URL(row.sourceUrl).pathname.split('/').pop());
    assert.equal(row.shop, original.shopName);
    assert.equal(row.observedAt, original.observedAt);
    assert.equal(row.priceFen, Math.round(original.price * 100));
  }
  assert.ok(history.offers.every(row => row.warrantyScope === 'subscription_interruption' && row.warrantyDays === 30));
  assert.equal(history.contrast.warrantyScope, 'first_login_only');
  assert.equal(history.contrast.firstLoginMinutes, 30);
  const prices = history.offers.map(row => row.priceFen);
  assert.deepEqual([Math.min(...prices), Math.max(...prices)], [history.minPriceFen, history.maxPriceFen]);
  assert.equal(history.maxPriceFen - history.minPriceFen, 2800);
  assert.equal(history.spreadFen, 2800);
  assert.equal(history.contrast.priceFen, 3450);
  for (const row of [...review.offers, contrast]) {
    if (row.sourceStatus === 'human_verification_required') {
      assert.equal(row.priceFen, null);
      assert.equal(row.warranty, null);
      assert.equal(row.comparison, 'unverified');
    }
  }
});

const offer = (id, more = {}) => ({
  shopToken: 'store', goodsKey: id, shopName: '商家', title: id,
  brand: 'chatgpt', plan: 'plus', priceSymbol: '￥', price: 9, minQuantity: 1,
  specLabel: '代充 · 月付', form: 'topup', comparisonKey: null, ...more
});
const group = (items, sort = 'price_asc') => groupQuotes(items, sort, item => item.observedAt);

test('Team 倍率只按商家标题的明确声明分档，隔离否定、混合席位和缺失值', () => {
  const examples = {
    '1x': ['长效 1x team gmail邮箱【质保1小时】', 'team普通１Ｘ席位', 'Team × 1', '1倍 Team，不是5x'],
    non1x: ['10Xteam', 'team5×', '非1x Team', 'Team 10x 不保降智', '不是1×，是 5×', '长效 / 5倍 / Team'],
    unclear: ['长效标准周限team没有五小时，不是5X', '普通席位 质保1小时', 'team 5X母号代充(1个高级+1个标准席位)',
      'team business母号 1个5x席位+1标准席位', '1x/5x', '不保证有5×', '无5X', '原5x', '版本 A1X', '图片尺寸 10x20', null]
  };
  for (const [expected, titles] of Object.entries(examples)) {
    for (const title of titles) assert.equal(teamMultiplier({ title }), expected, title);
  }
  assert.equal(teamMultiplier(null), 'unclear');
  const old = offer('old', { title: 'Team5×' });
  assert.equal(normalizeProducts([old], 1)[0].teamMultiplier, 'non1x');
  assert.equal(normalizeProducts([old], 2)[0].teamMultiplier, undefined);
  assert.equal(normalizeProducts([offer('new', {plan:'team', specLabel:'5×'})], 2)[0].teamMultiplier, 'unclear');
});

test('历史报价读入时纠正日期和限额误写的时长，保留独立声明的期限', () => {
  const legacyDate = offer('date', { title:'19日8:00左右开踢', specLabel:'19天 · 10× · 头车',
    comparisonKey:'obsolete', changes:['price_drop','restocked'] });
  const rows = normalizeProducts([legacyDate,
    offer('quota',{title:'月卡普通team席位，有周限有5小时 看运气',specLabel:'席位 · 1个月 · 5小时'}),
    offer('valid',{title:'订阅19天，19日8:00开始',specLabel:'席位 · 19天',comparisonKey:'exact'}),
    offer('short',{title:'Team席位5小时',specLabel:'席位 · 5小时'})
  ],2);
  assert.deepEqual(rows.map(p => p.specLabel),['10× · 头车','席位 · 1个月','席位 · 19天','席位 · 5小时']);
  assert.equal(rows[0].comparisonKey,null);
  assert.deepEqual(rows[0].changes,['restocked']);
  assert.equal(rows[2].comparisonKey,'exact');
  assert.equal(legacyDate.specLabel,'19天 · 10× · 头车');
});

test('套餐随品牌切换，商品在店内按 ID 去重', () => {
  const rows = normalizeProducts([offer('a'), offer('a', {price: 6}),
    offer('a', {shopToken: 'second'}), offer('b', {brand: 'codex', plan: 'team'}),
    offer('u', {brand: 'unknown', plan: 'team'})], 2);
  assert.equal(rows.length, 4);
  assert.equal(rows[0].price, 6);
  assert.deepEqual(availablePlans(rows, 'chatgpt', 2), ['plus', 'pro', 'team']);
  assert.deepEqual(availablePlans(rows, 'codex', 2), ['team']);
  assert.deepEqual(availablePlans(rows, '', 2), []);
});

test('同规格组隔离品牌、套餐、币种及不同的比较键', () => {
  const exact = (id, spec = {}) => offer(id, {comparisonKey: 'same', ...spec});
  const rows = [exact('a'), exact('b', {price: 3}), exact('c', {price: null}),
    exact('d', {plan: 'team'}), exact('e', {brand: 'codex'}), exact('f', {priceSymbol: '$'}),
    exact('g', {comparisonKey: 'other'}), offer('partial')];
  const ascending = group(rows);
  assert.equal(ascending.length, 6);
  const ordered = buckets => buckets.find(g => g.products.length === 3).products.map(p => p.price);
  assert.deepEqual(ordered(ascending), [3, 9, null]);
  assert.deepEqual(ordered(group(rows, 'price_desc')), [9, 3, null]);
});

test('规格不全只列原价，可组内排序；年/月、交付、倍率和起购量各自展示', () => {
  const rows = [offer('z'), offer('y', {price: 3}), offer('a', {price: 50}),
    offer('year', {specLabel: '代充 · 年付'}), offer('account', {specLabel: '成品账号 · 月付', form: 'account'}),
    offer('team5', {plan: 'team', specLabel: '席位 · 5×'}), offer('team10', {plan: 'team', specLabel: '席位 · 10×'}),
    offer('batch', {minQuantity: 3}), offer('dollar', {priceSymbol: '$'})];
  const ascending = group(rows);
  assert.equal(ascending.length, 7);
  assert.ok(ascending.every(b => !b.comparable));
  const values = buckets => buckets.find(b => b.products.length === 3).products.map(p => p.price);
  assert.deepEqual(values(ascending), [3, 9, 50]);
  assert.deepEqual(values(group(rows, 'price_desc')), [50, 9, 3]);
});

test('旧快照保留 Team，旧的比较键不进入同规格比价', () => {
  const rows = normalizeProducts([offer('old1', {comparisonKey: 'same'}), offer('old2', {comparisonKey: 'same'})], 1);
  assert.deepEqual(availablePlans(rows, 'chatgpt', 1), ['team']);
  assert.equal(group(rows).length, 2);
  assert.ok(rows.every(p => p.plan === 'team' && p.legacy && !p.comparisonKey));
});

test('本轮变化只显示采集端已确认且与记录一致的事件', () => {
  const changed = offer('a', { changes: ['price_drop', 'restocked'], previousPrice: 12, inStock: true });
  assert.ok(hasChange(changed, 'price_drop'));
  assert.ok(hasChange(changed, 'restocked'));
  assert.equal(hasChange(changed, 'first_seen'), false);
  assert.equal(hasChange({ ...changed, changes: [] }, 'price_drop'), false);
  assert.equal(hasChange({ ...changed, previousPrice: 9 }, 'price_drop'), false);
  assert.equal(hasChange({ ...changed, inStock: false }, 'restocked'), false);
  assert.equal(hasChange({ ...changed, legacy: true }, 'price_drop'), false);
  assert.equal(hasChange(offer('new'), 'first_seen'), false);
  assert.ok(hasChange(offer('new', {changes: ['first_seen']}), 'first_seen'));
});

test('跨页保留规格分组标题及整组数量', () => {
  const rows = [offer('a'), offer('b'), offer('c'), offer('pro', {plan: 'pro'})];
  const result = groupsOnPage(group(rows), 2, 2);
  assert.deepEqual(result.map(g => [g.plan, g.total, g.products.length]), [['plus', 3, 1], ['pro', 1, 1]]);
});

test('全局价格排序先排完筛选结果再分页，保留原规格、起购量和同价稳定次序', () => {
  const rows = [offer('one', {price: 70, plan: 'team'}), offer('four', {price: 3}),
    offer('b', {price: 8, minQuantity: 5}), offer('a', {price: 8, specLabel: '代充 · 年付'}),
    offer('foreign', {price: 1, priceSymbol: '$'}), offer('unknown', {price: null}),
    offer('no currency', {price: 2, priceSymbol: ''})];
  const ordered = direction => rankedQuotes(rows, direction, p => p.observedAt);
  assert.deepEqual(ordered('price_asc').map(s => s.label), ['人民币报价', '$报价', '价格或币种待核']);
  for (const [sort, ids] of [['price_asc', ['four','a','b','one']], ['price_desc', ['one','a','b','four']]]) {
    const groups = ordered(sort);
    assert.deepEqual(groups[0].products.map(p => p.goodsKey), ids);
    assert.deepEqual(groupsOnPage(groups, 1, 2)[0].products.map(p => p.goodsKey), ['a','b']);
    assert.equal(groups[1].products[0].goodsKey, 'foreign');
    assert.equal(groups[2].products.length, 2);
  }
  assert.match(quoteSpecLabel(rows[2]), /5 件起购/);
  assert.equal(quoteSpecLabel(rows[3]), '代充 · 年付');
  assert.equal(rankedQuotes([rows[0], rows[1]], 'price_asc')[0].label, '');
});

test('最近核验按整个筛选结果的时间排列，缺失时间置后', () => {
  const rows = [offer('older', {observedAt:'2026-11-17Z'}), offer('missing', {plan:'team'}),
    offer('newer', {plan:'team', observedAt:'2026-11-18Z'})];
  const [result] = rankedQuotes(rows, 'recent', p => p.observedAt);
  assert.deepEqual(result.products.map(p => p.goodsKey), ['newer', 'older', 'missing']);
});
