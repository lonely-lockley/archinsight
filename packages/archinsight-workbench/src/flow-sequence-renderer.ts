import { loadTechnologyIconSvg } from '@archinsight/icons';
import type {
  FlowSequenceBodyItem,
  FlowSequenceDiagram,
  FlowSequenceParticipant,
  FlowSequenceParticipantCard,
  FlowSequenceParticipantTheme,
  FlowSequenceStep,
  SourceLocation
} from '@insight/language';

export interface FlowSequenceRendererOptions {
  readonly theme: 'light' | 'dark';
}

export interface FlowSequenceRenderRequest {
  readonly diagram: FlowSequenceDiagram;
  readonly renderId: string;
}

export interface FlowSequenceRenderResult {
  readonly svg: string;
}

export interface FlowSequenceRenderer {
  render(request: FlowSequenceRenderRequest): Promise<FlowSequenceRenderResult>;
}

// Matches the node geometry emitted by the Graphviz DOT renderer: 2×1 inch
// minimum nodes, 1 inch nodesep, 6 point rounded corners, and Times labels.
const MIN_CARD_WIDTH = 144;
const MIN_CARD_HEIGHT = 72;
const PARTICIPANT_GAP = 72;
const MARGIN_X = 24;
const MARGIN_Y = 16;
const HEADING_HEIGHT = 40;
const HEADING_WITH_DESCRIPTION_HEIGHT = 58;
const FIRST_STEP_GAP = 44;
const STEP_HEIGHT = 56;
const BOTTOM_CARD_GAP = 32;

export async function createFlowSequenceRenderer(
  options: FlowSequenceRendererOptions,
): Promise<FlowSequenceRenderer> {
  return {
    async render({ diagram, renderId }) {
      validateEndpoints(diagram);
      const icons = await loadParticipantIcons(diagram.participants);
      return { svg: renderSequenceSvg(diagram, renderId, options.theme, icons) };
    }
  };
}

