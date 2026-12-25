import type {
  LinkedContext,
  LinkedElement,
  LinkProjectResult,
  RenderGraph,
  RenderGraphEdge,
  RenderGraphGroup,
  ResolvedPresentation,
  SourceLocation,
} from "./contracts.js";
import type { DiagramDiff, DiagramDiffStatus } from "./diagram-diff.js";
import { presentationText, type PresentationTextField } from "./presentation-resolver.js";
import { renderIdentity } from "./render-identity.js";
import { flowClassToken, flowImpactClassToken, flowRouteClassToken, flowStepClassToken } from "./flow-render-identity.js";
import { flowIndex } from "./flow-deployment-index.js";
import { parseDiagramOccurrenceId } from "./occurrence-identity.js";
import { TYPE_CAPABILITIES } from "./semantic-capabilities.js";

export type RenderTheme = "light" | "dark";

export interface GraphvizIconPlacement {
  readonly slotId: string;
  readonly iconId: string;
  readonly color: string;
}

export interface GraphvizArtifact {
  readonly dot: string;
  readonly icons: readonly GraphvizIconPlacement[];
  readonly empty: boolean;
}

export type GraphvizIconIds = Readonly<Record<string, string>>;

interface DiffHighlight {
  readonly elements: Readonly<Record<string, DiagramDiffStatus>>;
  readonly edges: ReadonlyMap<RenderGraphEdge, DiagramDiffStatus>;
  readonly groups: Readonly<Record<string, DiagramDiffStatus>>;
}

export function renderGraphvizWithIconIds(
  result: LinkProjectResult,
  graph: RenderGraph,
  theme: RenderTheme = "light",
  iconIds: GraphvizIconIds = {},
): string {
  return renderGraphvizArtifactWithIconIds(result, graph, theme, iconIds).dot;
}

export function renderGraphvizArtifactWithIconIds(
  result: LinkProjectResult,
  graph: RenderGraph,
  theme: RenderTheme = "light",
  iconIds: GraphvizIconIds = {},
): GraphvizArtifact {
  return renderGraphvizWithHighlight(result, graph, theme, iconIds);
}

export function renderDiagramDiffGraphvizWithIconIds(
  before: LinkProjectResult,
  after: LinkProjectResult,
  diff: DiagramDiff,
  theme: RenderTheme = "light",
  iconIds: GraphvizIconIds = {},
): string {
  return renderDiagramDiffGraphvizArtifactWithIconIds(before, after, diff, theme, iconIds).dot;
}

export function renderDiagramDiffGraphvizArtifactWithIconIds(
  before: LinkProjectResult,
  after: LinkProjectResult,
  diff: DiagramDiff,
  theme: RenderTheme = "light",
  iconIds: GraphvizIconIds = {},
): GraphvizArtifact {
  if ([...before.diagnostics, ...after.diagnostics]
      .some((diagnostic) => diagnostic.level === undefined || diagnostic.level === "ERROR")) {
    throw new Error("Cannot render diff of an invalid link result");
  }
  const result: LinkProjectResult = {
    ...after,
    diagnostics: [],
    contexts: unionById(before.contexts, after.contexts),
    elements: unionById(before.elements, after.elements),
    presentations: { ...before.presentations, ...after.presentations },
  };
  return renderGraphvizWithHighlight(result, diff.graph, theme, iconIds, {
    elements: Object.fromEntries(Object.entries(diff.elements).map(([id, entry]) => [id, entry.status])),
    edges: new Map(diff.edges.map((entry) => [entry.rendered, entry.status])),
    groups: Object.fromEntries(Object.entries(diff.groups).map(([id, entry]) => [id, entry.status])),
  });
}

