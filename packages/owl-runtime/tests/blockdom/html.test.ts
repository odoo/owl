import { insert } from "../../src/rendering/content";
import { markup, signal } from "../../src";
import { renderToContent, waitScheduler } from "../helpers";

test("live markup replaces its whole range and keeps neighboring nodes", async () => {
  const value = signal<unknown>(markup("<b>hi</b><i>there</i>"));
  const content = renderToContent('<section><hr/><t t-out="value()"/><br/></section>', { value });
  const host = document.createElement("div");
  insert(content, host);
  const section = host.firstChild!;
  const first = section.firstChild,
    last = section.lastChild;
  expect(host.innerHTML).toBe("<section><hr><b>hi</b><i>there</i><br></section>");
  for (const next of [markup(""), markup("<p>hi</p>"), "<strong>text</strong>"]) {
    value.set(next);
    await waitScheduler();
    expect(section.firstChild).toBe(first);
    expect(section.lastChild).toBe(last);
    expect(host.innerHTML).toBe(
      `<section><hr>${typeof next === "string" ? "&lt;strong&gt;text&lt;/strong&gt;" : next}<br></section>`
    );
  }
  content.remove();
  expect(host.childNodes).toHaveLength(0);
});

test("markup can represent a table row", () => {
  const host = document.createElement("table");
  const content = renderToContent('<t t-out="row"/>', { row: markup("<tr><td>tomato</td></tr>") });
  insert(content, host);
  expect(host.rows[0].cells[0].textContent).toBe("tomato");
});