function renderSequenceSvg(
  diagram: FlowSequenceDiagram,
  renderId: string,
  theme: 'light' | 'dark',
  icons: ReadonlyMap<string, string>,
): string {
  const layouts = participantsLeftToRight(diagram).map((participant) => participantLayout(participant, theme, icons));
  const participantCount = layouts.length;
  const contentWidth = participantCount === 0
    ? 360
    : layouts.reduce((sum, layout) => sum + layout.width, 0)
      + Math.max(0, participantCount - 1) * PARTICIPANT_GAP;
  const width = contentWidth + MARGIN_X * 2;
  const headingHeight = diagram.description === undefined ? HEADING_HEIGHT : HEADING_WITH_DESCRIPTION_HEIGHT;
  const maxCardHeight = Math.max(MIN_CARD_HEIGHT, ...layouts.map(({ height }) => height));
  const topRankCenterY = MARGIN_Y + headingHeight + maxCardHeight / 2;
  const firstStepY = topRankCenterY + maxCardHeight / 2 + FIRST_STEP_GAP;
  const sequence = sequenceLayout(diagram);
  const stepAreaHeight = Math.max(1, sequence.rowCount) * STEP_HEIGHT;
  const bottomRankCenterY = firstStepY + stepAreaHeight + BOTTOM_CARD_GAP + maxCardHeight / 2;
  const height = bottomRankCenterY + maxCardHeight / 2 + MARGIN_Y;
  const markerPrefix = safeDomId(renderId);
  let nextX = MARGIN_X;
  const positioned = layouts.map((layout) => {
    const centerX = nextX + layout.width / 2;
    nextX += layout.width + PARTICIPANT_GAP;
    return { ...layout, centerX };
  });
  const participantX = new Map(positioned.map(({ participant, centerX }) => [participant.id, centerX]));
  const palette = diagramPalette(theme);
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" id="${escapeAttribute(markerPrefix)}" role="img" aria-label="${escapeAttribute(`${diagram.title} sequence diagram`)}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    '<defs>',
    filledArrowMarker(`${markerPrefix}-sync-arrow`, palette.message),
    openArrowMarker(`${markerPrefix}-async-arrow`, palette.message),
    openArrowMarker(`${markerPrefix}-reply-arrow`, palette.message),
    filledArrowMarker(`${markerPrefix}-warning-arrow`, palette.warning),
    openArrowMarker(`${markerPrefix}-warning-async-arrow`, palette.warning),
    openArrowMarker(`${markerPrefix}-warning-reply-arrow`, palette.warning),
    '</defs>',
    `<rect class="flow-sequence-background" x="0" y="0" width="${width}" height="${height}" fill="${palette.background}" stroke="none" />`,
    `<text class="flow-sequence-title" x="${width / 2}" y="${MARGIN_Y + 15}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="14" font-weight="bold" fill="${palette.heading}">${escapeText(diagram.title)}</text>`,
  ];
  if (diagram.description !== undefined) {
    parts.push(`<text class="flow-sequence-description" x="${width / 2}" y="${MARGIN_Y + 34}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="10" fill="${palette.muted}">${escapeText(ellipsize(diagram.description, 100))}</text>`);
  }
  for (const layout of positioned) {
    const topY = topRankCenterY - layout.height / 2;
    const bottomY = bottomRankCenterY - layout.height / 2;
    parts.push(`<line class="flow-sequence-lifeline" x1="${layout.centerX}" y1="${topY + layout.height}" x2="${layout.centerX}" y2="${bottomY}" stroke="${palette.lifeline}" stroke-width="1" stroke-dasharray="5 5" />`);
  }
  for (const frame of sequence.frames) {
    parts.push(sequenceFrameSvg(frame, firstStepY, width, palette));
  }
  for (const condition of sequence.conditions) {
    parts.push(sequenceConditionSvg(condition, firstStepY, width, palette));
  }
  for (const branch of sequence.conditionBranches) {
    parts.push(sequenceConditionBranchSvg(branch, firstStepY, width, palette));
  }
  for (const reference of sequence.references) {
    parts.push(sequenceReferenceSvg(reference, firstStepY, width, palette));
  }
  for (const layout of positioned) {
    parts.push(participantCardSvg(layout, layout.centerX - layout.width / 2, topRankCenterY - layout.height / 2, 'top'));
    parts.push(participantCardSvg(layout, layout.centerX - layout.width / 2, bottomRankCenterY - layout.height / 2, 'bottom'));
  }
  diagram.steps.forEach((step, index) => {
    const row = sequence.stepRows.get(step.id) ?? index;
    parts.push(stepSvg(
      step,
      participantX.get(step.source)!,
      participantX.get(step.target)!,
      firstStepY + row * STEP_HEIGHT,
      markerPrefix,
      palette,
    ));
  });
  parts.push('</svg>');
  return parts.join('');
}

interface SequenceFrameLayout {
  readonly id: string;
  readonly kind: 'group' | 'loop';
  readonly label: string;
  readonly depth: number;
  readonly startRow: number;
  readonly endRow: number;
}

interface SequenceConditionBranchLayout {
  readonly id: string;
  readonly kind: 'if' | 'else-if' | 'else';
  readonly row: number;
  readonly depth: number;
  readonly label: string;
  readonly first: boolean;
}

interface SequenceConditionLayout {
  readonly id: string;
  readonly depth: number;
  readonly startRow: number;
  readonly endRow: number;
}

interface SequenceReferenceLayout {
  readonly id: string;
  readonly row: number;
  readonly depth: number;
  readonly title: string;
  readonly resolved: boolean;
  readonly backlink: boolean;
  readonly declaration?: SourceLocation;
}

