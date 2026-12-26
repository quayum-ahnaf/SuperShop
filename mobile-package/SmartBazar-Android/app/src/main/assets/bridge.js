(() => {
  if (window.__smartBazarMobile || !window.SmartBazarMobile) return;
  window.__smartBazarMobile = true;
  const send = value => window.SmartBazarMobile.postMessage(JSON.stringify(value));
  window.print = () => send({type: 'print'});
  const blobs = new Map();
  const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = blob => { const url = create(blob); blobs.set(url, blob); return url; };
  URL.revokeObjectURL = url => { blobs.delete(url); revoke(url); };
  const original = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    const blob = blobs.get(this.href);
    if (this.download && blob && blob.type.split(';')[0] === 'text/csv') {
      if (blob.size > 5000000) { alert('Report too large. Export a smaller date range.'); return; }
      blob.text().then(text => send({type: 'csv', text})).catch(() => alert('Unable to export report.'));
      return;
    }
    return original.call(this);
  };
})();