function renderGraphvizWithHighlight(
  result: LinkProjectResult,
  graph: RenderGraph,
  theme: RenderTheme,
  iconIds: GraphvizIconIds,
  highlight?: DiffHighlight,
): GraphvizArtifact {
  if (result.diagnostics.some((diagnostic) => diagnostic.level === undefined || diagnostic.level === "ERROR")) {
    throw new Error("Cannot render invalid link result");
  }

  const hidden = hiddenElements(result, graph);
  const groups = visibleGroups(graph.groups, hidden);
  const groupByOwner = new Map(groups.map((group) => [group.owner, group]));
  const groupOwnerByChild = new Map<string, string>();
  for (const group of groups) {
    for (const child of group.elements) {
      groupOwnerByChild.set(child, group.owner);
    }
  }
  const clusterEdgeOwners = new Set<string>();
  for (const edge of graph.edges) {
    if (groupByOwner.has(edge.source)) {
      clusterEdgeOwners.add(edge.source);
    }
    if (groupByOwner.has(edge.target)) {
      clusterEdgeOwners.add(edge.target);
    }
  }

  const lines: string[] = [];
  const icons: GraphvizIconPlacement[] = [];
  writeHeader(lines, result, graph.context, theme, graph.layout?.kind === "isolate" ? "LR" : undefined);
  const renderedGroups = new Set<string>();
  const renderedElements = new Set<string>();
  for (const group of groups) {
    if (!groupOwnerByChild.has(group.owner)) {
      writeGroup(lines, result, graph, group, groupByOwner, clusterEdgeOwners, renderedGroups, renderedElements, hidden, theme, "  ", icons, iconIds, highlight);
    }
  }
  for (const element of Object.values(graph.elements)) {
    if (!hidden.has(element.id) && !renderedElements.has(element.id) && !groupOwnerByChild.has(element.id)) {
      writeElement(lines, result, graph, element, theme, "  ", icons, iconIds, highlight);
    }
  }
  if (graph.layout?.kind === "isolate") writeIsolateLayout(lines, graph.layout, hidden);
  lines.push("");
  for (const [edgeIndex, edge] of graph.edges.entries()) {
    if (hidden.has(edge.source) || hidden.has(edge.target)) {
      continue;
    }
    writeEdge(lines, result, edge, edgeIndex, groupByOwner, theme, highlight);
  }
  lines.push("}");
  return { dot: lines.join("\n"), icons, empty: Object.values(graph.elements).every((element) => hidden.has(element.id)) };
}

function writeHeader(
  lines: string[],
  result: LinkProjectResult,
  context: string,
  theme: RenderTheme,
  rankdirOverride?: string,
): void {
  const contextPresentation = presentation(result, "Context");
  const elementPresentation = presentation(result, "Element");
  const edgePresentation = presentation(result, "Edge");
  const contextTheme = section(contextPresentation, theme);
  const elementTheme = section(elementPresentation, theme);
  const edgeTheme = section(edgePresentation, theme);
  const contextGraphviz = section(contextPresentation, "graphviz");
  const edgeGraphviz = section(edgePresentation, "graphviz");

  lines.push(`digraph ${quoted(context)} {`);
  lines.push("");
  lines.push(`  labelloc=${unquoted(contextGraphviz.labelloc ?? "t")}`);
  writeGraphBlock(lines, "graph", { bgcolor: contextTheme.fill ?? "#f4f4f4" });
  writeGraphBlock(lines, "node", {
    fontcolor: elementTheme.text ?? "#f4f4f4",
    fontsize: "14px",
    width: "2",
    height: "1",
    color: elementTheme.stroke ?? "#f4f4f4",
  });
  writeGraphBlock(lines, "edge", {
    minlen: edgeGraphviz.minlen ?? "1.5",
    color: edgeTheme.stroke ?? "#4a4a4a",
    fontcolor: edgeTheme.text ?? "#4a4a4a",
    fontsize: edgeGraphviz.fontsize ?? "8px",
    penwidth: edgeGraphviz.penwidth ?? "0.7",
  });
  for (const [name, fallback] of Object.entries({
    overlap: "false",
    concentrate: "false",
    rankdir: rankdirOverride ?? "TB",
    newrank: "true",
    compound: "true",
    nodesep: "1",
    ranksep: "1",
    splines: "spline",
  })) {
    const value = name === "rankdir" && rankdirOverride !== undefined
      ? rankdirOverride
      : contextGraphviz[name] ?? fallback;
    lines.push(`  ${name}=${unquoted(value)}`);
  }
  lines.push("");
}