function sequenceLayout(diagram: FlowSequenceDiagram): {
  readonly rowCount: number;
  readonly stepRows: ReadonlyMap<string, number>;
  readonly frames: readonly SequenceFrameLayout[];
  readonly conditions: readonly SequenceConditionLayout[];
  readonly conditionBranches: readonly SequenceConditionBranchLayout[];
  readonly references: readonly SequenceReferenceLayout[];
} {
  const stepRows = new Map<string, number>();
  const frames: SequenceFrameLayout[] = [];
  const conditions: SequenceConditionLayout[] = [];
  const conditionBranches: SequenceConditionBranchLayout[] = [];
  const references: SequenceReferenceLayout[] = [];
  let row = 0;
  const visit = (items: readonly FlowSequenceBodyItem[], depth: number): void => {
    for (const item of items) {
      if (item.kind === 'interaction') {
        stepRows.set(item.stepId, row++);
        continue;
      }
      if (item.kind === 'reference') {
        references.push({
          id: item.id,
          row: row++,
          depth,
          title: item.title,
          resolved: item.resolved,
          backlink: false,
          ...(item.declaration === undefined ? {} : { declaration: item.declaration }),
        });
        continue;
      }
      if (item.kind === 'group' || item.kind === 'loop') {
        const startRow = row++;
        visit(item.body, depth + 1);
        frames.push({
          id: item.id,
          kind: item.kind,
          label: item.label,
          depth,
          startRow,
          endRow: Math.max(startRow, row - 1),
        });
        continue;
      }
      const startRow = row;
      item.branches.forEach((branch, branchIndex) => {
        const branchRow = row++;
        conditionBranches.push({
          id: branch.id,
          kind: branch.kind,
          row: branchRow,
          depth,
          first: branchIndex === 0,
          label: branch.kind === 'else'
            ? 'else'
            : `${branch.kind === 'else-if' ? 'else if' : 'if'}: ${branch.label}`,
        });
        visit(branch.body, depth + 1);
      });
      if (item.branches.length > 0) {
        conditions.push({ id: item.id, depth, startRow, endRow: Math.max(startRow, row - 1) });
      }
    }
  };
  const body = diagram.body ?? diagram.steps.map(({ id }) => ({ kind: 'interaction' as const, stepId: id }));
  visit(body, 0);
  for (const backlink of diagram.referencedBy ?? []) {
    references.push({
      id: `referenced-by-${backlink.flowId}`,
      row: row++,
      depth: 0,
      title: backlink.title,
      resolved: true,
      backlink: true,
      ...(backlink.declaration === undefined ? {} : { declaration: backlink.declaration }),
    });
  }
  for (const step of diagram.steps) {
    if (!stepRows.has(step.id)) stepRows.set(step.id, row++);
  }
  return {
    rowCount: row,
    stepRows,
    frames: [...frames].sort((left, right) => left.depth - right.depth || left.startRow - right.startRow),
    conditions: [...conditions].sort((left, right) => left.depth - right.depth || left.startRow - right.startRow),
    conditionBranches,
    references,
  };
}

function sequenceFrameSvg(
  frame: SequenceFrameLayout,
  firstRowY: number,
  width: number,
  palette: DiagramPalette,
): string {
  const inset = MARGIN_X + frame.depth * 8;
  const top = firstRowY + frame.startRow * STEP_HEIGHT - 22;
  const bottom = firstRowY + frame.endRow * STEP_HEIGHT + 22;
  const frameWidth = width - inset * 2;
  return [
    `<g id="flow-frame-${safeDomId(frame.id)}" class="flow-sequence-frame flow-sequence-frame-${frame.kind}">`,
    `<rect x="${number(inset)}" y="${number(top)}" width="${number(frameWidth)}" height="${number(bottom - top)}" rx="4" fill="none" stroke="${palette.lifeline}" stroke-width="1" />`,
    `<text x="${number(inset + 8)}" y="${number(top + 15)}" font-family="${FONT_FAMILY}" font-size="10" font-weight="bold" fill="${palette.muted}">${escapeText(`${frame.kind}: ${frame.label}`)}</text>`,
    '</g>',
  ].join('');
}

function sequenceConditionSvg(
  condition: SequenceConditionLayout,
  firstRowY: number,
  width: number,
  palette: DiagramPalette,
): string {
  const inset = MARGIN_X + condition.depth * 8;
  const top = firstRowY + condition.startRow * STEP_HEIGHT - 22;
  const bottom = firstRowY + condition.endRow * STEP_HEIGHT + 22;
  return [
    `<g id="flow-condition-${safeDomId(condition.id)}" class="flow-sequence-condition">`,
    `<rect x="${number(inset)}" y="${number(top)}" width="${number(width - inset * 2)}" height="${number(bottom - top)}" rx="4" fill="none" stroke="${palette.lifeline}" stroke-width="1" />`,
    '</g>',
  ].join('');
}

