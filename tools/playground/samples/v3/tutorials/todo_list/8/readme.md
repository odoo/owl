## Separating Business Logic from UI

The `TodoList` component currently mixes two concerns: managing the list of
todos (adding, deleting) and managing the UI (rendering, autofocus). As an
application grows, this becomes harder to maintain.

A plain class can hold reactive state and share it with a whole subtree.
Each `TodoList` will own one such instance. Its rows can access it with
`use(TodoListPlugin)`, so they no longer need callback props.

In this step, you will extract the todo list management into a
`TodoListPlugin`.

Here is what you need to do:

- Create a `todo_list_plugin.js` file with a `TodoListPlugin` class
- Move the `todos` array, `nextId`, `addTodo`, and `deleteTodo` logic into
  the plugin
- In `TodoList`, provide the plugin using `provide` from `@odoo/owl`,
  and access it using `use(TodoListPlugin)`
- In `TodoItem`, instead of receiving an `onDelete` callback prop, import
  the plugin directly using `use(TodoListPlugin)` and call
  `deleteTodo` on it
- Move the `useEffect` logging into the plugin's `setup` method — plugins
  can use hooks just like components

### Hints

Define the shared state on a plain class.

```js
import { signal } from "@odoo/owl";

export class TodoListPlugin {
    nextId = 4;

    todos = signal.Array([...]);

    addTodo(text) { ... }
    deleteTodo(todo) { ... }
}
```

To provide a plugin from a component, use `provide` in the `setup`
method. This makes the plugin available to all descendant components:

```js
import { provide, use } from "@odoo/owl";

class TodoList {
    setup() {
        provide([TodoListPlugin]);
        this.todoList = use(TodoListPlugin);
    }
}
```

Any descendant component can then access the same plugin instance:

```js
class TodoItem {
    todoList = use(TodoListPlugin);
}
```

This means `TodoItem` no longer needs an `onDelete` prop — it can call
`this.todoList.deleteTodo(...)` directly.

## Notes

Plugins are a powerful way to organize code in Owl. They decouple business
logic from the component tree, making it easier to test, reuse, and reason
about. A plugin does not need to know which component uses it, and a component
does not need to know how the plugin works internally.

## Bonus Exercises

- Validate the `text` argument in `addTodo` using the `assertType` function
  from Owl: `assertType(text, t.string())`. This ensures the plugin's API is
  called correctly and helps catch bugs early.