function writeIsolateLayout(
  lines: string[],
  layout: Extract<NonNullable<RenderGraph["layout"]>, { readonly kind: "isolate" }>,
  hidden: ReadonlySet<string>,
): void {
  writeRankGroup(lines, layout.incoming.filter((id) => !hidden.has(id)));
  writeRankGroup(lines, (layout.focusOccurrences ?? [layout.focus]).filter((id) => !hidden.has(id)));
  writeRankGroup(lines, layout.outgoing.filter((id) => !hidden.has(id)));
}

function writeRankGroup(lines: string[], elements: readonly string[]): void {
  if (elements.length === 0) return;
  lines.push(`  { rank=same; ${elements.map((id) => `${quoted(dotNodeId(id))};`).join(" ")} }`);
}

function writeGroup(
  lines: string[],
  result: LinkProjectResult,
  graph: RenderGraph,
  group: RenderGraphGroup,
  groupByOwner: ReadonlyMap<string, RenderGraphGroup>,
  clusterEdgeOwners: ReadonlySet<string>,
  renderedGroups: Set<string>,
  renderedElements: Set<string>,
  hidden: ReadonlySet<string>,
  theme: RenderTheme,
  indent: string,
  icons: GraphvizIconPlacement[],
  iconIds: GraphvizIconIds,
  highlight?: DiffHighlight,
): void {
  if (renderedGroups.has(group.owner)) {
    return;
  }
  renderedGroups.add(group.owner);
  const ownerElement = graph.elements[group.owner] ?? findElement(result, group.owner);
  const ownerContext = ownerElement === undefined ? findContext(result, group.owner) : undefined;
  if (ownerElement !== undefined) {
    renderedElements.add(ownerElement.id);
  }

  lines.push(`${indent}subgraph ${quoted(clusterId(group.owner))} {`);
  const contentIndent = `${indent}  `;
  lines.push(`${contentIndent}id=${quoted(clusterId(group.owner))}`);
  const contextTheme = section(presentation(result, "Context"), theme);
  const groupTextColor = unquoted(contextTheme.text ?? "#1e1e1e");
  if (ownerElement !== undefined) {
    const ownerPresentation = presentation(result, ownerElement.type);
    const resolvedOwnerPresentation = graph.externalElements.includes(ownerElement.id)
      ? externalizedPresentation(ownerPresentation, theme)
      : ownerPresentation;
    const icon = iconPlacement(ownerElement, resolvedOwnerPresentation, theme, iconIds, groupTextColor);
    if (icon !== undefined) icons.push(icon);
    lines.push(`${contentIndent}label=${htmlLabel(
      field(resolvedOwnerPresentation, "header", ownerElement) ?? fallbackName(ownerElement.id),
      field(resolvedOwnerPresentation, "subtitle", ownerElement),
      field(resolvedOwnerPresentation, "body", ownerElement),
      undefined,
      ownerElement.constructor,
      highlight?.groups[group.owner] ?? highlight?.elements[group.owner],
      icon?.slotId,
    )}`);
  } else if (ownerContext !== undefined) {
    const ownerPresentation = presentation(result, ownerContext.type);
    lines.push(`${contentIndent}label=${htmlLabel(
      contextField(ownerPresentation, "header", ownerContext) ?? fallbackName(ownerContext.id),
      contextField(ownerPresentation, "subtitle", ownerContext),
      contextField(ownerPresentation, "body", ownerContext),
      undefined,
      undefined,
      highlight?.groups[group.owner] ?? highlight?.elements[group.owner],
    )}`);
  } else if (group.label !== undefined) {
    lines.push(`${contentIndent}label=${htmlLabel(
      group.label,
      undefined,
      undefined,
      undefined,
      undefined,
      highlight?.groups[group.owner] ?? highlight?.elements[group.owner],
    )}`);
  } else {
    lines.push(`${contentIndent}label=""`);
  }
  lines.push(`${contentIndent}margin="50"`);
  lines.push(`${contentIndent}color=${quoted(contextTheme.stroke ?? "#08427B")}`);
  lines.push(`${contentIndent}fontcolor=${quoted(groupTextColor)}`);
  lines.push(`${contentIndent}style="dotted"`);
  applyDiffHighlightToGroup(lines, contentIndent, highlight?.groups[group.owner] ?? highlight?.elements[group.owner]);
  lines.push("");
  if (clusterEdgeOwners.has(group.owner)) {
    writeStatement(lines, clusterAnchorId(group.owner), {
      id: clusterAnchorId(group.owner),
      label: "\"\"",
      shape: "point",
      width: "0",
      height: "0",
      style: "invis",
    }, contentIndent);
    lines.push("");
  }
  for (const child of group.elements) {
    const childGroup = groupByOwner.get(child);
    if (childGroup !== undefined) {
      writeGroup(lines, result, graph, childGroup, groupByOwner, clusterEdgeOwners, renderedGroups, renderedElements, hidden, theme, contentIndent, icons, iconIds, highlight);
      continue;
    }
    const element = graph.elements[child];
    if (element !== undefined && !hidden.has(element.id)) {
      renderedElements.add(element.id);
      writeElement(lines, result, graph, element, theme, contentIndent, icons, iconIds, highlight);
    }
  }
  lines.push("");
  lines.push(`${indent}}`);
}