function sequenceConditionBranchSvg(
  branch: SequenceConditionBranchLayout,
  firstRowY: number,
  width: number,
  palette: DiagramPalette,
): string {
  const inset = MARGIN_X + branch.depth * 8;
  const y = firstRowY + branch.row * STEP_HEIGHT - 22;
  const parts = [
    `<g id="flow-condition-branch-${safeDomId(branch.id)}" class="flow-sequence-condition-branch flow-sequence-condition-branch-${branch.kind}">`,
  ];
  if (!branch.first) {
    parts.push(`<line x1="${number(inset)}" y1="${number(y)}" x2="${number(width - inset)}" y2="${number(y)}" stroke="${palette.lifeline}" stroke-width="1" stroke-dasharray="4 4" />`);
  }
  parts.push(
    `<text x="${number(inset + 8)}" y="${number(y + 15)}" font-family="${FONT_FAMILY}" font-size="10" font-weight="bold" fill="${palette.muted}">${escapeText(branch.label)}</text>`,
    '</g>',
  );
  return parts.join('');
}

function sequenceReferenceSvg(
  reference: SequenceReferenceLayout,
  firstRowY: number,
  width: number,
  palette: DiagramPalette,
): string {
  const inset = MARGIN_X + reference.depth * 8;
  const y = firstRowY + reference.row * STEP_HEIGHT - 17;
  const badge = [
    `<g id="flow-reference-${safeDomId(reference.id)}" class="flow-sequence-reference${reference.backlink ? ' flow-sequence-reference-backlink' : ''}${reference.resolved ? '' : ' flow-sequence-reference-unresolved'}">`,
    `<rect x="${number(inset)}" y="${number(y)}" width="${number(width - inset * 2)}" height="34" rx="4" fill="none" stroke="${reference.resolved ? palette.message : palette.warning}" stroke-width="1.5" />`,
    `<text x="${number(width / 2)}" y="${number(y + 21)}" text-anchor="middle" font-family="${FONT_FAMILY}" font-size="11" font-weight="bold" fill="${reference.resolved ? palette.message : palette.warning}">${escapeText(`${reference.backlink ? 'referenced by' : 'ref'}: ${reference.title}`)}</text>`,
    '</g>',
  ].join('');
  if (!reference.resolved || reference.declaration === undefined) return badge;
  return [
    `<a href="${escapeAttribute(declarationHref(reference.declaration))}" aria-label="Go to declaration">`,
    '<title>Go to declaration</title>',
    badge,
    '</a>',
  ].join('');
}

function declarationHref(declaration: SourceLocation): string {
  return `insight://goto?source=${encodeURIComponent(declaration.sourceName)}&line=${declaration.line}&column=${declaration.column}`;
}

function participantCardSvg(
  layout: ParticipantLayout,
  x: number,
  y: number,
  position: 'top' | 'bottom',
): string {
  const { participant, card, colors, icon, width, height, rows } = layout;
  const participantToken = safeDomId(participant.id);
  const textCenter = icon === undefined ? x + width / 2 : x + (width + 48) / 2;
  const baselines = rowBaselines(rows);
  const first = rows[0];
  const last = rows.at(-1);
  const blockHeight = first === undefined || last === undefined
    ? 0
    : first.fontSize + (baselines.at(-1) ?? 0) + last.fontSize * 0.3;
  const firstBaselineY = y + (height - blockHeight) / 2 + (first?.fontSize ?? 0);
  const parts = [
    `<g id="flow-participant-${participantToken}-${position}" class="flow-sequence-participant flow-sequence-participant-${position} flow-sequence-participant-${participant.kind}" data-flow-participant-id="${escapeAttribute(participant.id)}">`,
    `<path d="${roundedCardPath(x, y, width, height)}" fill="${escapeAttribute(colors.fill)}" stroke="${escapeAttribute(colors.stroke)}" />`,
  ];
  if (icon !== undefined && card.iconId !== undefined) {
    parts.push(iconSvg(icon, card.iconId, x + 12, y + 8, 32, height - 16, colors.text));
  }
  rows.forEach((row, index) => {
    parts.push(`<text xml:space="preserve" text-anchor="middle" x="${number(textCenter)}" y="${number(firstBaselineY + baselines[index])}" font-family="${FONT_FAMILY}"${row.bold ? ' font-weight="bold"' : ''} font-size="${row.fontSize.toFixed(2)}" fill="${escapeAttribute(colors.text)}">${escapeText(row.value)}</text>`);
  });
  parts.push('</g>');
  return parts.join('');
}

