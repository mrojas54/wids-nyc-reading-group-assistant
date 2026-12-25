// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import mermaid from "mermaid";
import { MermaidDiagram } from "../MermaidDiagram";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("keeps authored flowcharts on the layered engine with the WiDS base theme after initialization", async () => {
  // Exercise Mermaid's real config resolution through prepare(). Only SVG
  // rendering is stubbed because jsdom has no getBBox/text measurement.
  mermaid.initialize({ startOnLoad: false });
  const source = "flowchart TD\nA[Input] --> B[Output]";
  vi.spyOn(mermaid, "render").mockResolvedValue({
    svg: '<svg role="img" aria-label="Rendered diagram"></svg>',
    diagramType: "flowchart-v2",
    width: 0,
    height: 0,
    warnings: [],
  });

  render(<MermaidDiagram source={source} />);
  await screen.findByRole("img", { name: "Rendered diagram" });

  const { config } = await mermaid.prepare(source);
  expect(config).toMatchObject({
    layout: "layered",
    theme: "base",
    securityLevel: "strict",
    flowchart: { useMaxWidth: false },
  });
});
