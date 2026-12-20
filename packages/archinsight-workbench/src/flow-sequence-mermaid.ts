import type { FlowSequenceDiagram, FlowSequenceParticipant, FlowSequenceStep } from '@insight/language';

export function flowSequenceMermaid(diagram: FlowSequenceDiagram): string {
  const aliases = new Map(diagram.participants.map((participant, index) => [participant.id, `p${index + 1}`]));
  const lines = [
    'sequenceDiagram',
    `    %% flow ${escapeComment(diagram.id)}`,
    '    autonumber'
  ];
  for (const participant of diagram.participants) {
    lines.push(`    ${participantKeyword(participant)} ${aliases.get(participant.id)} as ${escapeText(participant.label)}`);
  }
  for (const step of diagram.steps) {
    const source = aliases.get(step.source);
    const target = aliases.get(step.target);
    if (source === undefined || target === undefined) {
      throw new Error(`Flow step '${step.id}' references a participant outside the diagram`);
    }
    lines.push(`    ${source}${stepArrow(step)}${target}: ${escapeText(stepLabel(step))}`);
  }
  return lines.join('\n');
}

function participantKeyword(participant: FlowSequenceParticipant): 'actor' | 'participant' {
  return participant.kind === 'local' && (participant.type === 'Actor' || participant.type === 'Person')
    ? 'actor'
    : 'participant';
}

function stepArrow(step: FlowSequenceStep): '->>' | '-)' {
  return step.asynchronous ? '-)' : '->>';
}

function stepLabel(step: FlowSequenceStep): string {
  switch (step.conformance) {
    case 'missing':
      return `${step.label} [missing wire]`;
    case 'ambiguous':
      return `${step.label} [ambiguous wire]`;
    case 'unresolved':
      return `${step.label} [unresolved participant]`;
    default:
      return step.label;
  }
}

function escapeText(value: string): string {
  return [...value].map((character) => {
    switch (character) {
      case '&': return '#38;';
      case '#': return '#35;';
      case ';': return '#59;';
      case ':': return '#58;';
      case '<': return '#60;';
      case '>': return '#62;';
      case '\n': return '<br/>';
      case '\r': return '';
      default: return character;
    }
  }).join('');
}

function escapeComment(value: string): string {
  return value.replace(/[\r\n]/g, ' ');
}