function writeElement(lines: string[], result: LinkProjectResult, graph: RenderGraph, element: LinkedElement, theme: RenderTheme, indent: string, icons: GraphvizIconPlacement[], iconIds: GraphvizIconIds, highlight?: DiffHighlight): void {
  const basePresentation = presentation(result, element.type);
  const resolvedPresentation = graph.externalElements.includes(element.id)
    ? externalizedPresentation(basePresentation, theme)
    : basePresentation;
  const properties = dotProperties(resolvedPresentation, theme, false);
  Object.assign(properties, section(resolvedPresentation, "graphviz"));
  applyAnnotations(properties, element.annotations ?? [], false);
  applyDiffHighlight(properties, highlight?.elements[element.id]);
  const impacts = element.capabilities?.includes(TYPE_CAPABILITIES.infrastructure) === true
    ? flowIndex(result).infrastructureRoutes(parseDiagramOccurrenceId(element.id).canonicalId)
    : [];
  if (impacts.length > 0) {
    properties.class = [...new Set([
      ...(properties.class?.split(/\s+/).filter(Boolean) ?? []),
      "archinsight-flow-impact",
      ...impacts.map(flowImpactClassToken),
    ])].join(" ");
  }
  properties.id = nodeDomId(element.id);
  const icon = iconPlacement(element, resolvedPresentation, theme, iconIds);
  if (icon !== undefined) icons.push(icon);
  properties.label = htmlLabel(
    field(resolvedPresentation, "header", element) ?? fallbackName(element.id),
    field(resolvedPresentation, "subtitle", element),
    field(resolvedPresentation, "body", element),
    undefined,
    element.constructor,
    highlight?.elements[element.id],
    icon?.slotId,
  ) ?? "";
  writeStatement(lines, dotNodeId(element.id), properties, indent);
  if (element.note !== undefined) {
    writeNote(lines, noteId(element.id), dotNodeId(element.id), element.note, noteUrl(element.noteSource, element), indent);
  }
}

function writeEdge(
  lines: string[],
  result: LinkProjectResult,
  edge: RenderGraphEdge,
  edgeIndex: number,
  groupByOwner: ReadonlyMap<string, RenderGraphGroup>,
  theme: RenderTheme,
  highlight?: DiffHighlight,
): void {
  const resolvedPresentation = presentation(result, edge.edge.type);
  const properties = dotProperties(resolvedPresentation, theme, true);
  Object.assign(properties, section(resolvedPresentation, "graphviz"));
  applyAnnotations(properties, edge.edge.annotations ?? [], true);
  applyDiffHighlight(properties, highlight?.edges.get(edge));
  if (edge.observedOnly === true) {
    properties.style = "dotted";
    properties.tooltip = "Observed in a flow; no declared wire";
  }
  const flowClasses = edge.flowRoutes?.map((route) => flowRouteClassToken(route, edgeIndex))
    ?? edge.flowParticipations?.flatMap((participation) => [
    flowClassToken(participation.flowId),
    flowStepClassToken(
      participation.flowId,
      participation.ordinal,
      participation.traversalDirection,
      participation.playbackOrder,
      participation.playbackContinuousFromPrevious,
    ),
  ]) ?? [];
  if (flowClasses.length > 0) {
    properties.class = [...new Set([
      ...(properties.class?.split(/\s+/).filter(Boolean) ?? []),
      ...flowClasses,
    ])].join(" ");
  }
  properties.id = edgeId(edge);
  const label = htmlLabel(
    edgeField(resolvedPresentation, "header", edge.edge),
    edgeField(resolvedPresentation, "subtitle", edge.edge),
    edgeField(resolvedPresentation, "body", edge.edge),
    edge.edge.note,
    undefined,
    highlight?.edges.get(edge),
  );
  if (label !== undefined) {
    properties.label = label;
  }

  let source = dotNodeId(edge.source);
  if (groupByOwner.has(edge.source)) {
    source = clusterAnchorId(edge.source);
    properties.ltail = clusterId(edge.source);
  }
  let target = dotNodeId(edge.target);
  if (groupByOwner.has(edge.target)) {
    target = clusterAnchorId(edge.target);
    properties.lhead = clusterId(edge.target);
  }
  lines.push(`  ${quoted(source)} -> ${quoted(target)} [${formatProperties(properties)}]`);
}

