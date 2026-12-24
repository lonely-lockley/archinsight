import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = mkdtempSync(path.join(tmpdir(), 'archinsight-flow-roots-'));
const cli = path.resolve('build/index.js');

try {
  write('model.ai', `
context shop

system storefront
    name = Storefront

    service api
        name = API
        links:
            -> worker
                call = submit

    service worker
        name = Worker
`);
  write('checkout-flow.ai', `
flow checkout
    activation = http:src/CheckoutController.java:POST:/checkout
    activationKind = http
    codeSource = src/CheckoutController.java
    codeSymbol = checkout
    codeCommit = abc123

import api from context shop
import worker from context shop

api -> worker
    call = submit
    codeSource = src/CheckoutController.java
    codeSymbol = checkout
    codeCommit = abc123
`);
  write('src/CheckoutController.java', `
class CheckoutController {
    @PostMapping("/checkout")
    public void checkout() {}

    @Scheduled(cron = "0 * * * *")
    public void reconcile() {}

    @KafkaListener(topics = "payments")
    public void payment() {}
}
`);
  write('src/routes.ts', `router.get('/health', health);`);
  write('src/jobs.ts', `
export function compact() {}
cron.schedule('0 3 * * *', compact);

@MessagePattern('inventory.changed')
function inventoryChanged() {}
`);
  write('src/catalog.proto', `service Catalog {\n  rpc GetItem(GetItemRequest) returns (Item);\n}`);
  write('src/openapi.json', JSON.stringify({
    paths: {
      '/orders': { get: {}, head: {} },
    },
  }));
  write('src/invalid.json', '{ this is not OpenAPI JSON');
  write('deploy/catalog.yaml', `
openapi: 3.1.0
paths:
  /catalog/items:
    post:
kind: CronJob
metadata:
  name: refresh-catalog
`);

  const result = run('flow', 'roots', root, '--format', 'json');
  assert.equal(result.status, 0, result.stderr);
  const inventory = JSON.parse(result.stdout);
  assert.equal(inventory.schemaVersion, 'flow-root-inventory.v1');
  assert.equal(inventory.total, 10, JSON.stringify(inventory.roots, null, 2));
  assert.equal(inventory.traced, 1);
  assert.equal(inventory.coverage, 0.1);
  assert.deepEqual(inventory.roots.find(({ label }) => label === 'POST /checkout').tracedBy, ['checkout']);
  assert(inventory.roots.some(({ kind, label }) => kind === 'schedule' && label === 'reconcile'));
  assert(inventory.roots.some(({ kind, label }) => kind === 'event' && label === 'payments'));
  assert(inventory.roots.some(({ framework, label }) => framework === 'node-cron' && label === '0 3 * * *'));
  assert(inventory.roots.some(({ framework, label }) => framework === 'nestjs' && label === 'inventory.changed'));
  assert(inventory.roots.some(({ kind, label }) => kind === 'rpc' && label === 'GetItem'));
  assert(inventory.roots.some(({ framework, label }) => framework === 'openapi' && label === 'GET /orders'));
  assert(inventory.roots.some(({ framework, label }) => framework === 'openapi' && label === 'POST /catalog/items'));
  assert(inventory.roots.some(({ framework, label }) => framework === 'kubernetes' && label === 'refresh-catalog'));

  const text = run('flow', 'roots', root, '--format', 'text');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /^coverage\t1\/10\t10\.0%/);
  assert.match(text.stdout, /traced\thttp\thttp:src\/CheckoutController\.java:POST:\/checkout/);

  console.log('CLI flow root inventory contracts passed');
} finally {
  rmSync(root, { recursive: true, force: true });
}

function write(name, content) {
  const file = path.join(root, name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content.trimStart());
}

function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: path.resolve('..'), encoding: 'utf8' });
}
