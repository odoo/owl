// Built with the production DOM transform by compare.mjs.
import { batch, createSignal, createMemo, For } from "solid-js";
import { render } from "solid-js/web";
import { createMutable } from "solid-js/store";

export { batch, createSignal };

export function table(target) {
  const rows = createMutable([]);
  const [selected, select] = createSignal(0);
  const destroy = render(
    () => (
      <table>
        <tbody>
          <For each={rows}>
            {(row) => (
              <tr class={row.id === selected() ? "danger" : ""}>
                <td>{row.id}</td>
                <td>
                  <a onClick={() => select(row.id)}>{row.label}</a>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    ),
    target
  );
  return { rows, select, destroy };
}

function Item(props) {
  return <li>{props.label}</li>;
}

export function list(target, kind) {
  const [rows, setRows] = createSignal([]);
  const empty = [];
  const views = {
    inline: (row) => <li>{row.label}</li>,
    components: (row) => <Item label={row.label} />,
    plain: (row) => (
      <li>
        <b>{row.id}</b>
        <span>{row.label}</span>
      </li>
    ),
    empty: () => (
      <li>
        <For each={empty}>{(child) => <i>{child.label}</i>}</For>
      </li>
    ),
  };
  const destroy = render(
    () => (
      <ul>
        <For each={rows()}>{views[kind]}</For>
      </ul>
    ),
    target
  );
  return { setRows, destroy };
}

export function form(target, n) {
  const fields = Array.from({ length: n }, (_, id) => {
    const [value, set] = createSignal("field" + id);
    return { id, value, set };
  });
  return render(
    () => (
      <form>
        <For each={fields}>
          {(field) => {
            const upper = createMemo(() => field.value().toUpperCase());
            return (
              <div>
                <label>{field.id}</label>
                <input value={field.value()} onInput={(ev) => field.set(ev.target.value)} />
                <output>{upper()}</output>
              </div>
            );
          }}
        </For>
      </form>
    ),
    target
  );
}

function Cell(props) {
  return <i>{props.v}</i>;
}

export function children(target, n) {
  const ids = Array.from({ length: n }, (_, i) => i);
  const [value, set] = createSignal(0);
  const destroy = render(
    () => (
      <div>
        <For each={ids}>{() => <Cell v={value()} />}</For>
      </div>
    ),
    target
  );
  return { set, destroy };
}
