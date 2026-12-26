// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import mermaid from "mermaid";
import { MermaidDiagram } from "../MermaidDiagram";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("initializes Mermaid with an explicit layered layout and the WiDS base theme, then renders the real SVG", async () => {
  mermaid.initialize({ startOnLoad: false });
  const initialize = vi.spyOn(mermaid, "initialize");
  const renderSpy = vi.spyOn(mermaid, "render");
  const source = "flowchart TD\nA[Input] --> B[Output]";

  const { container } = render(<MermaidDiagram source={source} />);

  // Mermaid 13 already defaults to "layered", so check what the component
  // passes, not the resolved config.
  await waitFor(() => expect(initialize).toHaveBeenCalled());
  expect(initialize.mock.calls[0][0]).toMatchObject({
    layout: "layered",
    theme: "base",
    securityLevel: "strict",
    flowchart: { useMaxWidth: false },
  });
  expect(initialize.mock.calls[0][0]).not.toHaveProperty("look");

  // Mermaid 13 renders in jsdom without getBBox, so no render stub.
  const svg = await waitFor(() => {
    const el = container.querySelector(".mermaid-svg svg");
    expect(el).not.toBeNull();
    return el as SVGSVGElement;
  });
  expect(svg.textContent).toContain("Input");
  expect(svg.textContent).toContain("Output");
  expect(container.querySelector('[role="alert"]')).toBeNull();

  expect(Number(svg.getAttribute("width"))).toBeGreaterThan(0);
  const result = await renderSpy.mock.results[0].value;
  expect(result.warnings).toEqual([]);
});
