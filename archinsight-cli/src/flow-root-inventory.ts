import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { LinkedFlow } from '@insight/language';

export type FlowRootKind = 'http' | 'rpc' | 'schedule' | 'event';

export interface FlowRootEvidence {
  readonly id: string;
  readonly kind: FlowRootKind;
  readonly framework: string;
  readonly label: string;
  readonly source: string;
  readonly line: number;
  readonly column: number;
  readonly symbol?: string;
  readonly tracedBy: readonly string[];
}

export interface FlowRootInventory {
  readonly schemaVersion: 'flow-root-inventory.v1';
  readonly total: number;
  readonly traced: number;
  readonly coverage: number | null;
  readonly roots: readonly FlowRootEvidence[];
}

const sourceExtensions = new Set(['.java', '.kt', '.kts', '.js', '.jsx', '.ts', '.tsx', '.yaml', '.yml', '.json', '.proto']);
const skippedDirectories = new Set(['.git', '.gradle', '.idea', '.archinsight', 'build', 'dist', 'node_modules', 'out', 'target', 'coverage']);

export async function inventoryFlowRoots(projectRoot: string, flows: readonly LinkedFlow[]): Promise<FlowRootInventory> {
  const candidates = new Map<string, Omit<FlowRootEvidence, 'tracedBy'>>();
  for (const file of await sourceFiles(projectRoot)) {
    const relative = path.relative(projectRoot, file).split(path.sep).join('/');
    const source = await readFile(file, 'utf8');
    if (source.length > 2_000_000) continue;
    for (const root of rootsInSource(relative, source)) candidates.set(root.id, root);
  }
  const tracedByActivation = new Map<string, string[]>();
  for (const flow of flows) {
    const activation = flow.attributes.activation?.[0];
    if (activation === undefined) continue;
    const traced = tracedByActivation.get(activation) ?? [];
    traced.push(flow.id);
    tracedByActivation.set(activation, traced);
  }
  const roots = [...candidates.values()].sort((left, right) => left.id.localeCompare(right.id)).map((root) => ({
    ...root,
    tracedBy: [...(tracedByActivation.get(root.id) ?? [])].sort(),
  }));
  const traced = roots.filter(({ tracedBy }) => tracedBy.length > 0).length;
  return {
    schemaVersion: 'flow-root-inventory.v1',
    total: roots.length,
    traced,
    coverage: roots.length === 0 ? null : traced / roots.length,
    roots,
  };
}

export function formatFlowRootInventory(inventory: FlowRootInventory): string {
  const coverage = inventory.coverage === null ? '-' : `${(inventory.coverage * 100).toFixed(1)}%`;
  const lines = [`coverage\t${inventory.traced}/${inventory.total}\t${coverage}`];
  for (const root of inventory.roots) {
    lines.push([
      root.tracedBy.length > 0 ? 'traced' : 'untraced', root.kind, root.id, root.source,
      `${root.line}:${root.column + 1}`, root.symbol ?? '-', root.tracedBy.join(',') || '-',
    ].join('\t'));
  }
  return `${lines.join('\n')}\n`;
}

async function sourceFiles(root: string): Promise<readonly string[]> {
  const result: string[] = [];
  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!skippedDirectories.has(entry.name)) await visit(file);
      } else if (entry.isFile() && sourceExtensions.has(path.extname(entry.name).toLowerCase())) {
        result.push(file);
      }
    }
  }
  await visit(root);
  return result;
}

