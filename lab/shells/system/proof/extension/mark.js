chrome.runtime.sendMessage('hi', (reply) => (document.documentElement.dataset.lab = reply))
