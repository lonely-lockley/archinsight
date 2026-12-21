// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest';
import { sanitizeSvg } from '@archinsight/workbench/svg-sanitizer';

describe('sanitizeSvg', () => {
  test('removes executable and embedded foreign content', () => {
    const sanitized = sanitizeSvg(`
      <svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" onload="alert(1)">
        <script>alert(1)</script>
        <foreignObject width="120" height="80"><body>html</body></foreignObject>
        <rect width="10" height="10" onclick="alert(2)" fill="red"/>
      </svg>
    `);

    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('foreignObject');
    expect(sanitized).not.toContain('onload');
    expect(sanitized).not.toContain('onclick');
    expect(sanitized).toContain('<rect');
  });

  test('removes external links and keeps insight goto links', () => {
    const sanitized = sanitizeSvg(`
      <svg xmlns="http://www.w3.org/2000/svg">
        <a href="https://attacker.example/"><text>external</text></a>
        <a xlink:href="javascript:alert(1)"><text>script</text></a>
        <a href="insight://goto?source=app.ai&amp;line=2&amp;column=1"><text>goto</text></a>
      </svg>
    `);

    expect(sanitized).not.toContain('https://attacker.example/');
    expect(sanitized).not.toContain('javascript:');
    expect(sanitized).toContain('insight://goto?source=app.ai');
  });

  test('keeps local marker references and removes external css urls', () => {
    const sanitized = sanitizeSvg(`
      <svg xmlns="http://www.w3.org/2000/svg">
        <defs>
          <marker id="arrow" markerWidth="10" markerHeight="8" refX="9" refY="4" orient="auto" markerUnits="strokeWidth">
            <path fill-rule="evenodd" clip-rule="evenodd" d="M 0 0 L 10 5 L 0 10 z"/>
          </marker>
        </defs>
        <svg x="0" y="0" width="32" height="56" viewBox="0 0 128 128" preserveAspectRatio="xMidYMid meet">
          <text xml:space="preserve">Graphviz card</text>
        </svg>
        <path d="M 0 0 L 10 10" marker-end="url(#arrow)"/>
        <rect width="10" height="10" fill="url(https://attacker.example/fill.svg#x)"/>
      </svg>
    `);

    expect(sanitized).toContain('marker-end="url(#arrow)"');
    expect(sanitized).toContain('markerWidth="10"');
    expect(sanitized).toContain('refX="9"');
    expect(sanitized).toContain('orient="auto"');
    expect(sanitized).toContain('fill-rule="evenodd"');
    expect(sanitized).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(sanitized).toContain('xml:space="preserve"');
    expect(sanitized).not.toContain('https://attacker.example');
    expect(sanitized).not.toContain('fill="url(');
  });

  test('keeps trusted flow participant identities for source actions', () => {
    const sanitized = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg"><g class="flow-sequence-participant" data-flow-participant-id="application/api"><rect /></g></svg>');
    expect(sanitized).toContain('data-flow-participant-id="application/api"');
  });

  test('rejects non-svg markup', () => {
    expect(sanitizeSvg('<html><body>not svg</body></html>')).toBe('');
  });

  test('allows safe generated renderer CSS only when explicitly requested', () => {
    const raw = '<svg xmlns="http://www.w3.org/2000/svg" style="--renderer-font: sans-serif; max-width: 100%"><style>.actor { fill: #fff; }</style><rect class="actor" /></svg>';
    expect(sanitizeSvg(raw)).not.toContain('<style');
    expect(sanitizeSvg(raw)).not.toContain('style=');
    const sanitized = sanitizeSvg(raw, { generatedStyles: true });
    expect(sanitized).toContain('<style>');
    expect(sanitized).toContain('--renderer-font');
  });

  test('rejects active and external generated CSS', () => {
    const sanitized = sanitizeSvg('<svg xmlns="http://www.w3.org/2000/svg" style="background: url(https://attacker.example/x)"><style>@import "https://attacker.example/x";</style><rect /></svg>', { generatedStyles: true });
    expect(sanitized).not.toContain('attacker.example');
    expect(sanitized).not.toContain('<style');
    expect(sanitized).not.toContain('style=');
  });
});
