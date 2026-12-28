export function parseIframeEmbedUrl(address: string): URL | undefined {
  try {
    const url = new URL(address.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : undefined;
  } catch {
    return undefined;
  }
}

export function iframeEmbedCode(address: string): string | undefined {
  const url = parseIframeEmbedUrl(address);
  if (url === undefined) return undefined;
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<iframe src="${src}" title="Archinsight diagram" style="width: 100%; height: 600px; border: 0" loading="lazy"></iframe>`;
}
