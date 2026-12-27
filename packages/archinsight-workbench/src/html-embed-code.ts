export function iframeEmbedCode(address: string): string | undefined {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  const src = url.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return `<iframe src="${src}" title="Archinsight diagram" style="width: 100%; height: 600px; border: 0" loading="lazy"></iframe>`;
}
