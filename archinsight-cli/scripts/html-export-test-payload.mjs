import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";

export function htmlPayload(html) {
  const encoded = /<script id="archinsight-bundle-payload" type="application\/octet-stream" data-encoding="gzip-base64">([A-Za-z0-9+/=]+)<\/script>/.exec(html)?.[1];
  assert(encoded, "HTML export must contain a compressed embedded payload");
  const payload = JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString("utf8"));
  assert.equal(payload.schemaVersion, "archinsight-html-bundle.v2");
  return payload;
}