function participantLayout(
  participant: FlowSequenceParticipant,
  theme: 'light' | 'dark',
  icons: ReadonlyMap<string, string>,
): ParticipantLayout {
  const card = participant.card ?? fallbackCard(participant);
  const icon = card.iconId === undefined ? undefined : icons.get(card.iconId);
  const rows = cardRows(card);
  const textWidth = Math.max(0, ...rows.map(({ value, fontSize, bold }) => estimatedTextWidth(value, fontSize, bold)));
  const width = Math.max(MIN_CARD_WIDTH, Math.ceil(textWidth + 16 + (icon === undefined ? 0 : 48)));
  const baselines = rowBaselines(rows);
  const first = rows[0];
  const last = rows.at(-1);
  const blockHeight = first === undefined || last === undefined
    ? 0
    : first.fontSize + (baselines.at(-1) ?? 0) + last.fontSize * 0.3;
  return {
    participant,
    card,
    colors: card[theme],
    icon,
    rows,
    width,
    height: Math.max(MIN_CARD_HEIGHT, number(blockHeight + 11)),
  };
}

function cardRows(card: FlowSequenceParticipantCard): readonly CardTextRow[] {
  return [
    ...graphvizWrappedLines(`{${card.title}}`).map((value) => ({ value, fontSize: 9, bold: false })),
    ...graphvizWrappedLines(card.name).map((value) => ({ value, fontSize: 14, bold: true })),
    ...(card.subtitle === undefined
      ? []
      : graphvizWrappedLines(`[ ${card.subtitle} ]`).map((value) => ({ value, fontSize: 10, bold: false }))),
    ...(card.description === undefined
      ? []
      : graphvizWrappedLines(card.description).map((value) => ({ value, fontSize: 10, bold: false }))),
  ];
}

function rowBaselines(rows: readonly CardTextRow[]): readonly number[] {
  const result: number[] = [];
  let baseline = 0;
  rows.forEach((row, index) => {
    if (index > 0) {
      const previous = rows[index - 1];
      baseline += previous.fontSize === 9 && row.fontSize === 14
        ? 17.4
        : previous.fontSize === 14 && row.fontSize === 10
          ? 19.2
          : 16;
    }
    result.push(baseline);
  });
  return result;
}

function stepSvg(
  step: FlowSequenceStep,
  sourceX: number,
  targetX: number,
  y: number,
  markerPrefix: string,
  palette: DiagramPalette,
): string {
  const warning = step.conformance === 'missing'
    || step.conformance === 'ambiguous'
    || step.conformance === 'unresolved';
  const reply = step.authoredOperator === '<-';
  const color = warning ? palette.warning : palette.message;
  const marker = warning
    ? `${markerPrefix}-${reply ? 'warning-reply' : step.asynchronous ? 'warning-async' : 'warning'}-arrow`
    : `${markerPrefix}-${reply ? 'reply' : step.asynchronous ? 'async' : 'sync'}-arrow`;
  const dash = warning || reply ? ' stroke-dasharray="5 4"' : '';
  const className = `flow-sequence-step flow-sequence-step-${step.conformance}${step.asynchronous ? ' flow-sequence-step-async' : ''}${reply ? ' flow-sequence-step-reply' : ''}`;
  if (sourceX === targetX) {
    const loopWidth = 56;
    const loopHeight = 28;
    return [
      `<g id="flow-step-${safeDomId(step.id)}" class="${className}">`,
      stepTextSvg(step, sourceX + loopWidth / 2, y, color),
      `<path d="M ${sourceX} ${y} H ${sourceX + loopWidth} V ${y + loopHeight} H ${sourceX}" fill="none" stroke="${color}" stroke-width="1.5"${dash} marker-end="url(#${escapeAttribute(marker)})" />`,
      '</g>'
    ].join('');
  }
  const inset = 4;
  const direction = targetX > sourceX ? 1 : -1;
  const startX = sourceX + inset * direction;
  const endX = targetX - inset * direction;
  return [
    `<g id="flow-step-${safeDomId(step.id)}" class="${className}">`,
    stepTextSvg(step, (sourceX + targetX) / 2, y, color),
    `<line x1="${startX}" y1="${y}" x2="${endX}" y2="${y}" stroke="${color}" stroke-width="1.5"${dash} marker-end="url(#${escapeAttribute(marker)})" />`,
    '</g>'
  ].join('');
}

function fallbackCard(participant: FlowSequenceParticipant): FlowSequenceParticipantCard {
  return {
    title: participant.type,
    name: participant.label,
    light: fallbackParticipantTheme('light', participant.kind),
    dark: fallbackParticipantTheme('dark', participant.kind),
  };
}

