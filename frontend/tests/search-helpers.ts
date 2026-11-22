import { expect, type Locator } from "@playwright/test";

export async function expectSearchLayout(field: Locator) {
  const bounds = await field.evaluate((element) => {
    const container = element.getBoundingClientRect();
    return {
      left: container.left,
      right: container.right,
      controls: Array.from(element.children)
        .map((child) => {
          const rect = child.getBoundingClientRect();
          return { left: rect.left, right: rect.right, width: rect.width };
        })
        .sort((a, b) => a.left - b.left),
    };
  });
  for (const [index, control] of bounds.controls.entries()) {
    expect(control.width).toBeGreaterThan(0);
    expect(control.left).toBeGreaterThanOrEqual(bounds.left);
    expect(control.right).toBeLessThanOrEqual(bounds.right);
    if (index > 0)
      expect(control.left).toBeGreaterThanOrEqual(
        bounds.controls[index - 1].right + 4,
      );
  }
}
