chrome.runtime.onMessage.addListener((_, from, reply) => reply('worker:' + (from.tab ? from.tab.id > 0 : 'no tab') + ':' + typeof chrome.declarativeNetRequest + ':' + typeof chrome.tabs))