function fallbackParticipantTheme(
  theme: 'light' | 'dark',
  kind: FlowSequenceParticipant['kind'],
): FlowSequenceParticipantTheme {
  if (kind === 'unresolved') {
    return theme === 'light'
      ? { fill: '#999999', stroke: '#f4f4f4', text: '#f4f4f4' }
      : { fill: '#737C67', stroke: '#2e2e2e', text: '#f4f4f4' };
  }
  return theme === 'light'
    ? { fill: '#438dd5', stroke: '#f4f4f4', text: '#f4f4f4' }
    : { fill: '#5A189A', stroke: '#2e2e2e', text: '#f4f4f4' };
}

async function loadParticipantIcons(
  participants: readonly FlowSequenceParticipant[],
): Promise<ReadonlyMap<string, string>> {
  const ids = [...new Set(participants.flatMap(({ card }) => card?.iconId === undefined ? [] : [card.iconId]))];
  const loaded = await Promise.all(ids.map(async (id) => [id, await loadTechnologyIconSvg(id)] as const));
  return new Map(loaded.flatMap(([id, svg]) => svg === undefined ? [] : [[id, svg] as const]));
}

function iconSvg(
  asset: string,
  iconId: string,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
): string {
  const match = /^<svg\b([^>]*)>([\s\S]*)<\/svg>$/i.exec(asset.trim());
  if (match === null) return '';
  const viewBox = /\bviewBox="([^"]+)"/i.exec(match[1])?.[1] ?? '0 0 128 128';
  const content = match[2].replace(/currentColor/g, escapeAttribute(color));
  return `<svg class="flow-sequence-participant-icon" aria-label="${escapeAttribute(iconId)} icon" x="${number(x)}" y="${number(y)}" width="${number(width)}" height="${number(height)}" viewBox="${escapeAttribute(viewBox)}" fill="${escapeAttribute(color)}" preserveAspectRatio="xMidYMid meet">${content}</svg>`;
}

function validateEndpoints(diagram: FlowSequenceDiagram): void {
  const participants = new Set(diagram.participants.map(({ id }) => id));
  for (const step of diagram.steps) {
    if (!participants.has(step.source) || !participants.has(step.target)) {
      throw new Error(`Flow step '${step.id}' references a participant outside the diagram`);
    }
  }
}

/**
 * Places every acyclic interaction from left to right. Participants in a real
 * request/reply cycle stay together and retain their first-occurrence order,
 * because at least one arrow inside such a cycle must point back to the left.
 */
function participantsLeftToRight(diagram: FlowSequenceDiagram): readonly FlowSequenceParticipant[] {
  const participantById = new Map(diagram.participants.map((participant) => [participant.id, participant]));
  const originalIndex = new Map(diagram.participants.map((participant, index) => [participant.id, index]));
  const firstOccurrence = new Map<string, number>();
  const adjacency = new Map(diagram.participants.map(({ id }) => [id, new Set<string>()]));
  diagram.steps.forEach((step, index) => {
    if (!firstOccurrence.has(step.source)) firstOccurrence.set(step.source, index * 2);
    if (!firstOccurrence.has(step.target)) firstOccurrence.set(step.target, index * 2 + 1);
    if (step.source !== step.target) adjacency.get(step.source)!.add(step.target);
  });

  const components = stronglyConnectedParticipants(diagram.participants.map(({ id }) => id), adjacency);
  const componentByParticipant = new Map<string, number>();
  components.forEach((component, componentIndex) => {
    component.forEach((participantId) => componentByParticipant.set(participantId, componentIndex));
  });
  const componentEdges = components.map(() => new Set<number>());
  const indegree = components.map(() => 0);
  for (const [source, targets] of adjacency) {
    const sourceComponent = componentByParticipant.get(source)!;
    for (const target of targets) {
      const targetComponent = componentByParticipant.get(target)!;
      if (sourceComponent === targetComponent || componentEdges[sourceComponent]!.has(targetComponent)) continue;
      componentEdges[sourceComponent]!.add(targetComponent);
      indegree[targetComponent]! += 1;
    }
  }

  const participantOrder = (left: string, right: string): number =>
    (firstOccurrence.get(left) ?? Number.POSITIVE_INFINITY) - (firstOccurrence.get(right) ?? Number.POSITIVE_INFINITY)
    || originalIndex.get(left)! - originalIndex.get(right)!;
  const componentOrder = (left: number, right: number): number => {
    const leftFirst = Math.min(...components[left]!.map((id) => firstOccurrence.get(id) ?? Number.POSITIVE_INFINITY));
    const rightFirst = Math.min(...components[right]!.map((id) => firstOccurrence.get(id) ?? Number.POSITIVE_INFINITY));
    const leftOriginal = Math.min(...components[left]!.map((id) => originalIndex.get(id)!));
    const rightOriginal = Math.min(...components[right]!.map((id) => originalIndex.get(id)!));
    return leftFirst - rightFirst || leftOriginal - rightOriginal;
  };

  const available = components.flatMap((_, index) => indegree[index] === 0 ? [index] : []);
  const ordered: FlowSequenceParticipant[] = [];
  while (available.length > 0) {
    available.sort(componentOrder);
    const componentIndex = available.shift()!;
    for (const id of [...components[componentIndex]!].sort(participantOrder)) {
      ordered.push(participantById.get(id)!);
    }
    for (const target of componentEdges[componentIndex]!) {
      indegree[target]! -= 1;
      if (indegree[target] === 0) available.push(target);
    }
  }
  return ordered;
}

