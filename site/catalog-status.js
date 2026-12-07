// The recovery link must work even when the catalog module fails to start.
(() => {
  const quotes = document.getElementById('quotes');
  const retry = document.getElementById('catalog-retry');

  function offerRetry() {
    const target = new URL(location.href);
    target.searchParams.set('reload', Date.now().toString(36));
    retry.href = target.href;
    retry.hidden = false;
    if (!quotes.dataset.loadState) {
      document.getElementById('result-count').textContent = '报价暂未载入';
    }
  }

  const timeout = setTimeout(offerRetry, 10000);
  function updateStatus() {
    if (!quotes.dataset.loadState) return;
    clearTimeout(timeout);
    if (quotes.dataset.loadState === 'error') offerRetry();
    else retry.hidden = true;
  }
  quotes.addEventListener('catalog-status', updateStatus);
  updateStatus();
})();