function rootsInSource(sourceName: string, source: string): readonly Omit<FlowRootEvidence, 'tracedBy'>[] {
  const extension = path.extname(sourceName).toLowerCase();
  if (extension === '.json') return jsonOpenApiRoots(sourceName, source);
  const lines = source.split(/\r?\n/);
  const roots: Array<Omit<FlowRootEvidence, 'tracedBy'>> = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const javaHttp = /@(Get|Post|Put|Delete|Patch)Mapping\s*\(([^)]*)\)/.exec(line);
    if (javaHttp !== null) {
      const method = javaHttp[1]!.toUpperCase();
      const route = quotedValue(javaHttp[2]!) ?? '/';
      roots.push(root('http', 'spring', `${method} ${route}`, sourceName, index, line.indexOf('@'), nextSymbol(lines, index), `${method}:${route}`));
    }
    const express = /\b(?:app|router)\.(get|post|put|delete|patch|all)\s*\(\s*['"`]([^'"`]+)['"`]/i.exec(line);
    if (express !== null) {
      const method = express[1]!.toUpperCase();
      const route = express[2]!;
      roots.push(root('http', 'express', `${method} ${route}`, sourceName, index, express.index, nearestSymbol(lines, index), `${method}:${route}`));
    }
    if (/@Scheduled\s*\(/.test(line)) {
      const symbol = nextSymbol(lines, index);
      roots.push(root('schedule', 'spring', symbol ?? 'scheduled job', sourceName, index, line.indexOf('@'), symbol, symbol ?? `line-${index + 1}`));
    }
    const jsSchedule = /\b(?:cron|schedule)\.schedule\s*\(\s*['"`]([^'"`]+)['"`]/.exec(line);
    if (jsSchedule !== null) {
      const symbol = nearestSymbol(lines, index);
      roots.push(root('schedule', 'node-cron', jsSchedule[1]!, sourceName, index, jsSchedule.index, symbol, `${jsSchedule[1]}:${symbol ?? 'anonymous'}`));
    }
    const listener = /@(KafkaListener|RabbitListener|JmsListener|EventListener)\s*\(([^)]*)\)/.exec(line);
    if (listener !== null) {
      const channel = quotedValue(listener[2]!) ?? nextSymbol(lines, index) ?? 'event';
      roots.push(root('event', listener[1]!, channel, sourceName, index, listener.index, nextSymbol(lines, index), `${listener[1]}:${channel}`));
    }
    const messagePattern = /@MessagePattern\s*\(\s*['"`]([^'"`]+)['"`]/.exec(line);
    if (messagePattern !== null) {
      roots.push(root('event', 'nestjs', messagePattern[1]!, sourceName, index, messagePattern.index, nextSymbol(lines, index), messagePattern[1]!));
    }
    const rpc = /^\s*rpc\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(line);
    if (rpc !== null) roots.push(root('rpc', 'protobuf', rpc[1]!, sourceName, index, line.indexOf('rpc'), rpc[1], rpc[1]!));
  }
  roots.push(...yamlRoots(sourceName, lines));
  return roots;
}

function yamlRoots(sourceName: string, lines: readonly string[]): readonly Omit<FlowRootEvidence, 'tracedBy'>[] {
  if (!['.yaml', '.yml'].includes(path.extname(sourceName).toLowerCase())) return [];
  const roots: Array<Omit<FlowRootEvidence, 'tracedBy'>> = [];
  let openApiPath: { value: string; indent: number } | undefined;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const route = /^(\s*)(\/[^:]+):\s*$/.exec(line);
    if (route !== null) openApiPath = { value: route[2]!, indent: route[1]!.length };
    const method = /^(\s*)(get|post|put|delete|patch):\s*$/i.exec(line);
    if (method !== null && openApiPath !== undefined && method[1]!.length > openApiPath.indent) {
      const verb = method[2]!.toUpperCase();
      roots.push(root('http', 'openapi', `${verb} ${openApiPath.value}`, sourceName, index, method[1]!.length, undefined, `${verb}:${openApiPath.value}`));
    }
  }
  const cronKind = lines.findIndex((line) => /^\s*kind:\s*CronJob\s*$/.test(line));
  if (cronKind >= 0) {
    const nameIndex = lines.findIndex((line, index) => index > cronKind && /^\s*name:\s*[^\s#]+/.test(line));
    const name = nameIndex < 0 ? path.basename(sourceName) : lines[nameIndex]!.split(':', 2)[1]!.trim();
    roots.push(root('schedule', 'kubernetes', name, sourceName, cronKind, lines[cronKind]!.indexOf('kind'), name, name));
  }
  return roots;
}

function jsonOpenApiRoots(sourceName: string, source: string): readonly Omit<FlowRootEvidence, 'tracedBy'>[] {
  try {
    const document = JSON.parse(source) as { paths?: Record<string, Record<string, unknown>> };
    return Object.entries(document.paths ?? {}).flatMap(([route, operations]) =>
      Object.keys(operations).filter((method) => /^(get|post|put|delete|patch)$/i.test(method)).map((method) =>
        root('http', 'openapi', `${method.toUpperCase()} ${route}`, sourceName, 0, 0, undefined, `${method.toUpperCase()}:${route}`)
      )
    );
  } catch {
    return [];
  }
}

function root(kind: FlowRootKind, framework: string, label: string, source: string, line: number, column: number, symbol: string | undefined, semanticId: string): Omit<FlowRootEvidence, 'tracedBy'> {
  return {
    id: `${kind}:${source}:${semanticId}`,
    kind, framework, label, source, line: line + 1, column: Math.max(0, column),
    ...(symbol === undefined ? {} : { symbol }),
  };
}

function quotedValue(value: string): string | undefined {
  return /['"`]([^'"`]+)['"`]/.exec(value)?.[1];
}

function nextSymbol(lines: readonly string[], from: number): string | undefined {
  for (let index = from + 1; index < Math.min(lines.length, from + 7); index++) {
    const symbol = functionSymbol(lines[index]!);
    if (symbol !== undefined) return symbol;
  }
  return undefined;
}

function nearestSymbol(lines: readonly string[], from: number): string | undefined {
  for (let index = from; index >= Math.max(0, from - 5); index--) {
    const symbol = functionSymbol(lines[index]!);
    if (symbol !== undefined) return symbol;
  }
  return undefined;
}

function functionSymbol(line: string): string | undefined {
  return /\b(?:fun|function)\s+([A-Za-z_$][\w$]*)/.exec(line)?.[1]
    ?? /\b(?:public|private|protected|static|async|suspend|final|open|override|export|const|let|var|void|[A-Z][\w<>?, ]*)\s+([A-Za-z_$][\w$]*)\s*\(/.exec(line)?.[1];
}
