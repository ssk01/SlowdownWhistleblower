document.getElementById('openStats').addEventListener('click', () => {
  chrome.tabs.create({ url: 'stats.html' });
  window.close();
});

document.getElementById('openDebug').addEventListener('click', () => {
  chrome.tabs.create({ url: 'debug.html' });
  window.close();
});