function stronglyConnectedParticipants(
  participantIds: readonly string[],
  adjacency: ReadonlyMap<string, ReadonlySet<string>>,
): readonly (readonly string[])[] {
  let nextIndex = 0;
  const indexById = new Map<string, number>();
  const lowLinkById = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  const visit = (participantId: string): void => {
    const index = nextIndex++;
    indexById.set(participantId, index);
    lowLinkById.set(participantId, index);
    stack.push(participantId);
    onStack.add(participantId);
    for (const target of adjacency.get(participantId) ?? []) {
      if (!indexById.has(target)) {
        visit(target);
        lowLinkById.set(participantId, Math.min(lowLinkById.get(participantId)!, lowLinkById.get(target)!));
      } else if (onStack.has(target)) {
        lowLinkById.set(participantId, Math.min(lowLinkById.get(participantId)!, indexById.get(target)!));
      }
    }
    if (lowLinkById.get(participantId) !== index) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop()!;
      onStack.delete(member);
      component.push(member);
    } while (member !== participantId);
    components.push(component);
  };

  participantIds.forEach((participantId) => {
    if (!indexById.has(participantId)) visit(participantId);
  });
  return components;
}

function stepTextSvg(step: FlowSequenceStep, x: number, arrowY: number, color: string): string {
  const rows = stepTextRows(step);
  const firstY = arrowY - 9 - (rows.length - 1) * 14;
  return rows.map((row, index) => {
    const content = row.ordinalPrefix === undefined
      ? escapeText(row.value)
      : `<tspan font-weight="bold">${row.ordinalPrefix}.</tspan><tspan> ${escapeText(row.value)}</tspan>`;
    return `<text class="flow-sequence-step-${row.kind}" xml:space="preserve" x="${number(x)}" y="${number(firstY + index * 14)}" text-anchor="middle" font-family="${FONT_FAMILY}"${row.bold ? ' font-weight="bold"' : ''} font-size="${row.fontSize}" fill="${color}">${content}</text>`;
  }).join('');
}

function stepTextRows(step: FlowSequenceStep): readonly StepTextRow[] {
  const codeSymbol = step.codeSymbol ?? step.attributes.codeSymbol?.[0];
  const codeSource = step.codeSource ?? step.attributes.codeSource?.[0];
  const description = step.description ?? step.attributes.description?.[0];
  if (step.authoredOperator === '<-') {
    return description === undefined
      ? [{ kind: 'title', value: `${step.ordinal}.`, fontSize: 12, bold: true }]
      : [{ kind: 'description', value: description, ordinalPrefix: step.ordinal, fontSize: 10, bold: false }];
  }
  return [
    { kind: 'title', value: codeSymbol === undefined ? `${step.ordinal}.` : `${step.ordinal}. ${codeSymbol}`, fontSize: 12, bold: true },
    ...(codeSource === undefined
      ? []
      : [{ kind: 'source' as const, value: `[ ${codeSource} ]`, fontSize: 10, bold: false }]),
    ...(description === undefined
      ? []
      : [{ kind: 'description' as const, value: description, fontSize: 10, bold: false }]),
  ];
}