function applyDiffHighlight(
  properties: Record<string, string>,
  status: DiagramDiffStatus | undefined,
): void {
  const colors = diffColors(status);
  if (colors === undefined) return;
  properties.color = colors.stroke;
  properties.penwidth = "2.5";
}

function applyDiffHighlightToGroup(
  lines: string[],
  indent: string,
  status: DiagramDiffStatus | undefined,
): void {
  const colors = diffColors(status);
  if (colors === undefined) return;
  lines.push(`${indent}color=${quoted(colors.stroke)}`);
  lines.push(`${indent}penwidth="2.5"`);
}

function diffColors(status: DiagramDiffStatus | undefined): { readonly stroke: string; readonly marker: string } | undefined {
  switch (status) {
    case "added": return { stroke: "#2e7d32", marker: "+" };
    case "removed": return { stroke: "#c62828", marker: "−" };
    case "changed": return { stroke: "#f9a825", marker: "~" };
    default: return undefined;
  }
}

function unionById<T extends { readonly id: string }>(before: readonly T[], after: readonly T[]): readonly T[] {
  return [...new Map([...before, ...after].map((item) => [item.id, item])).values()];
}

function writeNote(lines: string[], id: string, targetId: string, note: string, url: string, indent: string): void {
  writeStatement(lines, id, {
    id,
    tooltip: "Go to declaration",
    URL: url,
    label: htmlLabel(undefined, undefined, undefined, wrapTextIfNotFormatted(note)) ?? "",
    shape: "note",
    style: "filled",
    fillcolor: "#faf6a2",
    fontcolor: "#000000",
    color: "#edce07",
  }, indent);
  lines.push(`${indent}${quoted(id)} -> ${quoted(targetId)} [${formatProperties({
    color: "#edce07",
    dir: "none",
    penwidth: "1",
    minlen: "0.2",
    maxlen: "1",
  })}]`);
}

function visibleGroups(groups: readonly RenderGraphGroup[], hidden: ReadonlySet<string>): readonly RenderGraphGroup[] {
  return groups
    .map((group) => ({
      ...group,
      elements: group.elements.filter((element) => !hidden.has(element)),
    }))
    .filter((group) => !hidden.has(group.owner) && group.elements.length > 0);
}

function hiddenElements(result: LinkProjectResult, graph: RenderGraph): ReadonlySet<string> {
  return new Set(Object.values(graph.elements)
    .filter((element) => section(presentation(result, element.type), "graphviz").visible?.toLowerCase() === "false")
    .map((element) => element.id));
}

function dotProperties(presentationDefinition: ResolvedPresentation, theme: RenderTheme, edge: boolean): Record<string, string> {
  const values = section(presentationDefinition, theme);
  return {
    ...(values.fill === undefined || edge ? {} : { fillcolor: values.fill }),
    ...(values.stroke === undefined ? {} : { color: values.stroke }),
    ...(values.text === undefined ? {} : { fontcolor: values.text }),
  };
}

