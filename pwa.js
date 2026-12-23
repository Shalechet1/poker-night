// Makes the page installable and usable offline when it runs on its own site.
if (!window.claude && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.storage?.persist?.().catch(() => {}); // ask the browser not to clear the saved nights
}
