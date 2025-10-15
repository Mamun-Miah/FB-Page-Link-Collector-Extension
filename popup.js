// popup.js
document.addEventListener('DOMContentLoaded', () => {
  const scanBtn = document.getElementById('scanBtn');
  const copyBtn = document.getElementById('copyBtn');
  const downloadCsvBtn = document.getElementById('downloadCsvBtn');
  const downloadJsonBtn = document.getElementById('downloadJsonBtn');
  const status = document.getElementById('status');
  const linksList = document.getElementById('linksList');

  let currentLinks = [];

  function setStatus(txt) {
    status.textContent = txt;
  }

  function renderLinks(links) {
    linksList.innerHTML = '';
    if (!links || links.length === 0) {
      linksList.innerHTML = '<li>No links found.</li>';
      copyBtn.disabled = downloadCsvBtn.disabled = downloadJsonBtn.disabled = true;
      return;
    }
    links.forEach(l => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = l.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = l.url + (l.text ? ` — "${l.text.slice(0,80)}"` : '');
      li.appendChild(a);
      linksList.appendChild(li);
    });
    copyBtn.disabled = downloadCsvBtn.disabled = downloadJsonBtn.disabled = false;
  }

  // Send message to content script in active tab
  function requestLinksFromActiveTab() {
    setStatus('Requesting links from active tab...');
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (!tabs || !tabs.length) {
        setStatus('No active tab found.');
        return;
      }
      const tab = tabs[0];

      // Only send message if tab URL looks like web.facebook.com (best-effort)
      if (!tab.url || !tab.url.includes('web.facebook.com')) {
        setStatus('Active tab is not a web.facebook.com page. Open the Facebook page you want to scan and try again.');
        return;
      }

      chrome.tabs.sendMessage(tab.id, { action: 'GET_FB_LINKS' }, (resp) => {
        if (chrome.runtime.lastError) {
          setStatus('Could not contact content script. Make sure the extension has access and the page is fully loaded.');
          console.error(chrome.runtime.lastError);
          return;
        }
        if (!resp) {
          setStatus('No response from page.');
          return;
        }
        if (!resp.ok) {
          setStatus('Error scanning page: ' + (resp.error || 'unknown'));
          return;
        }
        currentLinks = resp.links || [];
        setStatus(`Found ${currentLinks.length} unique Facebook link(s).`);
        renderLinks(currentLinks);
      });
    });
  }

  function copyToClipboard(text) {
    // Use clipboard API if available, fallback to textarea
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    } else {
      return new Promise((resolve, reject) => {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        try {
          const ok = document.execCommand('copy');
          document.body.removeChild(ta);
          if (ok) resolve();
          else reject(new Error('Copy failed'));
        } catch (e) {
          document.body.removeChild(ta);
          reject(e);
        }
      });
    }
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime || 'text/plain' });
    const url = URL.createObjectURL(blob);
    chrome.downloads.download({ url, filename }, () => {
      URL.revokeObjectURL(url);
    });
  }

  scanBtn.addEventListener('click', () => {
    requestLinksFromActiveTab();
  });

  copyBtn.addEventListener('click', async () => {
    if (!currentLinks || currentLinks.length === 0) return;
    const text = currentLinks.map(l => l.url).join('\n');
    try {
      await copyToClipboard(text);
      setStatus('Copied ' + currentLinks.length + ' URL(s) to clipboard.');
    } catch (e) {
      setStatus('Failed to copy: ' + String(e));
    }
  });

  downloadCsvBtn.addEventListener('click', () => {
    if (!currentLinks || currentLinks.length === 0) return;
    // CSV: url, text
    const rows = [['url', 'text']];
    currentLinks.forEach(l => rows.push([`"${l.url.replace(/"/g, '""')}"`, `"${(l.text||'').replace(/"/g, '""')}"`]));
    const csv = rows.map(r => r.join(',')).join('\n');
    downloadFile('fb-links.csv', csv, 'text/csv');
  });

  downloadJsonBtn.addEventListener('click', () => {
    if (!currentLinks || currentLinks.length === 0) return;
    const json = JSON.stringify(currentLinks, null, 2);
    downloadFile('fb-links.json', json, 'application/json');
  });

  // Auto-scan on popup open? Could be disabled — we'll leave manual scanning to be explicit.
  // requestLinksFromActiveTab();
});