function graphvizWrappedLines(value: string): readonly string[] {
  if (value.includes('\n')) return value.split('\n');
  const words = value.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [value];
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current.length === 0 ? word : `${current} ${word}`;
    if (candidate.length <= 50 || current.length === 0) {
      current = candidate;
      continue;
    }
    lines.push(current);
    current = word;
  }
  if (current.length > 0) lines.push(current);
  return lines;
}

function estimatedTextWidth(value: string, fontSize: number, bold: boolean): number {
  const units = [...value].reduce((sum, character) => sum + serifCharacterWidth(character), 0);
  return units * fontSize * (bold ? 1.04 : 1);
}

function serifCharacterWidth(character: string): number {
  if (/\s/.test(character)) return 0.25;
  if (/[ilI.,'`!|:\[\]{}()]/.test(character)) return 0.28;
  if (/[MW@%&]/.test(character)) return 0.85;
  if (/[A-Z0-9]/.test(character)) return 0.62;
  return 0.5;
}

function roundedCardPath(x: number, y: number, width: number, height: number): string {
  const right = x + width;
  const bottom = y + height;
  return [
    `M${number(x + 12)},${number(y)}`,
    `H${number(right - 12)}`,
    `C${number(right - 5)},${number(y)} ${number(right)},${number(y + 5)} ${number(right)},${number(y + 12)}`,
    `V${number(bottom - 12)}`,
    `C${number(right)},${number(bottom - 5)} ${number(right - 5)},${number(bottom)} ${number(right - 12)},${number(bottom)}`,
    `H${number(x + 12)}`,
    `C${number(x + 5)},${number(bottom)} ${number(x)},${number(bottom - 5)} ${number(x)},${number(bottom - 12)}`,
    `V${number(y + 12)}`,
    `C${number(x)},${number(y + 5)} ${number(x + 5)},${number(y)} ${number(x + 12)},${number(y)}`,
  ].join(' ');
}

function number(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function ellipsize(value: string, maxCharacters: number): string {
  return value.length <= maxCharacters ? value : `${value.slice(0, Math.max(1, maxCharacters - 1)).trimEnd()}…`;
}

function filledArrowMarker(id: string, color: string): string {
  return `<marker id="${escapeAttribute(id)}" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="strokeWidth"><path d="M 0 0 L 10 4 L 0 8 z" fill="${color}" /></marker>`;
}

function openArrowMarker(id: string, color: string): string {
  return `<marker id="${escapeAttribute(id)}" markerWidth="11" markerHeight="10" refX="10" refY="5" orient="auto" markerUnits="strokeWidth"><path d="M 1 1 L 10 5 L 1 9" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></marker>`;
}

function diagramPalette(theme: 'light' | 'dark'): DiagramPalette {
  return theme === 'light'
    ? { background: '#f4f4f4', heading: '#1e1e1e', muted: '#5f6368', lifeline: '#b0b4b8', message: '#666666', warning: '#b45309' }
    : { background: '#2e2e2e', heading: '#f4f4f4', muted: '#b8b8b8', lifeline: '#68747a', message: '#66CCFF', warning: '#fbbf24' };
}

function safeDomId(value: string): string {
  const normalized = value.replace(/[^A-Za-z0-9_.-]/g, '-');
  return normalized.length === 0 ? 'flow-sequence' : normalized;
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttribute(value: string): string {
  return escapeText(value).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

interface DiagramPalette {
  readonly background: string;
  readonly heading: string;
  readonly muted: string;
  readonly lifeline: string;
  readonly message: string;
  readonly warning: string;
}

interface CardTextRow {
  readonly value: string;
  readonly fontSize: number;
  readonly bold: boolean;
}

interface StepTextRow extends CardTextRow {
  readonly kind: 'title' | 'source' | 'description';
  readonly ordinalPrefix?: number;
}

interface ParticipantLayout {
  readonly participant: FlowSequenceParticipant;
  readonly card: FlowSequenceParticipantCard;
  readonly colors: FlowSequenceParticipantTheme;
  readonly icon?: string;
  readonly rows: readonly CardTextRow[];
  readonly width: number;
  readonly height: number;
}

const FONT_FAMILY = 'Times,serif';