function presentation(result: LinkProjectResult, type: string): ResolvedPresentation {
  return result.presentations[type] ?? result.presentations.Element ?? {
    name: "Element",
    assignments: {},
    sections: {},
  };
}

function externalizedPresentation(
  base: ResolvedPresentation,
  theme: RenderTheme,
): ResolvedPresentation {
  const modifier = section(base, theme === "dark" ? "externalDark" : "externalLight");
  return {
    ...base,
    sections: {
      ...base.sections,
      [theme]: { ...section(base, theme), ...modifier },
    },
  };
}

function section(presentationDefinition: ResolvedPresentation, name: string): Readonly<Record<string, string>> {
  return presentationDefinition.sections[name] ?? {};
}

function field(presentationDefinition: ResolvedPresentation, name: PresentationTextField, element: LinkedElement): string | undefined {
  return presentationText(presentationDefinition, name, element.attributes);
}

function contextField(presentationDefinition: ResolvedPresentation, name: PresentationTextField, context: LinkedContext): string | undefined {
  return presentationText(presentationDefinition, name, context.attributes);
}

function edgeField(presentationDefinition: ResolvedPresentation, name: PresentationTextField, edge: RenderGraphEdge["edge"]): string | undefined {
  return presentationText(presentationDefinition, name, edge.attributes);
}

function applyAnnotations(properties: Record<string, string>, annotations: readonly { readonly name: string; readonly value?: string }[], edge: boolean): void {
  if (annotations.some((annotation) => annotation.name === "planned")) {
    properties.fillcolor = "#0e8006";
    if (edge) {
      properties.color = "#0e8006";
    }
  } else if (annotations.some((annotation) => annotation.name === "deprecated")) {
    properties.fillcolor = "#a80808";
    if (edge) {
      properties.color = "#a80808";
    }
  }
  for (const annotation of annotations) {
    if (annotation.name === "attribute") {
      Object.assign(properties, parseAttributeProperties(annotation.value ?? ""));
    }
  }
}

function parseAttributeProperties(value: string): Record<string, string> {
  return Object.fromEntries(value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.includes("="))
    .map((item) => {
      const separator = item.indexOf("=");
      return [item.slice(0, separator).trim(), item.slice(separator + 1).trim()];
    }));
}

function htmlLabel(
  header?: string,
  subtitle?: string,
  body?: string,
  note?: string,
  typeLabel?: string,
  diffStatus?: DiagramDiffStatus,
  iconSlotId?: string,
): string | undefined {
  if (header === undefined && subtitle === undefined && body === undefined && note === undefined
      && typeLabel === undefined && diffStatusRow(diffStatus) === undefined) {
    return undefined;
  }
  const rows = [
    diffStatusRow(diffStatus),
    typeLabelRow(typeLabel),
    labelRow(header, true),
    labelRow(subtitle, false, "point-size=\"10px\"", "[", "]"),
    labelRow(body, false, "point-size=\"10px\""),
    noteRow(note),
  ].filter((row): row is string => row !== undefined);
  if (rows.length === 0) return undefined;
  if (iconSlotId !== undefined) {
    rows[0] = rows[0]!.replace(
      "<tr>",
      `<tr><td id="${escapeHtml(iconSlotId)}" href="#${escapeHtml(iconSlotId)}" tooltip=" " bgcolor="transparent" rowspan="${rows.length}" width="40" height="40" fixedsize="true" align="center" valign="middle"> </td>`,
    );
  }
  return `<<table border="0" cellspacing="0" cellpadding="2">${rows.join("")}</table>>`;
}

function iconPlacement(
  element: LinkedElement,
  resolvedPresentation: ResolvedPresentation,
  theme: RenderTheme,
  iconIds: GraphvizIconIds,
  colorOverride?: string,
): GraphvizIconPlacement | undefined {
  const iconId = iconIds[element.id];
  if (iconId === undefined) return undefined;
  return {
    slotId: renderIdentity("icon-slot", [element.id]),
    iconId,
    color: colorOverride ?? unquoted(section(resolvedPresentation, theme).text ?? "#f4f4f4"),
  };
}

function diffStatusRow(status: DiagramDiffStatus | undefined): string | undefined {
  const visual = diffColors(status);
  if (visual === undefined) return undefined;
  return `<tr><td align="left"><font color="${visual.stroke}" point-size="11px"><b>${visual.marker}</b></font></td></tr>`;
}

function typeLabelRow(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return `<tr><td><font point-size="9px">{${formattedText(value)}}</font></td></tr>`;
}

function labelRow(value: string | undefined, bold: boolean, fontStyle?: string, open = "", close = ""): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const text = `${open}${open === "" ? "" : " "}${formattedText(value)}${close === "" ? "" : " "}${close}`;
  const styled = fontStyle === undefined ? text : `<font ${fontStyle}>${text}</font>`;
  return `<tr><td>${bold ? `<b>${styled}</b>` : styled}</td></tr>`;
}

function noteRow(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return `<tr><td><table border="0" cellborder="1" cellspacing="0" cellpadding="8" color="#edce07"><tr><td bgcolor="#faf6a2" width="120" height="44"><font color="#000000" point-size="10px">${formattedText(value)}</font></td></tr></table></td></tr>`;
}

function wrapTextIfNotFormatted(value: string): string {
  if (value.includes("\n")) {
    return value;
  }
  const maxLineLength = 50;
  const words = value.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length === 0) {
    return value;
  }
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line.length === 0) {
      line = word;
    } else if (line.length + 1 + word.length <= maxLineLength) {
      line = `${line} ${word}`;
    } else {
      lines.push(line);
      line = word;
    }
  }
  lines.push(line);
  return lines.join("\n");
}

function formattedText(value: string): string {
  return escapeHtml(wrapTextIfNotFormatted(value)).replace(/\n/g, "<br/>");
}

function writeGraphBlock(lines: string[], name: string, properties: Record<string, string>): void {
  lines.push(`  ${name} [${formatProperties(properties)}]`);
}

function writeStatement(lines: string[], id: string, properties: Record<string, string>, indent: string): void {
  lines.push(`${indent}${quoted(id)} [${formatProperties(properties)}]`);
}

function formatProperties(properties: Record<string, string>): string {
  return Object.entries(properties)
    .map(([name, value]) => `${name}=${name === "label" && value.startsWith("<") ? value : quoted(value)}`)
    .join(",");
}

function edgeId(edge: RenderGraphEdge): string {
  return renderIdentity("edge", [
    edge.edge.id,
    edge.source,
    edge.target,
    edge.edge.originSource ?? edge.edge.source,
    edge.edge.originTarget ?? edge.edge.target,
    edge.edge.operator,
    edge.derived,
    edge.projected,
  ]);
}

function clusterId(owner: string): string {
  return `cluster_${renderIdentity("cluster", [owner])}`;
}

function clusterAnchorId(owner: string): string {
  return renderIdentity("cluster-anchor", [owner]);
}

function noteId(id: string): string {
  return renderIdentity("note", [id]);
}

function dotNodeId(id: string): string {
  return id;
}

function nodeDomId(id: string): string {
  return renderIdentity("node", [id]);
}

function fallbackName(id: string): string {
  return id.split("/").at(-1) ?? id;
}

function findElement(result: LinkProjectResult, id: string): LinkedElement | undefined {
  return result.elements.find((element) => element.id === id);
}

function findContext(result: LinkProjectResult, id: string): LinkedContext | undefined {
  return result.contexts.find((context) => context.id === id);
}

function declarationUrl(element: LinkedElement): string {
  return declarationUrlForLocation(element.declaration)
    ?? declarationUrlForSource(element.sourceIdentity);
}

function noteUrl(location: SourceLocation | undefined, element: LinkedElement): string {
  return declarationUrlForLocation(location) ?? declarationUrl(element);
}

function declarationUrlForSource(source: string): string {
  return `insight://goto?source=${encodeURIComponent(source)}`;
}

function declarationUrlForLocation(location: SourceLocation | undefined): string | undefined {
  if (location === undefined) {
    return undefined;
  }
  return `insight://goto?source=${encodeURIComponent(location.sourceName)}&line=${location.line}&column=${location.column}`;
}

function quoted(value: string): string {
  return `"${unquoted(value).replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

function unquoted(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("\"") && trimmed.endsWith("\"") ? trimmed.slice(1, -1) : trimmed;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
